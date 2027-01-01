-- Enable RLS on all app tables
alter table public.profiles      enable row level security;
alter table public.swipes        enable row level security;
alter table public.matches       enable row level security;
alter table public.messages      enable row level security;
alter table public.prompts       enable row level security;
alter table public.interests     enable row level security;
alter table public.blocks        enable row level security;
alter table public.reports       enable row level security;
alter table public.verifications enable row level security;
alter table public.cafe_rooms    enable row level security;
alter table public.user_roles    enable row level security;
alter table public.signups       enable row level security;

-- PROFILES: read the pool (self always; others unless blocked either way); write own
create policy "view non-blocked profiles" on public.profiles
  for select to authenticated using (
    auth.uid() = id or not public.is_blocked(auth.uid(), id)
  );
create policy "insert own profile" on public.profiles
  for insert to authenticated with check (auth.uid() = id);
create policy "update own profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "delete own profile" on public.profiles
  for delete to authenticated using (auth.uid() = id);

-- Lock server-only columns from client writes (verify / premium fraud prevention)
revoke update (verified, verified_at, subscription_tier, subscription_expires_at)
  on public.profiles from authenticated;

-- SWIPES
create policy "manage own swipes" on public.swipes
  for all to authenticated using (auth.uid() = swiper_id) with check (auth.uid() = swiper_id);

-- MATCHES
create policy "view own matches" on public.matches
  for select to authenticated using (auth.uid() = user1_id or auth.uid() = user2_id);

-- MESSAGES
create policy "view own messages" on public.messages
  for select to authenticated using (auth.uid() = sender_id or auth.uid() = receiver_id);
create policy "send own messages" on public.messages
  for insert to authenticated with check (auth.uid() = sender_id);

-- PROMPTS
create policy "view prompts" on public.prompts
  for select to authenticated using (true);
create policy "insert own prompts" on public.prompts
  for insert to authenticated with check (auth.uid() = user_id);
create policy "update own prompts" on public.prompts
  for update to authenticated using (auth.uid() = user_id);
create policy "delete own prompts" on public.prompts
  for delete to authenticated using (auth.uid() = user_id);

-- INTERESTS
create policy "view interests" on public.interests
  for select to authenticated using (true);
create policy "insert own interests" on public.interests
  for insert to authenticated with check (auth.uid() = user_id);
create policy "delete own interests" on public.interests
  for delete to authenticated using (auth.uid() = user_id);

-- BLOCKS
create policy "manage own blocks" on public.blocks
  for all to authenticated using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);

-- REPORTS
create policy "insert own reports" on public.reports
  for insert to authenticated with check (auth.uid() = reporter_id);
create policy "view own reports" on public.reports
  for select to authenticated using (auth.uid() = reporter_id);

-- VERIFICATIONS
create policy "submit own verification" on public.verifications
  for insert to authenticated with check (auth.uid() = user_id);
create policy "view own verification" on public.verifications
  for select to authenticated using (auth.uid() = user_id);

-- CAFE ROOMS
create policy "view rooms" on public.cafe_rooms
  for select to authenticated using (true);
create policy "insert own room" on public.cafe_rooms
  for insert to authenticated with check (auth.uid() = host_id);
create policy "update own room" on public.cafe_rooms
  for update to authenticated using (auth.uid() = host_id);
create policy "delete own room" on public.cafe_rooms
  for delete to authenticated using (auth.uid() = host_id);

-- USER ROLES
create policy "view own role" on public.user_roles
  for select to authenticated using (auth.uid() = user_id);

-- SIGNUPS (pre-account waitlist: anyone may insert; reads are admin/server only)
create policy "anyone can join waitlist" on public.signups
  for insert to anon, authenticated with check (true);
