-- remove diagnostic test rows and function; reset identity so the first
-- real tester lands as Participant #1
delete from public.pivot_test_sessions;
alter table public.pivot_test_sessions alter column id restart with 1;
drop function if exists public._diag_whoami();
