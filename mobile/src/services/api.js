// src/services/api.js
import * as ImageManipulator from 'expo-image-manipulator';
import * as Crypto from 'expo-crypto';
import { File, UploadType } from 'expo-file-system';
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';
import { playMessageSound } from '../utils/notificationSound';
import { PROMPTS } from '../constants/theme';

let currentSession = null;
let messageListeners = [];
let messagesChannel = null;
let unreadCount = 0;
let unreadListeners = [];
let matchesChannels = [];

// ==================== SESSION ====================
export async function initAuth() {
  let session = null;
  try {
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('getSession timeout')), 10000)
    );
    const { data } = await Promise.race([
      (async () => {
        await supabase.auth.initialize();
        return supabase.auth.getSession();
      })(),
      timeout,
    ]);
    session = data?.session ?? null;
  } catch (e) {
    console.warn('initAuth: getSession failed or timed out, proceeding as logged out:', e.message);
  }
  currentSession = session;
  supabase.auth.onAuthStateChange((_event, newSession) => {
    currentSession = newSession;
    if (newSession) {
      subscribeToMessages();
      subscribeToMatchUpdates();
      refreshUnreadCount();
    } else {
      unsubscribeFromMessages();
      unsubscribeFromMatchUpdates();
      setUnreadCount(0);
    }
  });
  return session;
}

export function getSession() { return currentSession; }
export function getUser() { return currentSession?.user || null; }

function ageToBirthdate(age) {
  const year = new Date().getFullYear() - age;
  return `${year}-01-01`;
}

function birthdateToAge(birthdate) {
  if (!birthdate) return null;
  const birth = new Date(birthdate);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

// ==================== AUTH ====================
// Register only collects what's legally/structurally required before an account
// can exist: name, age (18+ gate, enforced client-side here and again by the DB
// CHECK constraint), email, password. Everything else (location, personality,
// bio, interests) is collected exactly once, later, in ProfileSetupScreen —
// never here — because when email confirmation is required (the common case)
// there is no session yet to write a profile row against, and anything asked
// at this step would otherwise be silently discarded.
//
// age/name are carried in the auth user's metadata (not just written straight
// to `profiles`) so they survive the email-confirmation gap even when no
// session exists yet; ProfileSetupScreen/updateProfile recovers them from there.
export async function register({ name, email, password, age }) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name, age } },
  });
  if (error) throw new Error(error.message);

  if (!data.session) {
    // Email confirmation is required before a session (and RLS-protected writes) is available.
    return { ...data, needsEmailConfirmation: true };
  }

  if (age != null) {
    const { error: profileError } = await supabase
      .from('profiles')
      .update({ birthdate: ageToBirthdate(age) })
      .eq('id', data.user.id);
    if (profileError) {
      if (profileError.message.includes('profiles_birthdate_min_age')) {
        throw new Error('You must be at least 18 years old to create an account.');
      }
      throw new Error(profileError.message);
    }
  }

  return data;
}

export async function login(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  return data;
}

export async function logout() {
  await supabase.auth.signOut();
  unsubscribeFromMessages();
}

export async function appleSignIn(identityToken, name, email) {
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: identityToken,
    options: { data: name ? { name } : undefined },
  });
  if (error) throw new Error(error.message);

  const { data: profile } = await supabase
    .from('profiles')
    .select('birthdate')
    .eq('id', data.user.id)
    .single();

  return { ...data, isNewUser: !profile?.birthdate };
}

// Lightweight, dedicated check for the 18+ onboarding gate (AgeGate) — fetches
// only the birthdate column rather than the full profile payload getProfile()
// returns, since this runs on every cold start, login, and signup before the
// rest of the app is reachable. Server-verified: a NULL birthdate means the
// profiles row has never had age/onboarding completed (register() returns
// before writing birthdate when email confirmation is pending), regardless of
// what a device's local storage might otherwise claim.
export async function hasCompletedAgeOnboarding() {
  const user = getUser();
  if (!user) return false;

  const { data, error } = await supabase
    .from('profiles')
    .select('birthdate')
    .eq('id', user.id)
    .single();
  if (error) throw new Error(error.message);
  if (data?.birthdate) return true;

  // Age was already entered at sign-up but couldn't be written yet because the
  // email wasn't confirmed (no session). It rides along in user_metadata, so
  // write it now instead of asking again. The DB CHECK constraint still
  // enforces 18+, so a bad value just falls through to the AgeGate form.
  const metaAge = parseInt(user.user_metadata?.age, 10);
  if (!isNaN(metaAge) && metaAge >= 18 && metaAge <= 120) {
    const { error: updErr } = await supabase
      .from('profiles')
      .update({ birthdate: ageToBirthdate(metaAge) })
      .eq('id', user.id);
    if (!updErr) return true;
  }
  return false;
}

export async function deleteAccount() {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  // Remove uploaded media first. Deleting storage rows via SQL would orphan the files.
  for (const bucket of ['profile-photos', 'profile-videos']) {
    const { data: files } = await supabase.storage.from(bucket).list(user.id, { limit: 1000 });
    if (files?.length) {
      const { error: removeError } = await supabase.storage
        .from(bucket)
        .remove(files.map((f) => `${user.id}/${f.name}`));
      if (removeError) throw new Error(removeError.message);
    }
  }

  const { error } = await supabase.rpc('delete_user');
  if (error) throw new Error(error.message);
  await logout();
}

// ==================== MATCHING ====================
export async function getProfiles() {
  const user = getUser();
  if (!user) return [];

  const { data: swiped, error: swipedError } = await supabase
    .from('swipes')
    .select('target_id')
    .eq('swiper_id', user.id);
  if (swipedError) throw new Error(swipedError.message);
  const swipedIds = (swiped || []).map((s) => s.target_id);

  let query = supabase
    .from('profiles')
    .select('id, name, birthdate, bio, personality_type, looking_for, location, profile_prompts(prompt_question, answer, sort_order), profile_photos(id, photo_url, sort_order)')
    .neq('id', user.id)
    .order('sort_order', { foreignTable: 'profile_prompts' })
    .order('sort_order', { foreignTable: 'profile_photos' });
  if (swipedIds.length) query = query.not('id', 'in', `(${swipedIds.join(',')})`);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  return (data || []).map((row) => {
    const sortedPhotos = (row.profile_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order);
    return {
      id: row.id,
      name: row.name,
      age: birthdateToAge(row.birthdate),
      bio: row.bio ?? '',
      photos: sortedPhotos.map((p) => p.photo_url),
      photo_url: sortedPhotos[0]?.photo_url ?? null,
      prompts: (row.profile_prompts ?? []).map((p) => ({ prompt_question: p.prompt_question, prompt_answer: p.answer })),
      personality_type: row.personality_type ?? null,
      looking_for: row.looking_for ?? null,
      location: row.location ?? null,
    };
  });
}

export async function likeUser(likedUserId) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const { error: upsertError } = await supabase
    .from('swipes')
    .upsert(
      { swiper_id: user.id, target_id: likedUserId, direction: 'like' },
      { onConflict: 'swiper_id,target_id' }
    );
  if (upsertError) throw new Error(upsertError.message);

  const { data, error } = await supabase
    .from('matches')
    .select('id')
    .or(`and(user1_id.eq.${user.id},user2_id.eq.${likedUserId}),and(user1_id.eq.${likedUserId},user2_id.eq.${user.id})`)
    .maybeSingle();
  if (error) throw new Error(error.message);

  return { match: !!data };
}

export async function passUser(targetId) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');
  const { error } = await supabase
    .from('swipes')
    .upsert(
      { swiper_id: user.id, target_id: targetId, direction: 'pass' },
      { onConflict: 'swiper_id,target_id', ignoreDuplicates: true }
    );
  if (error) throw new Error(error.message);
}

export async function getMatches() {
  const user = getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('matches')
    .select(`
      id,
      created_at,
      user1_id,
      user2_id,
      user1:profiles!matches_user1_id_fkey(id, name, bio),
      user2:profiles!matches_user2_id_fkey(id, name, bio)
    `)
    // Excludes matches this user has unmatched (hidden on their own side only —
    // the other person's copy of the match is untouched, see `unmatch()`).
    .or(`and(user1_id.eq.${user.id},hidden_by_user1.eq.false),and(user2_id.eq.${user.id},hidden_by_user2.eq.false)`)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);

  return (data || []).map((row) => {
    const other = row.user1_id === user.id ? row.user2 : row.user1;
    return {
      id: row.id,
      matchedAt: row.created_at,
      user: other ? { id: other.id, name: other.name, bio: other.bio ?? '' } : null,
    };
  });
}

// Soft-hide only: marks the match hidden on the caller's side (`matches` RLS
// only allows each user to update their own hidden_by_userN column via the
// "unmatch own side" policy). The other person's copy is untouched and they
// get no notification — they'll just stop hearing from this user.
export async function unmatch(matchId) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const { data: match, error: fetchError } = await supabase
    .from('matches')
    .select('user1_id, user2_id')
    .eq('id', matchId)
    .single();
  if (fetchError) throw new Error(fetchError.message);

  const column = match.user1_id === user.id ? 'hidden_by_user1' : 'hidden_by_user2';
  const { error } = await supabase
    .from('matches')
    .update({ [column]: true })
    .eq('id', matchId);
  if (error) throw new Error(error.message);
}

// Profile-based conversation-starter card shown atop a match's chat thread —
// just the other person's photo + prompts/interests, all already permissively
// readable by any authenticated user (see `interests`/`prompts`/`profile_photos` RLS).
export async function getMatchProfileCard(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, profile_prompts(prompt_question, answer, sort_order), profile_photos(photo_url, sort_order), interests(interest)')
    .eq('id', userId)
    .single();
  if (error) throw new Error(error.message);

  const sortedPhotos = (data.profile_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order);
  const sortedPrompts = (data.profile_prompts ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((p) => ({ prompt_question: p.prompt_question, prompt_answer: p.answer }));

  return {
    id: data.id,
    name: data.name,
    photoUrl: sortedPhotos[0]?.photo_url ?? null,
    prompts: sortedPrompts,
    interests: (data.interests ?? []).map((i) => i.interest).filter(Boolean),
  };
}

// Full read-only profile for another user — same shape as getProfile() plus
// interests, parameterized by userId. Used by the "view profile" screen
// reached from a match's chat or a café participant's avatar; all of these
// fields are already permissively readable by any authenticated user (see
// `interests`/`prompts`/`profile_photos` RLS).
export async function getUserProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, birthdate, bio, personality_type, looking_for, location, video_url, profile_prompts(prompt_question, answer, sort_order), profile_photos(photo_url, sort_order), interests(interest)')
    .eq('id', userId)
    .single();
  if (error) throw new Error(error.message);

  const sortedPhotos = (data.profile_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order);
  const sortedPrompts = (data.profile_prompts ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((p) => ({ prompt_question: p.prompt_question, prompt_answer: p.answer }));

  return {
    id: data.id,
    name: data.name,
    age: birthdateToAge(data.birthdate),
    bio: data.bio ?? '',
    photos: sortedPhotos.map((p) => p.photo_url),
    video_url: data.video_url ?? null,
    personality_type: data.personality_type ?? null,
    looking_for: data.looking_for ?? null,
    location: data.location ?? null,
    prompts: sortedPrompts,
    interests: (data.interests ?? []).map((i) => i.interest).filter(Boolean),
  };
}

// ==================== CIRCLE MEMBERS ====================
// Fellow members of a circle, host first, then by join date.
// RLS (cm_select) only returns rows to members/host, and already hides
// blocked and suspended users — so a non-member gets back just themselves (or nothing).
export async function getCircleMembers(circleId) {
  const { data: rows, error } = await supabase
    .from('circle_members')
    .select('user_id, role, joined_at')
    .eq('circle_id', circleId);
  if (error) throw new Error(error.message);
  if (!rows?.length) return [];

  const ids = rows.map((r) => r.user_id);
  const { data: profs, error: pErr } = await supabase
    .from('profiles')
    .select('id, name, photo_url, profile_photos(photo_url, sort_order)')
    .in('id', ids);
  if (pErr) throw new Error(pErr.message);

  const byId = Object.fromEntries((profs ?? []).map((p) => [p.id, p]));
  return rows
    .filter((r) => byId[r.user_id]) // skip anyone whose profile we can't see (e.g. blocked)
    .map((r) => {
      const p = byId[r.user_id];
      const firstPhoto = (p.profile_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.photo_url;
      return {
        userId: r.user_id,
        role: r.role,
        joinedAt: r.joined_at,
        name: (p.name || 'Member').trim().split(/\s+/)[0], // first name only
        photo: firstPhoto || p.photo_url || null,
      };
    })
    .sort((a, b) =>
      (a.role === 'host' ? 0 : 1) - (b.role === 'host' ? 0 : 1) ||
      new Date(a.joinedAt) - new Date(b.joinedAt));
}

// ==================== CAFÉ ====================
let cafeChannel = null;

// Single persistent room model: fetch the first active café room, or create it
// if this is the very first person to ever open the café.
export async function getOrCreateCafeRoom() {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const { data: existing, error: fetchError } = await supabase
    .from('cafe_rooms')
    .select('id, title, host_id, max_participants, is_active, created_at')
    .eq('type', 'cafe')
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (existing) return existing;

  const { data: created, error: createError } = await supabase
    .from('cafe_rooms')
    .insert({ host_id: user.id, title: 'The Café', type: 'cafe' })
    .select('id, title, host_id, max_participants, is_active, created_at')
    .single();
  if (createError) throw new Error(createError.message);
  return created;
}

export async function getCafeParticipantCount(roomId) {
  const { count, error } = await supabase
    .from('cafe_participants')
    .select('id', { count: 'exact', head: true })
    .eq('room_id', roomId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function getCafeParticipants(roomId) {
  const { data, error } = await supabase
    .from('cafe_participants')
    .select('id, user_id, joined_at, profile:profiles(id, name, profile_photos(photo_url, sort_order))')
    .eq('room_id', roomId)
    .order('joined_at', { ascending: true });
  if (error) throw new Error(error.message);

  return (data || []).map((row) => {
    const sortedPhotos = (row.profile?.profile_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order);
    return {
      id: row.id,
      userId: row.user_id,
      joinedAt: row.joined_at,
      name: row.profile?.name || 'Someone',
      photoUrl: sortedPhotos[0]?.photo_url ?? null,
    };
  });
}

// Looks up a single participant row by its own id (e.g. from a realtime INSERT
// payload) so the caller can append it locally instead of refetching the whole list.
export async function getCafeParticipant(participantId) {
  const { data, error } = await supabase
    .from('cafe_participants')
    .select('id, user_id, joined_at, profile:profiles(id, name, profile_photos(photo_url, sort_order))')
    .eq('id', participantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  const sortedPhotos = (data.profile?.profile_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order);
  return {
    id: data.id,
    userId: data.user_id,
    joinedAt: data.joined_at,
    name: data.profile?.name || 'Someone',
    photoUrl: sortedPhotos[0]?.photo_url ?? null,
  };
}

export async function joinCafeRoom(roomId) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');
  const { error } = await supabase
    .from('cafe_participants')
    .upsert({ room_id: roomId, user_id: user.id }, { onConflict: 'room_id,user_id', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function leaveCafeRoom(roomId) {
  const user = getUser();
  if (!user) return;
  const { error } = await supabase
    .from('cafe_participants')
    .delete()
    .eq('room_id', roomId)
    .eq('user_id', user.id);
  if (error) console.warn('Leave cafe room failed:', error.message);
}

export async function getCafeMessages(roomId) {
  const { data, error } = await supabase
    .from('cafe_messages')
    .select('id, user_id, content, created_at')
    .eq('room_id', roomId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);

  return (data || []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    content: row.content,
    createdAt: row.created_at,
  }));
}

export async function sendCafeMessage(roomId, content) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');
  const { data, error } = await supabase
    .from('cafe_messages')
    .insert({ room_id: roomId, user_id: user.id, content })
    .select('id, user_id, content, created_at')
    .single();
  if (error) throw new Error(error.message);

  return { id: data.id, userId: data.user_id, content: data.content, createdAt: data.created_at };
}

// Subscribes to live join/leave and new-message events for a single café room.
export function subscribeToCafeRoom(roomId, { onJoin, onLeave, onMessage } = {}) {
  unsubscribeFromCafeRoom();
  cafeChannel = supabase
    .channel(`cafe_room:${roomId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'cafe_participants', filter: `room_id=eq.${roomId}` },
      (payload) => onJoin?.(payload.new)
    )
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'cafe_participants', filter: `room_id=eq.${roomId}` },
      (payload) => onLeave?.(payload.old)
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'cafe_messages', filter: `room_id=eq.${roomId}` },
      (payload) => onMessage?.(payload.new)
    )
    .subscribe();
  return cafeChannel;
}

export function unsubscribeFromCafeRoom() {
  if (cafeChannel) {
    supabase.removeChannel(cafeChannel);
    cafeChannel = null;
  }
}

// ==================== VIDEO CALLS (Daily) ====================
let videoCallChannel = null;

export async function createVideoCall(matchId) {
  const { data, error } = await supabase.functions.invoke('create-video-call', {
    body: { match_id: matchId },
  });
  if (error) {
    let detail = null;
    if (error?.context && typeof error.context.text === 'function') {
      try { detail = JSON.parse(await error.context.text()); } catch { /* non-JSON error body */ }
    }
    throw new Error(detail?.error || error.message);
  }
  return data.call;
}

export async function declineVideoCall(callId) {
  const { error } = await supabase
    .from('video_calls')
    .update({ status: 'declined' })
    .eq('id', callId);
  if (error) throw new Error(error.message);
}

export async function endVideoCall(callId) {
  const { error } = await supabase
    .from('video_calls')
    .update({ status: 'ended', ended_at: new Date().toISOString() })
    .eq('id', callId);
  if (error) throw new Error(error.message);
}

// v1: scoped to a single match, subscribed only while that match's chat screen is open
// (no background/push-driven ringing yet — see Tier 4 handoff spec, Open Decisions #1).
export function subscribeToVideoCalls(matchId, onChange) {
  unsubscribeFromVideoCalls();
  videoCallChannel = supabase
    .channel(`video_calls:match:${matchId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'video_calls', filter: `match_id=eq.${matchId}` },
      (payload) => onChange(payload)
    )
    .subscribe();
  return videoCallChannel;
}

export function unsubscribeFromVideoCalls() {
  if (videoCallChannel) {
    supabase.removeChannel(videoCallChannel);
    videoCallChannel = null;
  }
}

// ==================== SAFETY (report & block) ====================
// `context` optionally ties the report to specific content:
// { type: 'cafe_message' | 'prompt_response', id, excerpt }
export async function reportUser(reportedUserId, reason, details, context) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const row = { reporter_id: user.id, reported_id: reportedUserId, reason, details };
  if (context?.type) {
    row.content_type = context.type;
    row.content_id = context.id ?? null;
    row.content_excerpt = context.excerpt ? String(context.excerpt).slice(0, 500) : null;
  }

  const { error } = await supabase.from('reports').insert(row);
  if (error) throw new Error(error.message);
}

// ==================== MODERATION (admins only) ====================
// Server-side checks live in the admin_* SQL functions; these calls fail
// with "not_authorized" for anyone without an admin/moderator role.
export async function isAdmin() {
  const { data, error } = await supabase.rpc('is_admin');
  if (error) return false;
  return data === true;
}

export async function listReports(includeResolved = false) {
  const { data, error } = await supabase.rpc('admin_list_reports', { include_resolved: includeResolved });
  if (error) throw new Error(error.message);
  return data ?? [];
}

// action: 'dismissed' | 'content_removed' | 'user_suspended'
export async function resolveReport(reportId, action) {
  const { error } = await supabase.rpc('admin_resolve_report', { report_id: reportId, action });
  if (error) throw new Error(error.message);
}

export async function unsuspendUser(userId) {
  const { error } = await supabase.rpc('admin_unsuspend_user', { target: userId });
  if (error) throw new Error(error.message);
}

export async function listSuggestions(includeReviewed = false) {
  const { data, error } = await supabase.rpc('admin_list_suggestions', { include_reviewed: includeReviewed });
  if (error) throw new Error(error.message);
  return data ?? [];
}

// approve=true turns it into a real circle (you host) or a prompt (tomorrow by default)
export async function reviewSuggestion(suggestionId, approve, promptDate = null) {
  const { error } = await supabase.rpc('admin_review_suggestion', { suggestion_id: suggestionId, approve, prompt_date: promptDate });
  if (error) throw new Error(error.message);
}

export async function blockUser(blockedUserId) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const { error } = await supabase
    .from('blocks')
    .insert({ blocker_id: user.id, blocked_id: blockedUserId });
  if (error) throw new Error(error.message);
}

// For the Privacy settings screen — lets a user review and undo their own
// blocks. RLS ("manage own blocks": auth.uid() = blocker_id) already scopes
// this to rows the caller created, so no new policy was needed.
export async function getBlockedUsers() {
  const user = getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('blocks')
    .select('blocked_id, created_at, blocked:profiles!blocks_blocked_id_fkey(id, name)')
    .eq('blocker_id', user.id)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);

  return (data || []).map((row) => ({
    id: row.blocked_id,
    name: row.blocked?.name || 'Deleted user',
    blockedAt: row.created_at,
  }));
}

export async function unblockUser(blockedUserId) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const { error } = await supabase
    .from('blocks')
    .delete()
    .eq('blocker_id', user.id)
    .eq('blocked_id', blockedUserId);
  if (error) throw new Error(error.message);
}

// ==================== OTHER ====================
export async function getProfile() {
  const user = getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, birthdate, bio, personality_type, looking_for, location, video_url, profile_prompts(prompt_question, answer, sort_order), profile_photos(id, photo_url, sort_order)')
    .eq('id', user.id)
    .order('sort_order', { foreignTable: 'profile_prompts' })
    .single();
  if (error) throw new Error(error.message);

  const sortedPhotos = (data.profile_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order);

  return {
    id: data.id,
    name: data.name,
    age: birthdateToAge(data.birthdate),
    bio: data.bio ?? '',
    photos: sortedPhotos.map((p) => p.photo_url),
    photo_url: sortedPhotos[0]?.photo_url ?? null,
    video_url: data.video_url ?? null,
    personality_type: data.personality_type ?? null,
    looking_for: data.looking_for ?? null,
    location: data.location ?? null,
    prompts: (data.profile_prompts ?? []).map((p) => ({ prompt_question: p.prompt_question, prompt_answer: p.answer })),
  };
}

// The single authoritative profile-completion call. ProfileSetupScreen calls
// this once, after a real session exists, with whatever the user filled in.
// If name/age never made it into `profiles` (the email-confirmation path,
// where register() couldn't write them yet), they're recovered here from the
// auth user's metadata so nothing has to be re-asked on screen.
export async function updateProfile({ name, age, bio, location, personalityType, interests } = {}) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const updates = { updated_at: new Date().toISOString() };
  const metaName = name !== undefined ? name : user.user_metadata?.name;
  const metaAge = age !== undefined && age !== null ? age : user.user_metadata?.age;
  if (metaName !== undefined) updates.name = metaName;
  if (metaAge !== undefined && metaAge !== null) updates.birthdate = ageToBirthdate(metaAge);
  if (bio !== undefined) updates.bio = bio;
  if (location !== undefined) updates.location = location;
  if (personalityType !== undefined) updates.personality_type = personalityType;

  const { error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', user.id);
  if (error) throw new Error(error.message);

  if (interests && interests.length > 0) {
    const interestRows = interests.map((interest) => ({ user_id: user.id, interest }));
    const { error: interestsError } = await supabase.from('interests').insert(interestRows);
    if (interestsError) console.warn('Interests insert failed:', interestsError.message);
  }
}

export async function getMessages(matchUserId) {
  const user = getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('messages')
    .select('id, sender_id, receiver_id, body, created_at')
    .or(`and(sender_id.eq.${user.id},receiver_id.eq.${matchUserId}),and(sender_id.eq.${matchUserId},receiver_id.eq.${user.id})`)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);

  return (data || []).map((row) => ({
    id: row.id,
    sender_id: row.sender_id,
    receiver_id: row.receiver_id,
    message: row.body,
    created_at: row.created_at,
  }));
}

export async function sendMessage(matchId, receiverId, text) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');

  const { data, error } = await supabase
    .from('messages')
    .insert({ match_id: matchId, sender_id: user.id, receiver_id: receiverId, body: text })
    .select()
    .single();
  if (error) throw new Error(error.message);

  return {
    id: data.id,
    sender_id: data.sender_id,
    receiver_id: data.receiver_id,
    message: data.body,
    created_at: data.created_at,
  };
}

export function subscribeToMessages() {
  const user = getUser();
  if (!user || messagesChannel) return;

  messagesChannel = supabase
    .channel(`messages:receiver:${user.id}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` },
      (payload) => {
        const row = payload.new;
        const mapped = {
          id: row.id,
          sender_id: row.sender_id,
          receiver_id: row.receiver_id,
          message: row.body,
          created_at: row.created_at,
        };
        playMessageSound();
        messageListeners.forEach(fn => fn({ type: 'message', data: mapped }));
        setUnreadCount(unreadCount + 1);
      }
    )
    .subscribe();
}

export function unsubscribeFromMessages() {
  if (messagesChannel) {
    supabase.removeChannel(messagesChannel);
    messagesChannel = null;
  }
}

export function addMessageListener(fn) {
  messageListeners.push(fn);
  return () => { messageListeners = messageListeners.filter(l => l !== fn); };
}

// ==================== UNREAD BADGE (Matches tab) ====================
// Combined count of unread messages + unseen matches. Persists until the
// Matches tab is opened (clearUnreadBadges), not per-message/per-chat.
function setUnreadCount(n) {
  unreadCount = n;
  unreadListeners.forEach((fn) => fn(unreadCount));
}

export function addUnreadCountListener(fn) {
  unreadListeners.push(fn);
  fn(unreadCount);
  return () => { unreadListeners = unreadListeners.filter((l) => l !== fn); };
}

export async function getUnreadCounts() {
  const user = getUser();
  if (!user) return { messages: 0, matches: 0 };

  const [{ count: messages, error: messagesError }, { count: matches, error: matchesError }] = await Promise.all([
    supabase.from('messages').select('id', { count: 'exact', head: true })
      .eq('receiver_id', user.id).is('read_at', null),
    supabase.from('matches').select('id', { count: 'exact', head: true })
      .or(
        `and(user1_id.eq.${user.id},seen_by_user1.eq.false,hidden_by_user1.eq.false),` +
        `and(user2_id.eq.${user.id},seen_by_user2.eq.false,hidden_by_user2.eq.false)`
      ),
  ]);
  if (messagesError) throw new Error(messagesError.message);
  if (matchesError) throw new Error(matchesError.message);

  return { messages: messages ?? 0, matches: matches ?? 0 };
}

export async function refreshUnreadCount() {
  try {
    const { messages, matches } = await getUnreadCounts();
    setUnreadCount(messages + matches);
  } catch (e) {
    console.error('Refresh unread count error:', e);
  }
}

// Full clear, fired when the Matches tab is opened — not per-conversation.
export async function clearUnreadBadges() {
  const user = getUser();
  if (!user) return;

  try {
    await Promise.all([
      supabase.from('messages').update({ read_at: new Date().toISOString() })
        .eq('receiver_id', user.id).is('read_at', null),
      supabase.from('matches').update({ seen_by_user1: true })
        .eq('user1_id', user.id).eq('seen_by_user1', false),
      supabase.from('matches').update({ seen_by_user2: true })
        .eq('user2_id', user.id).eq('seen_by_user2', false),
    ]);
    setUnreadCount(0);
  } catch (e) {
    console.error('Clear unread badges error:', e);
  }
}

export function subscribeToMatchUpdates() {
  const user = getUser();
  if (!user || matchesChannels.length > 0) return;

  const bump = () => setUnreadCount(unreadCount + 1);
  matchesChannels = [
    supabase.channel(`matches:user1:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'matches', filter: `user1_id=eq.${user.id}` }, bump)
      .subscribe(),
    supabase.channel(`matches:user2:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'matches', filter: `user2_id=eq.${user.id}` }, bump)
      .subscribe(),
  ];
}

export function unsubscribeFromMatchUpdates() {
  matchesChannels.forEach((ch) => supabase.removeChannel(ch));
  matchesChannels = [];
}

export async function savePrompts(prompts) {
  const user = getUser();
  if (!user) throw new Error('Not signed in');
  const rows = prompts.map((p, index) => ({
    user_id: user.id,
    prompt_question: p.question,
    answer: p.answer,
    sort_order: index,
  }));
  const { error } = await supabase
    .from('profile_prompts')
    .upsert(rows, { onConflict: 'user_id,prompt_question' });
  if (error) throw new Error(error.message);

  // Editing a prompt's question (via "Change") upserts a new row for the new
  // question but leaves the old one behind, since upsert never deletes. Clean
  // up any of this user's rows for a question that isn't part of this save,
  // so switching a prompt doesn't leave a stale 4th+ prompt on the profile.
  const keptQuestions = prompts.map((p) => p.question);
  const droppedQuestions = PROMPTS.filter((q) => !keptQuestions.includes(q));
  if (droppedQuestions.length > 0) {
    const { error: cleanupError } = await supabase
      .from('profile_prompts')
      .delete()
      .eq('user_id', user.id)
      .in('prompt_question', droppedQuestions);
    if (cleanupError) console.warn('Prompt cleanup failed:', cleanupError.message);
  }
}

// ==================== PHOTOS & VIDEO ====================
export const MAX_PHOTOS = 6;                  // easy to change
export const VIDEO_MAX_DURATION_SEC = 30;     // easy to change

function storagePathFromPublicUrl(bucket, url) {
  if (!url) return null;
  const marker = `/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return url.slice(idx + marker.length);
}

export function photoStoragePath(photoUrl) {
  return storagePathFromPublicUrl('profile-photos', photoUrl);
}

export function videoStoragePath(videoUrl) {
  return storagePathFromPublicUrl('profile-videos', videoUrl);
}

export async function getProfilePhotos(userId) {
  const targetId = userId || getUser()?.id;
  if (!targetId) throw new Error('Not signed in');

  const { data, error } = await supabase
    .from('profile_photos')
    .select('*')
    .eq('user_id', targetId)
    .order('sort_order', { ascending: true });
  if (error) throw new Error(error.message);
  return data;
}

export async function uploadPhoto(userId, localUri) {
  if (!userId) throw new Error('Not signed in');

  const { count, error: countError } = await supabase
    .from('profile_photos')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) >= MAX_PHOTOS) throw new Error(`You can only have up to ${MAX_PHOTOS} photos`);

  const manipulated = await ImageManipulator.manipulateAsync(
    localUri,
    [{ resize: { width: 1200 } }],
    { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG }
  );

  const response = await fetch(manipulated.uri);
  const arraybuffer = await response.arrayBuffer();

  const path = `${userId}/${Crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from('profile-photos')
    .upload(path, arraybuffer, { contentType: 'image/jpeg' });
  if (uploadError) throw new Error(uploadError.message);

  const { data: publicUrlData } = supabase.storage.from('profile-photos').getPublicUrl(path);

  const { data: existing, error: maxError } = await supabase
    .from('profile_photos')
    .select('sort_order')
    .eq('user_id', userId)
    .order('sort_order', { ascending: false })
    .limit(1);
  if (maxError) throw new Error(maxError.message);
  const nextSortOrder = existing?.length ? existing[0].sort_order + 1 : 0;

  const { data: inserted, error: insertError } = await supabase
    .from('profile_photos')
    .insert({ user_id: userId, photo_url: publicUrlData.publicUrl, sort_order: nextSortOrder })
    .select()
    .single();
  if (insertError) throw new Error(insertError.message);

  return inserted;
}

export async function deletePhoto(photoId, storagePath) {
  // Row first: if it can't be deleted we stop, so we never leave a profile
  // pointing at a file that no longer exists (that's what blanked tiles).
  const { error } = await supabase.from('profile_photos').delete().eq('id', photoId);
  if (error) throw new Error(error.message);

  if (storagePath) {
    const { error: storageError } = await supabase.storage.from('profile-photos').remove([storagePath]);
    if (storageError) console.warn('Photo storage delete failed:', storageError.message);
  }
}

export async function reorderPhotos(updates) {
  // updates: Array<{ id: uuid, sort_order: number }>
  // Plain per-row UPDATEs. (An upsert is an INSERT under the hood, which the
  // insert policy rejects because the rows carry no user_id.)
  const results = await Promise.all(
    updates.map(({ id, sort_order }) =>
      supabase.from('profile_photos').update({ sort_order }).eq('id', id)
    )
  );
  const failed = results.find((r) => r.error);
  if (failed) throw new Error(failed.error.message);
}

// supabase-js's storage `.upload()` is fetch-based and reports no progress events.
// A raw XHR doesn't work either: on iOS, RN's XHR always issues a plain
// NSURLSessionDataTask (see RCTHTTPRequestHandler.mm), and `didSendBodyData` —
// the delegate callback `xhr.upload.onprogress` depends on — is only ever
// invoked for genuine upload tasks, so it never fires. expo-file-system's
// upload task uses a real native upload path and reports genuine progress.
function uploadLocalFileWithProgress(bucket, path, localUri, contentType, onProgress) {
  const file = new File(localUri);
  return file
    .upload(`${SUPABASE_URL}/storage/v1/object/${bucket}/${path}`, {
      httpMethod: 'POST',
      uploadType: UploadType.BINARY_CONTENT,
      // The library defaults to a real iOS background NSURLSession (handed
      // off to the system's nsurlsessiond daemon), which delivers progress
      // callbacks in far coarser, delayed batches than a foreground session —
      // that's what made the bar sit on the spinner for the whole upload.
      // We only need live progress while this screen is open, not background
      // continuation, so force the foreground session for tight callbacks.
      sessionType: 'foreground',
      headers: {
        Authorization: `Bearer ${currentSession?.access_token}`,
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': contentType,
        'cache-control': 'max-age=3600',
        'x-upsert': 'false',
      },
      onProgress: ({ bytesSent, totalBytes }) => {
        if (onProgress && totalBytes > 0) onProgress(bytesSent / totalBytes);
      },
    })
    .then((result) => {
      if (result.status < 200 || result.status >= 300) {
        throw new Error(`Upload failed (${result.status}): ${result.body}`);
      }
    });
}

export async function uploadVideo(userId, localUri, durationSeconds, onProgress) {
  if (!userId) throw new Error('Not signed in');
  if (durationSeconds > VIDEO_MAX_DURATION_SEC) {
    throw new Error(`Video must be ${VIDEO_MAX_DURATION_SEC} seconds or shorter`);
  }

  const { data: profileRow, error: profileError } = await supabase
    .from('profiles')
    .select('video_url')
    .eq('id', userId)
    .single();
  if (profileError) throw new Error(profileError.message);

  const path = `${userId}/${Crypto.randomUUID()}.mp4`;
  await uploadLocalFileWithProgress('profile-videos', path, localUri, 'video/mp4', onProgress);

  const { data: publicUrlData } = supabase.storage.from('profile-videos').getPublicUrl(path);

  const { error: updateError } = await supabase
    .from('profiles')
    .update({ video_url: publicUrlData.publicUrl })
    .eq('id', userId);
  if (updateError) throw new Error(updateError.message);

  const oldPath = videoStoragePath(profileRow?.video_url);
  if (oldPath) {
    const { error: removeError } = await supabase.storage.from('profile-videos').remove([oldPath]);
    if (removeError) console.warn('Old video storage delete failed:', removeError.message);
  }

  return publicUrlData.publicUrl;
}

export async function deleteVideo(userId, storagePath) {
  if (!userId) throw new Error('Not signed in');

  if (storagePath) {
    const { error: storageError } = await supabase.storage.from('profile-videos').remove([storagePath]);
    if (storageError) console.warn('Video storage delete failed:', storageError.message);
  }

  const { error } = await supabase.from('profiles').update({ video_url: null }).eq('id', userId);
  if (error) throw new Error(error.message);
}
