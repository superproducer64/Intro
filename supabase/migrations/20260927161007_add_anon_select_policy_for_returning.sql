create policy "anon can select test sessions"
on public.pivot_test_sessions
for select
to anon
using (true);
