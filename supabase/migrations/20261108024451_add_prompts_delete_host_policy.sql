CREATE POLICY prompts_delete ON public.prompts
  FOR DELETE
  TO authenticated
  USING (public.is_circle_host(circle_id));
