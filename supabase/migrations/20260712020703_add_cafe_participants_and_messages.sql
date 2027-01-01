-- Tracks who is currently present in a café room. A row = currently present;
-- leaving the room deletes the row (simple presence model, no soft-leave state needed for MVP).
create table public.cafe_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.cafe_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique (room_id, user_id)
);

alter table public.cafe_participants enable row level security;

create policy "Participants are viewable by authenticated users"
  on public.cafe_participants for select
  to authenticated
  using (true);

create policy "Users can join a room as themselves"
  on public.cafe_participants for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can leave a room they are in"
  on public.cafe_participants for delete
  to authenticated
  using (auth.uid() = user_id);

create index cafe_participants_room_id_idx on public.cafe_participants(room_id);
create index cafe_participants_user_id_idx on public.cafe_participants(user_id);

-- Real-time chat scoped to a café room instead of a 1:1 match.
create table public.cafe_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.cafe_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now()
);

alter table public.cafe_messages enable row level security;

create policy "Messages are viewable by authenticated users"
  on public.cafe_messages for select
  to authenticated
  using (true);

-- Must be a current participant in the room to post — prevents chatting in a room you haven't joined.
create policy "Only current participants can post messages"
  on public.cafe_messages for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.cafe_participants cp
      where cp.room_id = cafe_messages.room_id
        and cp.user_id = auth.uid()
    )
  );

create index cafe_messages_room_id_idx on public.cafe_messages(room_id, created_at);

-- Enable Realtime so the client can subscribe to live participant/message changes.
alter publication supabase_realtime add table public.cafe_participants;
alter publication supabase_realtime add table public.cafe_messages;
