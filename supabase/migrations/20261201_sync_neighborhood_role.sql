-- =====================================================================
-- VillaConecta: Único rol vecinal activo por usuario (sincronizado con points)
-- =====================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS points integer NOT NULL DEFAULT 0;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS neighborhood_role text NOT NULL DEFAULT 'Vecino Nuevo';

-- Función canónica: devuelve siempre UN único rol vecinal según el puntaje actual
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

-- Normaliza todos los perfiles existentes sobrescribiendo cualquier rol anterior
UPDATE public.profiles
SET neighborhood_role = public.compute_neighborhood_role(COALESCE(points, 0));

-- Restricción CHECK: garantiza que neighborhood_role sea siempre uno solo de los 4 rangos válidos
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_neighborhood_role_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_neighborhood_role_check
  CHECK (
    neighborhood_role IN (
      'Vecino Nuevo',
      'Vecino Colaborador',
      'Vigilante del Barrio',
      'Líder Villa Carolina'
    )
  );

-- Trigger en profiles: sobrescribe neighborhood_role por completo ante cualquier cambio de points
CREATE OR REPLACE FUNCTION public.sync_profile_neighborhood_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.points := GREATEST(0, COALESCE(NEW.points, 0));
  NEW.neighborhood_role := public.compute_neighborhood_role(NEW.points);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_neighborhood_role ON public.profiles;
CREATE TRIGGER trg_sync_profile_neighborhood_role
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_profile_neighborhood_role();

-- Trigger de map_reports: suma +50 pts una sola vez y sobrescribe neighborhood_role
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
