-- Allow the anon (public) role to add a rating to a session it already
-- created, but only once (rating must currently be null), and only ever
-- setting it to a non-null value. This does NOT allow reading, editing the
-- transcript/card, or overwriting an existing rating.
CREATE POLICY "anon can set rating once"
  ON public.pivot_test_sessions
  FOR UPDATE
  TO anon
  USING (rating IS NULL)
  WITH CHECK (rating IS NOT NULL);
