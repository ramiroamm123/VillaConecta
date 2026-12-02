-- =====================================================================
-- VillaConecta: Lectura pública/autenticada de campos básicos de perfiles
-- Soluciona que otros vecinos aparezcan como "Vecino" (VE) por RLS restrictivo
-- =====================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Permite a vecinos autenticados y visitantes leer los datos públicos básicos
-- (nombre, avatar, rango vecinal, puntos y rol) para VeciConecta, MapasConecta y VillaNoticias.
DROP POLICY IF EXISTS "Anyone can view public neighbor profiles" ON public.profiles;
CREATE POLICY "Anyone can view public neighbor profiles"
  ON public.profiles
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Función RPC de respaldo que expone únicamente campos públicos del perfil
CREATE OR REPLACE FUNCTION public.get_public_profiles(p_ids uuid[])
RETURNS TABLE (
  id uuid,
  full_name text,
  avatar_url text,
  role text,
  points integer,
  neighborhood_role text,
  muted_until timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.full_name,
    p.avatar_url,
    p.role::text,
    COALESCE(p.points, 0) AS points,
    p.neighborhood_role,
    p.muted_until
  FROM public.profiles p
  WHERE p.id = ANY(p_ids);
$$;

GRANT EXECUTE ON FUNCTION public.get_public_profiles(uuid[]) TO anon, authenticated;
