-- Tracks Let's Meet video call sessions between two matched users.
create table public.video_calls (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  initiated_by uuid not null references public.profiles(id) on delete cascade,
  room_name text not null,
  room_url text not null,
  status text not null default 'pending' check (status in ('pending', 'active', 'ended', 'declined')),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

alter table public.video_calls enable row level security;

-- Only the two people in the match can see or interact with a call for that match.
create policy "Match participants can view their video calls"
  on public.video_calls for select
  to authenticated
  using (
    exists (
      select 1 from public.matches m
      where m.id = video_calls.match_id
        and (m.user1_id = auth.uid() or m.user2_id = auth.uid())
    )
  );

create policy "Match participants can initiate a video call"
  on public.video_calls for insert
  to authenticated
  with check (
    auth.uid() = initiated_by
    and exists (
      select 1 from public.matches m
      where m.id = video_calls.match_id
        and (m.user1_id = auth.uid() or m.user2_id = auth.uid())
    )
  );

create policy "Match participants can update call status"
  on public.video_calls for update
  to authenticated
  using (
    exists (
      select 1 from public.matches m
      where m.id = video_calls.match_id
        and (m.user1_id = auth.uid() or m.user2_id = auth.uid())
    )
  );

create index video_calls_match_id_idx on public.video_calls(match_id, created_at);

alter publication supabase_realtime add table public.video_calls;
