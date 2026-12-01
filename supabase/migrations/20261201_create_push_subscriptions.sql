-- Tabla para suscripciones Web Push (VAPID) de vecinos de VillaConecta
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Permite que cualquier vecino (con o sin sesión) registre o actualice su suscripción push
DROP POLICY IF EXISTS "Allow upsert push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Allow upsert push subscriptions"
  ON public.push_subscriptions
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Allow update push subscriptions"
  ON public.push_subscriptions
  FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);
