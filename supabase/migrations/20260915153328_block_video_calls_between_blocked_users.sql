-- Blocking already prevents new messages/matches/discovery visibility via
-- is_blocked() checks elsewhere, but video_calls only ever checked match
-- membership. Close that: a blocked pair can no longer create, see, or
-- update a video call for their (still-existing) match.

alter policy "Match participants can initiate a video call" on public.video_calls
with check (
  auth.uid() = initiated_by
  and exists (
    select 1 from public.matches m
    where m.id = video_calls.match_id
      and (m.user1_id = auth.uid() or m.user2_id = auth.uid())
      and not public.is_blocked(m.user1_id, m.user2_id)
  )
);

alter policy "Match participants can view their video calls" on public.video_calls
using (
  exists (
    select 1 from public.matches m
    where m.id = video_calls.match_id
      and (m.user1_id = auth.uid() or m.user2_id = auth.uid())
      and not public.is_blocked(m.user1_id, m.user2_id)
  )
);

alter policy "Match participants can update call status" on public.video_calls
using (
  exists (
    select 1 from public.matches m
    where m.id = video_calls.match_id
      and (m.user1_id = auth.uid() or m.user2_id = auth.uid())
      and not public.is_blocked(m.user1_id, m.user2_id)
  )
);
