-- Full clean rebuild. No real participant data exists yet (verified: sequence
-- advanced to 9 via failed attempts, but only 1 row ever actually landed —
-- an internal diagnostic insert, not a real session). Safe to drop and recreate.

drop table if exists public.pivot_test_sessions cascade;

create table public.pivot_test_sessions (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  transcript text,
  card text,
  rating smallint check (rating between 1 and 5),
  consented boolean not null default true
);

comment on table public.pivot_test_sessions is 'Anonymous friends-and-family test sessions for the conversation-first pivot demo. No user identity is ever collected — participants are only ever known by this table''s serial id (shown to them as "Participant #N").';

alter table public.pivot_test_sessions enable row level security;

grant select, insert, update on public.pivot_test_sessions to anon;
grant usage on sequence public.pivot_test_sessions_id_seq to anon;

create policy "anon can insert test sessions"
on public.pivot_test_sessions
for insert
to anon
with check (true);

create policy "anon can set rating once"
on public.pivot_test_sessions
for update
to anon
using (rating is null)
with check (rating is not null);
