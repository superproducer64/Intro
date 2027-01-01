-- Both buckets are public, so object reads work via public URL without needing
-- a SELECT policy. Broad SELECT policies only add the ability to LIST all
-- filenames in the bucket via the storage API, which is unwanted exposure.
-- Drop them; public URL access for displaying photos/videos is unaffected.

drop policy if exists "Authenticated users can view profile photos" on storage.objects;
drop policy if exists "Users can read profile photos" on storage.objects;
drop policy if exists "Authenticated users can view profile videos" on storage.objects;
