alter table public.matches
  add column seen_by_user1 boolean not null default false,
  add column seen_by_user2 boolean not null default false;
