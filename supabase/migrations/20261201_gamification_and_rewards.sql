-- =====================================================================
-- VillaConecta: Gamificación (puntos + roles) y VillaBeneficios (bonos)
-- =====================================================================

-- 1. Columna de puntos en profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS points integer NOT NULL DEFAULT 0;

-- 2. Bandera idempotente en map_reports para asegurar que +50 pts se sumen solo una vez
ALTER TABLE public.map_reports
  ADD COLUMN IF NOT EXISTS points_awarded boolean NOT NULL DEFAULT false;

-- 3. Trigger automático: +50 puntos al creador del reporte cuando pasa a 'approved'
--    (tanto al aprobar un reporte pendiente como cuando un Admin crea uno aprobado directo)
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
      SET points = COALESCE(points, 0) + 50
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
      SET points = COALESCE(points, 0) + 50
      WHERE id = NEW.author_id;
      NEW.points_awarded := true;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_points_on_map_report_approved ON public.map_reports;
CREATE TRIGGER trg_award_points_on_map_report_approved
  BEFORE INSERT OR UPDATE ON public.map_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.award_points_on_map_report_approved();

-- 4. Catálogo de Alianzas y Bonos (public.rewards)
CREATE TABLE IF NOT EXISTS public.rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name text NOT NULL,
  title text NOT NULL,
  description text,
  points_cost integer NOT NULL CHECK (points_cost > 0),
  image_url text,
  icon text DEFAULT '🎁',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rewards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view active rewards" ON public.rewards;
CREATE POLICY "Anyone can view active rewards"
  ON public.rewards
  FOR SELECT
  TO anon, authenticated
  USING (
    is_active = true
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can manage rewards" ON public.rewards;
CREATE POLICY "Admins can manage rewards"
  ON public.rewards
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- 5. Canjes de Cupones (public.reward_redemptions)
CREATE TABLE IF NOT EXISTS public.reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reward_id uuid NOT NULL REFERENCES public.rewards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  points_spent integer NOT NULL CHECK (points_spent >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used')),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reward_redemptions_user_id
  ON public.reward_redemptions(user_id);

ALTER TABLE public.reward_redemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own redemptions" ON public.reward_redemptions;
CREATE POLICY "Users can view own redemptions"
  ON public.reward_redemptions
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Users can insert own redemptions" ON public.reward_redemptions;
CREATE POLICY "Users can insert own redemptions"
  ON public.reward_redemptions
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can mark own redemptions used" ON public.reward_redemptions;
CREATE POLICY "Users can mark own redemptions used"
  ON public.reward_redemptions
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 6. Función atómica RPC para canjear un bono descontando puntos y generando código único (ej. VC-84A2)
CREATE OR REPLACE FUNCTION public.redeem_reward(p_reward_id uuid)
RETURNS public.reward_redemptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_reward public.rewards%ROWTYPE;
  v_points integer;
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_attempt integer := 0;
  v_redemption public.reward_redemptions%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para canjear un beneficio.';
  END IF;

  SELECT * INTO v_reward
  FROM public.rewards
  WHERE id = p_reward_id AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este beneficio ya no está disponible.';
  END IF;

  SELECT COALESCE(points, 0) INTO v_points
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró tu perfil de vecino.';
  END IF;

  IF v_points < v_reward.points_cost THEN
    RAISE EXCEPTION 'No tienes puntos suficientes para canjear este bono.';
  END IF;

  -- Descontar puntos
  UPDATE public.profiles
  SET points = points - v_reward.points_cost
  WHERE id = v_user_id;

  -- Generar código único formato VC-XXXX (6 caracteres alfanuméricos + guion)
  LOOP
    v_attempt := v_attempt + 1;
    v_code := 'VC-' ||
      substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1) ||
      substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1) ||
      substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1) ||
      substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);

    BEGIN
      INSERT INTO public.reward_redemptions (
        reward_id,
        user_id,
        code,
        points_spent,
        status
      )
      VALUES (
        v_reward.id,
        v_user_id,
        v_code,
        v_reward.points_cost,
        'active'
      )
      RETURNING * INTO v_redemption;

      RETURN v_redemption;
    EXCEPTION WHEN unique_violation THEN
      IF v_attempt >= 12 THEN
        RAISE EXCEPTION 'No se pudo generar un código único. Intenta nuevamente.';
      END IF;
    END;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.redeem_reward(uuid) TO authenticated;
