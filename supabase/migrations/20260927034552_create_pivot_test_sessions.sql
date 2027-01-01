-- Isolated table for the conversation-pivot friends-and-family test.
-- Deliberately NOT wired into the production dating-app schema (profiles/matches/etc.)
-- since the pivot brief (A/B/C) may change the underlying data model entirely.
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

-- Anonymous testers can insert their own session row (no auth required — that's the point).
-- No select/update/delete policy for anon or authenticated, so nobody can read
-- another participant's transcript or card back out through the API.
-- David/Kevin review via the Supabase dashboard (which uses elevated dashboard access, not RLS).
create policy "anon can insert test sessions"
  on public.pivot_test_sessions
  for insert
  to anon
  with check (true);
