-- Cafe: hide messages and participants between blocked users
DROP POLICY IF EXISTS "Messages are viewable by authenticated users" ON public.cafe_messages;
CREATE POLICY "Messages are viewable by authenticated users" ON public.cafe_messages
  FOR SELECT TO authenticated
  USING (NOT public.is_blocked(auth.uid(), user_id));

DROP POLICY IF EXISTS "Participants are viewable by authenticated users" ON public.cafe_participants;
CREATE POLICY "Participants are viewable by authenticated users" ON public.cafe_participants
  FOR SELECT TO authenticated
  USING (NOT public.is_blocked(auth.uid(), user_id));

-- Circles: prompt answers, posts and reactions honor blocks
DROP POLICY IF EXISTS pr_select ON public.prompt_responses;
CREATE POLICY pr_select ON public.prompt_responses
  FOR SELECT
  USING (
    NOT public.is_blocked(auth.uid(), user_id)
    AND public.is_circle_member((SELECT p.circle_id FROM public.prompts p WHERE p.id = prompt_responses.prompt_id))
  );

DROP POLICY IF EXISTS posts_select ON public.posts;
CREATE POLICY posts_select ON public.posts
  FOR SELECT
  USING (
    NOT public.is_blocked(auth.uid(), user_id)
    AND public.is_circle_member(circle_id)
  );

DROP POLICY IF EXISTS reactions_select ON public.post_reactions;
CREATE POLICY reactions_select ON public.post_reactions
  FOR SELECT
  USING (
    NOT public.is_blocked(auth.uid(), user_id)
    AND public.is_circle_member((SELECT po.circle_id FROM public.posts po WHERE po.id = post_reactions.post_id))
  );

-- Reports can point at the specific content being reported
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS content_type text,
  ADD COLUMN IF NOT EXISTS content_id uuid,
  ADD COLUMN IF NOT EXISTS content_excerpt text;
