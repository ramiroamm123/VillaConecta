-- =====================================================================
-- VillaConecta: Sincronización automática de neighborhood_role por points
-- =====================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS points integer NOT NULL DEFAULT 0;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS neighborhood_role text NOT NULL DEFAULT 'Vecino Nuevo';

-- Función canónica de cálculo de rol vecinal según puntaje
CREATE OR REPLACE FUNCTION public.compute_neighborhood_role(p_points integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN COALESCE(p_points, 0) >= 700 THEN 'Líder Villa Carolina'
    WHEN COALESCE(p_points, 0) >= 300 THEN 'Vigilante del Barrio'
    WHEN COALESCE(p_points, 0) >= 100 THEN 'Vecino Colaborador'
    ELSE 'Vecino Nuevo'
  END;
$$;

-- Trigger en profiles: mantiene neighborhood_role sincronizado automáticamente al cambiar points
CREATE OR REPLACE FUNCTION public.sync_profile_neighborhood_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.neighborhood_role IS NULL OR btrim(NEW.neighborhood_role) = '' THEN
      NEW.neighborhood_role := public.compute_neighborhood_role(COALESCE(NEW.points, 0));
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (NEW.points IS DISTINCT FROM OLD.points OR NEW.neighborhood_role IS NULL) THEN
    NEW.neighborhood_role := public.compute_neighborhood_role(COALESCE(NEW.points, 0));
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_neighborhood_role ON public.profiles;
CREATE TRIGGER trg_sync_profile_neighborhood_role
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_profile_neighborhood_role();

-- Actualiza trigger de map_reports para sumar +50 pts y actualizar neighborhood_role en un solo paso
CREATE OR REPLACE FUNCTION public.award_points_on_map_report_approved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'approved'
       AND COALESCE(NEW.points_awarded, false) = false
       AND NEW.author_id IS NOT NULL THEN
      UPDATE public.profiles
      SET
        points = COALESCE(points, 0) + 50,
        neighborhood_role = public.compute_neighborhood_role(COALESCE(points, 0) + 50)
      WHERE id = NEW.author_id;
      NEW.points_awarded := true;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IS DISTINCT FROM 'approved'
       AND NEW.status = 'approved'
       AND COALESCE(OLD.points_awarded, false) = false
       AND COALESCE(NEW.points_awarded, false) = false
       AND NEW.author_id IS NOT NULL THEN
      UPDATE public.profiles
      SET
        points = COALESCE(points, 0) + 50,
        neighborhood_role = public.compute_neighborhood_role(COALESCE(points, 0) + 50)
      WHERE id = NEW.author_id;
      NEW.points_awarded := true;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- Backfill de todos los perfiles existentes acorde a sus puntos actuales
UPDATE public.profiles
SET neighborhood_role = public.compute_neighborhood_role(COALESCE(points, 0));

-- Asegura que profiles esté publicado en Supabase Realtime (idempotente)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;
