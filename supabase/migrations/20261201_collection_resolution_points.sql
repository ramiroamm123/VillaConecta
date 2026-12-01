-- =====================================================================
-- VillaConecta: Recolección de basura ("Ya está recogida") + puntos idempotentes
-- =====================================================================

-- 1. Columnas de auditoría y validación de recolección en map_reports
ALTER TABLE public.map_reports
  ADD COLUMN IF NOT EXISTS collected_by_type text
    CHECK (collected_by_type IS NULL OR collected_by_type IN ('self', 'other'));

ALTER TABLE public.map_reports
  ADD COLUMN IF NOT EXISTS collected_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.map_reports
  ADD COLUMN IF NOT EXISTS collection_status text NOT NULL DEFAULT 'none'
    CHECK (collection_status IN ('none', 'pending_approval', 'approved', 'rejected'));

ALTER TABLE public.map_reports
  ADD COLUMN IF NOT EXISTS collection_points_awarded boolean NOT NULL DEFAULT false;

-- 2. Trigger idempotente: al pasar a 'resolved' con recolección aprobada por 'self',
--    otorga +100 puntos una sola vez al usuario que marcó "La recogí yo".
CREATE OR REPLACE FUNCTION public.award_points_on_collection_resolved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'resolved'
       AND COALESCE(OLD.collection_points_awarded, false) = false
       AND COALESCE(NEW.collection_points_awarded, false) = false
       AND NEW.collected_by_type = 'self'
       AND NEW.collected_by_user_id IS NOT NULL
       AND COALESCE(NEW.collection_status, 'approved') <> 'rejected' THEN
      UPDATE public.profiles
      SET points = COALESCE(points, 0) + 100
      WHERE id = NEW.collected_by_user_id;

      NEW.collection_points_awarded := true;
      NEW.collection_status := 'approved';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_points_on_collection_resolved ON public.map_reports;
CREATE TRIGGER trg_award_points_on_collection_resolved
  BEFORE UPDATE ON public.map_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.award_points_on_collection_resolved();
