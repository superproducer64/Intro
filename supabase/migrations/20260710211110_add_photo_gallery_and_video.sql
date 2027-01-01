-- Gallery table for multiple profile photos, reorderable
create table public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  photo_url text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.profile_photos enable row level security;

-- Any authenticated user can view any profile's photos (needed for discover/matching)
create policy "Photos are viewable by authenticated users"
  on public.profile_photos for select
  to authenticated
  using (true);

-- Users can only insert/update/delete their own photos
create policy "Users can insert their own photos"
  on public.profile_photos for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their own photos"
  on public.profile_photos for update
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can delete their own photos"
  on public.profile_photos for delete
  to authenticated
  using (auth.uid() = user_id);

create index profile_photos_user_id_idx on public.profile_photos(user_id, sort_order);

-- Migrate existing single photo_url values into the new gallery table as position 0
insert into public.profile_photos (user_id, photo_url, sort_order)
select id, photo_url, 0
from public.profiles
where photo_url is not null and photo_url != '';

-- Single video slot lives directly on profiles (1:1, no ordering needed)
alter table public.profiles add column video_url text;

comment on column public.profiles.photo_url is 'DEPRECATED: legacy single-photo field, superseded by profile_photos gallery table. Retained for backward compatibility during client migration — do not use for new writes.';
