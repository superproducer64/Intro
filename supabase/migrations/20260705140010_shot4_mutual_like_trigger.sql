-- Shot 4 Beat A: mutual-like match creation at the database layer
CREATE OR REPLACE FUNCTION public.handle_mutual_like()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.direction = 'like'
     AND NOT public.is_blocked(NEW.swiper_id, NEW.target_id)
     AND EXISTS (
       SELECT 1 FROM public.swipes
       WHERE swiper_id = NEW.target_id
         AND target_id = NEW.swiper_id
         AND direction = 'like'
     )
  THEN
    INSERT INTO public.matches (user1_id, user2_id)
    VALUES (
      LEAST(NEW.swiper_id, NEW.target_id),
      GREATEST(NEW.swiper_id, NEW.target_id)
    )
    ON CONFLICT (user1_id, user2_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_handle_mutual_like ON public.swipes;
CREATE TRIGGER trg_handle_mutual_like
AFTER INSERT OR UPDATE OF direction ON public.swipes
FOR EACH ROW
EXECUTE FUNCTION public.handle_mutual_like();
