drop policy if exists "anon can insert test sessions" on public.pivot_test_sessions;

create policy "anon can insert test sessions"
on public.pivot_test_sessions
for insert
to anon
with check (true);
