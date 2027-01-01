-- Once either party blocks the other, hide the match and its message history
-- from both sides (symmetric, matches the industry-standard block behavior).
-- New message/match creation and video calls were already blocked; this closes
-- the remaining gap where existing matches/messages stayed visible after a block.
alter policy "view own matches" on public.matches
  using ((auth.uid() = user1_id or auth.uid() = user2_id) and not is_blocked(user1_id, user2_id));

alter policy "view own messages" on public.messages
  using ((auth.uid() = sender_id or auth.uid() = receiver_id) and not is_blocked(sender_id, receiver_id));
