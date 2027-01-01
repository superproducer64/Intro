-- Shot 5 Beat A: lock the chat doors, wire the live feed

-- 1. Replace the permissive INSERT policy: messages only within a real,
--    honest match (match_id must belong to this exact pair), never blocked.
DROP POLICY IF EXISTS "send own messages" ON public.messages;
CREATE POLICY "send messages within own match" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND sender_id <> receiver_id
    AND NOT public.is_blocked(sender_id, receiver_id)
    AND EXISTS (
      SELECT 1 FROM public.matches m
      WHERE m.id = match_id
        AND ((m.user1_id = sender_id AND m.user2_id = receiver_id)
          OR (m.user1_id = receiver_id AND m.user2_id = sender_id))
    )
  );

-- 2. Receivers may mark messages read — and ONLY that.
CREATE POLICY "receiver marks read" ON public.messages
  FOR UPDATE TO authenticated
  USING (auth.uid() = receiver_id)
  WITH CHECK (auth.uid() = receiver_id);

-- Column-level lock: authenticated role may update read_at and nothing else
REVOKE UPDATE ON public.messages FROM authenticated;
GRANT UPDATE (read_at) ON public.messages TO authenticated;

-- 3. Realtime: publish messages so chat delivers live
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
