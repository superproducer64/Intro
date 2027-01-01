-- profiles already has "view non-blocked profiles" (auth.uid() = id OR NOT is_blocked(auth.uid(), id)).
-- profile_photos/prompts/interests were left at a blanket "any authenticated user" SELECT with no
-- per-row check at all, so a blocked user's photos/prompts/interests stayed fetchable by id even
-- though their profile row itself is hidden. Bring these three in line with the existing pattern.
alter policy "Photos are viewable by authenticated users" on public.profile_photos
  using (auth.uid() = user_id or not is_blocked(auth.uid(), user_id));

alter policy "view prompts" on public.prompts
  using (auth.uid() = user_id or not is_blocked(auth.uid(), user_id));

alter policy "view interests" on public.interests
  using (auth.uid() = user_id or not is_blocked(auth.uid(), user_id));
