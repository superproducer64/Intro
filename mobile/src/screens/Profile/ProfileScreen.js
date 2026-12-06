import React, { useState, useCallback } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ActivityIndicator, Image, Dimensions, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { NestableScrollContainer } from 'react-native-draggable-flatlist';
import { COLORS, SPACING, BORDER_RADIUS, PROMPTS, PERSONALITY_TYPES } from '../../constants/theme';
import * as api from '../../services/api';
import { supabase } from '../../services/supabase';
import InlineVideoPlayer from '../../components/InlineVideoPlayer';

// Profile video is off for V1: picking/playing video was crashing the app,
// and it isn't part of the circles launch. Flip to true to bring it back.
const SHOW_PROFILE_VIDEO = false;

const GRID_GAP = SPACING.sm;
const GRID_PADDING = SPACING.lg;
const SCREEN_WIDTH = Dimensions.get('window').width;
const PHOTO_SIZE = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * 2) / 3;

// Pre-fills up to 3 edit slots from the user's saved prompts, padding any
// remaining slots with unused questions — same default behavior as the
// initial onboarding step in ProfileSetupScreen.
function buildEditPrompts(existingPrompts = []) {
  const slots = existingPrompts
    .slice(0, 3)
    .map((p) => ({ question: p.prompt_question, answer: p.prompt_answer || '' }));
  const used = slots.map((s) => s.question);
  const available = PROMPTS.filter((p) => !used.includes(p));
  while (slots.length < 3 && available.length > 0) {
    slots.push({ question: available.shift(), answer: '' });
  }
  return slots;
}

export default function ProfileScreen({ navigation }) {
  const [profile, setProfile] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [personalityType, setPersonalityType] = useState('');
  const [editPrompts, setEditPrompts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [photos, setPhotos] = useState([]);
  const [video, setVideo] = useState(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(null);
  const [myCircles, setMyCircles] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  // First 3 circles the user belongs to, for the "My Circles" shortcut.
  const loadMyCircles = async () => {
    try {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData?.user?.id;
      if (!uid) return;
      const { data, error } = await supabase
        .from('circle_members')
        .select('joined_at, circles ( id, name, cover_color, member_count )')
        .eq('user_id', uid)
        .order('joined_at', { ascending: true })
        .limit(3);
      if (error) throw error;
      setMyCircles((data || []).map((m) => m.circles).filter(Boolean));
    } catch (e) {
      console.warn('loadMyCircles:', e?.message || e);
    }
  };

  const loadProfile = async () => {
    try {
      const data = await api.getProfile();
      setProfile(data);
      setName(data.name || '');
      setAge(data.age?.toString() || '');
      setBio(data.bio || '');
      setLocation(data.location || '');
      setPersonalityType(data.personality_type || '');
      setEditPrompts(buildEditPrompts(data.prompts));
      setVideo(data.video_url || null);

      api.isAdmin().then(setIsAdmin).catch(() => setIsAdmin(false));

      const user = api.getUser();
      if (user) {
        const photoRows = await api.getProfilePhotos(user.id);
        setPhotos(photoRows || []);
      }
    } catch (e) {
      console.error('Load profile error:', e);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(useCallback(() => { loadProfile(); loadMyCircles(); }, []));

  const handleLogout = () => {
    Alert.alert('Log Out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          await api.logout();
          // Same navigator Settings resets from (tabs -> authenticated stack)
          const stack = navigation.getParent()?.getParent() ?? navigation;
          stack.reset({ index: 0, routes: [{ name: 'Login' }] });
        },
      },
    ]);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadProfile(), loadMyCircles()]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Error', 'Please enter your name');
      return;
    }
    if (!age) {
      Alert.alert('Error', 'Please enter your age');
      return;
    }
    const ageNum = parseInt(age, 10);
    if (isNaN(ageNum) || ageNum < 18 || ageNum > 120) {
      Alert.alert('Error', 'Age must be between 18 and 120');
      return;
    }
    try {
      await api.updateProfile({
        name: name.trim(),
        age: ageNum,
        bio,
        location,
        personalityType,
      });

      const filledPrompts = editPrompts.filter((p) => p.answer.trim());
      // Only touch prompts if at least one still has an answer — clearing
      // every slot during an edit is treated as "leave prompts as they are"
      // rather than silently deleting them all.
      if (filledPrompts.length > 0) {
        await api.savePrompts(filledPrompts);
      }

      setEditing(false);
      loadProfile();
      Alert.alert('Saved', 'Profile updated');
    } catch (e) {
      Alert.alert('Error', e.message);
    }
  };

  const updateEditPromptAnswer = (index, answer) => {
    setEditPrompts((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], answer };
      return updated;
    });
  };

  const changeEditPrompt = (index) => {
    setEditPrompts((prev) => {
      const used = prev.map((p) => p.question);
      const available = PROMPTS.filter((p) => !used.includes(p));
      if (available.length === 0) return prev;
      const updated = [...prev];
      updated[index] = { question: available[0], answer: '' };
      return updated;
    });
  };

  const handleAddPhotos = async () => {
    const user = api.getUser();
    if (!user) {
      Alert.alert('Signed out', 'Your session expired. Please log out and back in.');
      return;
    }
    const remaining = api.MAX_PHOTOS - photos.length;
    if (remaining <= 0) return;

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', 'Please allow photo library access to add photos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'images',
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 1,
      });
      if (result.canceled || !result.assets?.length) return;

      setUploadingPhoto(true);
      for (const asset of result.assets.slice(0, remaining)) {
        const newPhoto = await api.uploadPhoto(user.id, asset.uri);
        setPhotos((prev) => [...prev, newPhoto]);
      }
    } catch (e) {
      Alert.alert('Upload failed', e.message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = (photo) => {
    Alert.alert('Delete Photo', 'Remove this photo from your profile?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deletePhoto(photo.id, api.photoStoragePath(photo.photo_url));
            setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
          } catch (e) {
            Alert.alert('Error', e.message);
          }
        },
      },
    ]);
  };


  const handleAddVideo = async () => {
    const user = api.getUser();
    if (!user) {
      Alert.alert('Signed out', 'Your session expired. Please log out and back in.');
      return;
    }

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', 'Please allow photo library access to add a video.');
        return;
      }

      setUploadingVideo(true);
      setVideoUploadProgress(null);
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'videos',
        videoMaxDuration: api.VIDEO_MAX_DURATION_SEC,
        quality: 1,
        // Videos kept in iCloud (e.g. "Optimize iPhone Storage") aren't fully
        // downloaded on-device. Without this, the picker fails immediately with
        // PHPhotosErrorDomain error 3164 instead of fetching the asset first.
        shouldDownloadFromNetwork: true,
      });
      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];
      const durationSeconds = asset.duration ? asset.duration / 1000 : 0;
      if (durationSeconds > api.VIDEO_MAX_DURATION_SEC) {
        Alert.alert('Video too long', `Please choose a video that is ${api.VIDEO_MAX_DURATION_SEC} seconds or shorter.`);
        return;
      }

      const newVideoUrl = await api.uploadVideo(user.id, asset.uri, durationSeconds, setVideoUploadProgress);
      setVideo(newVideoUrl);
    } catch (e) {
      if (e.message?.includes('PHPhotosErrorDomain')) {
        Alert.alert('Upload failed', 'This video needs to download from iCloud first. Please check your connection and try again.');
      } else {
        Alert.alert('Upload failed', e.message);
      }
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleDeleteVideo = () => {
    Alert.alert('Delete Video', 'Remove your profile video?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const user = api.getUser();
          if (!user) {
            Alert.alert('Signed out', 'Your session expired. Please log out and back in.');
            return;
          }
          try {
            await api.deleteVideo(user.id, api.videoStoragePath(video));
            setVideo(null);
          } catch (e) {
            Alert.alert('Error', e.message);
          }
        },
      },
    ]);
  };

  const renderVideoUploadProgress = () => {
    // No progress event has arrived yet — show an honest indeterminate
    // spinner rather than a percentage bar stuck at 0%.
    if (videoUploadProgress === null) {
      return (
        <View style={styles.videoUploadingState}>
          <ActivityIndicator size="small" color={COLORS.text} />
          <Text style={styles.videoUploadPercent}>Uploading...</Text>
        </View>
      );
    }
    const percent = Math.round(videoUploadProgress * 100);
    return (
      <View style={styles.videoUploadingState}>
        <Text style={styles.videoUploadPercent}>{percent}%</Text>
        <View style={styles.videoProgressTrack}>
          <View style={[styles.videoProgressFill, { width: `${percent}%` }]} />
        </View>
      </View>
    );
  };

  // Tap a photo for options. (Drag-to-reorder fought with page scrolling,
  // so "Make main photo" replaces it.)
  const handlePhotoPress = (photo, index) => {
    const options = [{ text: 'Cancel', style: 'cancel' }];
    if (index > 0) {
      options.push({
        text: 'Make main photo',
        onPress: async () => {
          const reordered = [photo, ...photos.filter((p) => p.id !== photo.id)];
          const previous = photos;
          setPhotos(reordered);
          try {
            await api.reorderPhotos(reordered.map((p, i) => ({ id: p.id, sort_order: i })));
          } catch (e) {
            setPhotos(previous);
            Alert.alert('Error', 'Could not change your main photo. Please try again.');
          }
        },
      });
    }
    options.push({ text: 'Remove', style: 'destructive', onPress: () => handleDeletePhoto(photo) });
    Alert.alert(index === 0 ? 'Main photo' : 'Photo', undefined, options);
  };

  const renderPhoto = (item, index) => {
    const isLastInRow = index % 3 === 2;
    return (
      <TouchableOpacity
        key={item.id}
        style={[styles.photoCell, isLastInRow && styles.photoCellNoMargin]}
        onPress={() => handlePhotoPress(item, index)}
        activeOpacity={0.8}
      >
        <Image source={{ uri: item.photo_url }} style={styles.photoImage} />
        {index === 0 && (
          <View style={styles.mainBadge}><Text style={styles.mainBadgeText}>Main</Text></View>
        )}
      </TouchableOpacity>
    );
  };

  if (loading) {
    return <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>;
  }

  return (
    <NestableScrollContainer
      style={styles.container}
      contentContainerStyle={styles.scroll}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}
    >
      <View style={styles.headerRow}>
        <Text style={styles.header}>Profile</Text>
        <View style={styles.headerActions}>
          {isAdmin && (
            <TouchableOpacity style={styles.adminPill} onPress={() => navigation.navigate('Moderation')}>
              <Text style={styles.adminPillText}>Moderation</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => navigation.navigate('Settings')}>
            <Text style={styles.settingsIcon}>⚙</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.avatarContainer}>
        <View style={styles.avatar}>
          {photos[0]?.photo_url ? (
            <Image source={{ uri: photos[0].photo_url }} style={styles.avatarImage} />
          ) : (
            <Text style={styles.avatarText}>{(profile?.name || '?').charAt(0)}</Text>
          )}
        </View>
      </View>

      {editing ? (
        <View style={styles.form}>
          <Text style={styles.label}>Name</Text>
          <TextInput style={styles.input} value={name} onChangeText={setName} placeholderTextColor={COLORS.textMuted} />
          <Text style={styles.label}>Age</Text>
          <TextInput style={styles.input} value={age} onChangeText={setAge} keyboardType="numeric" placeholderTextColor={COLORS.textMuted} />
          <Text style={styles.label}>Location</Text>
          <TextInput style={styles.input} value={location} onChangeText={setLocation} placeholderTextColor={COLORS.textMuted} />
          <Text style={styles.label}>Bio</Text>
          <TextInput style={[styles.input, styles.textArea]} value={bio} onChangeText={setBio} multiline maxLength={500} placeholderTextColor={COLORS.textMuted} />

          <Text style={styles.label}>Personality Type</Text>
          <View style={styles.optionRow}>
            {PERSONALITY_TYPES.map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.option, personalityType === p && styles.optionActive]}
                onPress={() => setPersonalityType(p)}
              >
                <Text style={[styles.optionText, personalityType === p && styles.optionTextActive]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Your Prompts</Text>
          {editPrompts.map((prompt, index) => (
            <View key={index} style={styles.editPromptCard}>
              <View style={styles.editPromptHeader}>
                <Text style={styles.editPromptQuestion}>{prompt.question}</Text>
                <TouchableOpacity onPress={() => changeEditPrompt(index)}>
                  <Text style={styles.editChangeText}>Change</Text>
                </TouchableOpacity>
              </View>
              <TextInput
                style={styles.editPromptInput}
                placeholder="Your answer..."
                placeholderTextColor={COLORS.textMuted}
                value={prompt.answer}
                onChangeText={(text) => updateEditPromptAnswer(index, text)}
                multiline
                maxLength={200}
              />
              <Text style={styles.editCharCount}>{prompt.answer.length}/200</Text>
            </View>
          ))}

          <View style={styles.editActions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditing(false)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
              <Text style={styles.saveText}>Save</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.info}>
          <Text style={styles.name}>{profile?.name}{profile?.age ? `, ${profile.age}` : ''}</Text>
          {profile?.location && <Text style={styles.detail}>📍 {profile.location}</Text>}
          {profile?.personality_type && <Text style={styles.detail}>{profile.personality_type}</Text>}
          {profile?.bio && <Text style={styles.bio}>{profile.bio}</Text>}

          {profile?.interests?.length > 0 && (
            <View style={styles.interestRow}>
              {profile.interests.map((i, idx) => (
                <View key={idx} style={styles.interestTag}>
                  <Text style={styles.interestText}>{i}</Text>
                </View>
              ))}
            </View>
          )}

          {profile?.prompts?.length > 0 && (
            <View style={styles.promptsSection}>
              {profile.prompts.map((p, idx) => (
                <View key={idx} style={styles.promptCard}>
                  <Text style={styles.promptQ}>{p.prompt_question}</Text>
                  <Text style={styles.promptA}>{p.prompt_answer}</Text>
                </View>
              ))}
            </View>
          )}

          <TouchableOpacity style={styles.editBtn} onPress={() => setEditing(true)}>
            <Text style={styles.editText}>Edit Profile</Text>
          </TouchableOpacity>
        </View>
      )}

      {!editing && (
        <View style={styles.section}>
          <View style={styles.circlesHeader}>
            <Text style={[styles.sectionTitle, styles.circlesTitle]}>My Circles</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Matches')}>
              <Text style={styles.seeAll}>See all</Text>
            </TouchableOpacity>
          </View>
          {myCircles.length > 0 ? (
            myCircles.map((c) => (
              <TouchableOpacity
                key={c.id}
                style={styles.circleRow}
                onPress={() => navigation.navigate('Circle', { circleId: c.id, circleName: c.name })}
                activeOpacity={0.7}
              >
                <View style={[styles.circleSwatch, { backgroundColor: c.cover_color || COLORS.primary }]} />
                <View style={styles.circleInfo}>
                  <Text style={styles.circleName} numberOfLines={1}>{c.name}</Text>
                  <Text style={styles.circleMeta}>
                    {c.member_count ?? 0} {c.member_count === 1 ? 'member' : 'members'}
                  </Text>
                </View>
                <Text style={styles.circleArrow}>›</Text>
              </TouchableOpacity>
            ))
          ) : (
            <Text style={styles.sectionHint}>You haven't joined a circle yet.</Text>
          )}
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Photos</Text>
        <Text style={styles.sectionHint}>Tap a photo to make it your main photo or remove it</Text>

        <View style={styles.photoGrid}>{photos.map(renderPhoto)}</View>

        {photos.length < api.MAX_PHOTOS && (
          <TouchableOpacity style={styles.addPhotoCell} onPress={handleAddPhotos} disabled={uploadingPhoto}>
            {uploadingPhoto ? (
              <ActivityIndicator size="small" color={COLORS.primary} />
            ) : (
              <>
                <Text style={styles.addPhotoIcon}>+</Text>
                <Text style={styles.addPhotoText}>Add Photo</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>

      {SHOW_PROFILE_VIDEO && (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Video</Text>

        {video ? (
          <InlineVideoPlayer
            key={video}
            uri={video}
            style={styles.videoCard}
            onLongPress={handleDeleteVideo}
            disabled={uploadingVideo}
          >
            {uploadingVideo ? (
              <View style={styles.videoUploadOverlay}>
                {renderVideoUploadProgress()}
              </View>
            ) : (
              <TouchableOpacity
                style={styles.videoReplaceBtn}
                onPress={handleAddVideo}
                hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
              >
                <Text style={styles.videoReplaceLabel}>Replace</Text>
              </TouchableOpacity>
            )}
          </InlineVideoPlayer>
        ) : (
          <TouchableOpacity style={styles.addVideoBtn} onPress={handleAddVideo} disabled={uploadingVideo}>
            {uploadingVideo ? (
              renderVideoUploadProgress()
            ) : (
              <Text style={styles.addVideoText}>Add Video</Text>
            )}
          </TouchableOpacity>
        )}
      </View>
      )}

      <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
        <Text style={styles.logoutText}>Log out</Text>
      </TouchableOpacity>
    </NestableScrollContainer>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { padding: SPACING.lg, paddingTop: SPACING.xxl },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.lg },
  logoutBtn: { marginTop: SPACING.xl, marginBottom: SPACING.xl, paddingVertical: SPACING.md, borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bgLight, alignItems: 'center' },
  logoutText: { color: COLORS.primary, fontSize: 16, fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  adminPill: { borderWidth: 1, borderColor: COLORS.primary, borderRadius: BORDER_RADIUS.round, paddingHorizontal: SPACING.sm + 2, paddingVertical: 4 },
  adminPillText: { color: COLORS.primary, fontSize: 13, fontWeight: '600' },
  header: { fontSize: 24, fontWeight: 'bold', color: COLORS.text },
  settingsIcon: { fontSize: 24, color: COLORS.textSecondary },
  avatarContainer: { alignItems: 'center', marginBottom: SPACING.lg },
  avatar: { width: 100, height: 100, borderRadius: 50, backgroundColor: COLORS.chipBg, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontSize: 40, color: COLORS.primary, fontWeight: 'bold' },
  info: { alignItems: 'center', gap: SPACING.sm },
  name: { fontSize: 26, fontWeight: 'bold', color: COLORS.text },
  detail: { fontSize: 15, color: COLORS.textSecondary },
  bio: { fontSize: 15, color: COLORS.text, textAlign: 'center', lineHeight: 22, marginTop: SPACING.sm },
  interestRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACING.xs, marginTop: SPACING.sm },
  interestTag: { backgroundColor: COLORS.accent, borderRadius: BORDER_RADIUS.round, paddingHorizontal: SPACING.sm, paddingVertical: 4 },
  interestText: { color: COLORS.onPrimary, fontSize: 13 },
  promptsSection: { width: '100%', marginTop: SPACING.md, gap: SPACING.sm },
  promptCard: { backgroundColor: COLORS.bgLight, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  promptQ: { fontSize: 13, color: COLORS.primary, fontWeight: '600', marginBottom: 4 },
  promptA: { fontSize: 14, color: COLORS.text, lineHeight: 20 },
  editBtn: { backgroundColor: COLORS.bgLight, borderRadius: BORDER_RADIUS.md, paddingVertical: SPACING.md, paddingHorizontal: SPACING.xl, marginTop: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  editText: { color: COLORS.primary, fontSize: 16, fontWeight: '600' },
  form: { gap: SPACING.sm },
  label: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.xs },
  input: { backgroundColor: COLORS.inputBg, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, color: COLORS.text, fontSize: 15, borderWidth: 1, borderColor: COLORS.border },
  textArea: { height: 100, textAlignVertical: 'top' },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  option: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.round, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.inputBg,
  },
  optionActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  optionText: { color: COLORS.textSecondary, fontSize: 14 },
  optionTextActive: { color: COLORS.onPrimary, fontWeight: '600' },
  editPromptCard: {
    backgroundColor: COLORS.bgLight, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border,
  },
  editPromptHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  editPromptQuestion: { fontSize: 14, color: COLORS.primary, fontWeight: '600', flex: 1 },
  editChangeText: { color: COLORS.accent, fontSize: 13 },
  editPromptInput: {
    backgroundColor: COLORS.inputBg, borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.sm, color: COLORS.text, fontSize: 15, minHeight: 60,
    textAlignVertical: 'top',
  },
  editCharCount: { color: COLORS.textMuted, fontSize: 11, textAlign: 'right', marginTop: 4 },
  editActions: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.md },
  cancelBtn: { flex: 1, padding: SPACING.md, borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center' },
  cancelText: { color: COLORS.textSecondary, fontSize: 16 },
  saveBtn: { flex: 2, padding: SPACING.md, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.primary, alignItems: 'center' },
  saveText: { color: COLORS.onPrimary, fontSize: 16, fontWeight: '600' },
  section: { marginTop: SPACING.xl },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: COLORS.text, marginBottom: SPACING.xs },
  sectionHint: { fontSize: 13, color: COLORS.textMuted, marginBottom: SPACING.sm },
  circlesHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  circlesTitle: { marginBottom: 0 },
  seeAll: { fontSize: 14, fontWeight: '600', color: COLORS.primary },
  circleRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.bgLight, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.xs,
    borderWidth: 1, borderColor: COLORS.border,
  },
  circleSwatch: { width: 36, height: 36, borderRadius: 18 },
  circleInfo: { flex: 1 },
  circleName: { fontSize: 16, fontWeight: '600', color: COLORS.text },
  circleMeta: { fontSize: 13, color: COLORS.textMuted },
  circleArrow: { color: COLORS.textMuted, fontSize: 20 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  mainBadge: { position: 'absolute', left: 6, bottom: 6, backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.round, paddingHorizontal: 8, paddingVertical: 2 },
  mainBadgeText: { color: COLORS.onPrimary, fontSize: 11, fontWeight: '700' },
  photoCell: { width: PHOTO_SIZE, height: PHOTO_SIZE, borderRadius: BORDER_RADIUS.md, overflow: 'hidden', marginRight: GRID_GAP, marginBottom: GRID_GAP, backgroundColor: COLORS.bgLight },
  photoCellNoMargin: { marginRight: 0 },
  photoImage: { width: '100%', height: '100%' },
  addPhotoCell: { width: PHOTO_SIZE, height: PHOTO_SIZE, borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.border, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bgLight },
  addPhotoIcon: { fontSize: 28, color: COLORS.primary, marginBottom: 2 },
  addPhotoText: { fontSize: 12, color: COLORS.textSecondary },
  videoCard: { width: PHOTO_SIZE * 2, height: PHOTO_SIZE * 2, borderRadius: BORDER_RADIUS.md, overflow: 'hidden', backgroundColor: COLORS.bgLight, justifyContent: 'center', alignItems: 'center' },
  videoReplaceBtn: { position: 'absolute', bottom: SPACING.xs, right: SPACING.xs, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: SPACING.xs, paddingVertical: 2, borderRadius: BORDER_RADIUS.sm },
  videoReplaceLabel: { color: COLORS.text, fontSize: 11 },
  addVideoBtn: { width: PHOTO_SIZE * 2, height: PHOTO_SIZE * 2, borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.border, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bgLight },
  addVideoText: { color: COLORS.primary, fontSize: 15, fontWeight: '600' },
  videoUploadOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: SPACING.md },
  videoUploadingState: { width: '80%', alignItems: 'center' },
  videoUploadPercent: { color: COLORS.text, fontSize: 15, fontWeight: '600', marginBottom: SPACING.xs },
  videoProgressTrack: { width: '80%', height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  videoProgressFill: { height: '100%', backgroundColor: COLORS.primary, borderRadius: 2 },
});
