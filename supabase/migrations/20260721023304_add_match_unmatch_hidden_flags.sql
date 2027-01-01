alter table public.matches
  add column hidden_by_user1 boolean not null default false,
  add column hidden_by_user2 boolean not null default false;

create policy "unmatch own side" on public.matches
  for update
  using (auth.uid() = user1_id or auth.uid() = user2_id)
  with check (auth.uid() = user1_id or auth.uid() = user2_id);
