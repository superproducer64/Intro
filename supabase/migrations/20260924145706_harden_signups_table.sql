-- 1. Least privilege: public roles can only insert
revoke select, update, delete, truncate, references, trigger on public.signups from anon, authenticated;
grant insert on public.signups to anon, authenticated;

-- 2. Basic data validation
alter table public.signups alter column email set not null;
alter table public.signups add constraint signups_email_format check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
alter table public.signups add constraint signups_email_length check (length(email) <= 254);
alter table public.signups add constraint signups_experience_length check (experience is null or length(experience) <= 180);
alter table public.signups add constraint signups_name_length check (name is null or length(name) <= 100);
