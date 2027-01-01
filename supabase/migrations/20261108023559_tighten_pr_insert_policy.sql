
-- Require circle membership to answer a prompt
DROP POLICY IF EXISTS pr_insert ON public.prompt_responses;

CREATE POLICY pr_insert ON public.prompt_responses
  FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND is_circle_member(
      (SELECT circle_id FROM public.prompts WHERE id = prompt_id)
    )
  );
