create table if not exists public.profile_prompts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  prompt_question text not null,
  answer text not null default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, prompt_question)
);
create index if not exists profile_prompts_user_idx on public.profile_prompts(user_id);
alter table public.profile_prompts enable row level security;
create policy "profile_prompts readable by signed-in users" on public.profile_prompts
  for select to authenticated using (true);
create policy "profile_prompts insert own" on public.profile_prompts
  for insert to authenticated with check (auth.uid() = user_id);
create policy "profile_prompts update own" on public.profile_prompts
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "profile_prompts delete own" on public.profile_prompts
  for delete to authenticated using (auth.uid() = user_id);
notify pgrst, 'reload schema';
