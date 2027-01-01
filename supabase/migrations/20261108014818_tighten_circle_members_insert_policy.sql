DROP POLICY IF EXISTS cm_insert ON public.circle_members;

CREATE POLICY cm_insert ON public.circle_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.circles c
      WHERE c.id = circle_id AND c.is_public = true
    )
  );
