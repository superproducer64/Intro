-- Storage RLS: convention is {user_id}/{filename} as the object path.
-- These buckets are public for read (fast CDN delivery to matches/discover),
-- but writes are restricted to the owning user's folder.

create policy "Authenticated users can view profile photos"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'profile-photos');

create policy "Users can upload to their own photo folder"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can update their own photos"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can delete their own photos"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Authenticated users can view profile videos"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'profile-videos');

create policy "Users can upload to their own video folder"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'profile-videos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can update their own video"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'profile-videos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can delete their own video"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'profile-videos' and (storage.foldername(name))[1] = auth.uid()::text);
