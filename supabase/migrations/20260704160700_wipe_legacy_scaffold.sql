-- Drop legacy auth trigger + function
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user() cascade;

-- Drop all legacy tables (CASCADE handles FKs + owned sequences)
drop table if exists public.profile_prompts cascade;
drop table if exists public.swipes cascade;
drop table if exists public.user_roles cascade;
drop table if exists public.prompts cascade;
drop table if exists public.interests cascade;
drop table if exists public.profiles cascade;
drop table if exists public.messages cascade;
drop table if exists public.reports cascade;
drop table if exists public.blocks cascade;
drop table if exists public.likes cascade;
drop table if exists public.matches cascade;
drop table if exists public.passes cascade;
drop table if exists public.sessions cascade;
drop table if exists public.cafe_rooms cascade;
drop table if exists public.signups cascade;
drop table if exists public.users cascade;
