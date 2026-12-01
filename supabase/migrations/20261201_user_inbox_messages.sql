-- =====================================================================
-- VillaConecta: Buzón de notificaciones (Aprobaciones con puntos + Rechazos)
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.user_inbox_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_type text NOT NULL DEFAULT 'rejected'
    CHECK (notification_type IN ('approved', 'rejected')),
  item_type text NOT NULL CHECK (item_type IN ('map_report', 'collection_evidence', 'news_post')),
  item_id uuid,
  item_title text NOT NULL,
  item_category text,
  reason text NOT NULL,
  points_awarded integer NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  dedupe_key text,
  rejected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Compatibilidad si la tabla ya existía de una ejecución previa
ALTER TABLE public.user_inbox_messages
  ADD COLUMN IF NOT EXISTS notification_type text NOT NULL DEFAULT 'rejected';
ALTER TABLE public.user_inbox_messages
  ADD COLUMN IF NOT EXISTS points_awarded integer NOT NULL DEFAULT 0;
ALTER TABLE public.user_inbox_messages
  ADD COLUMN IF NOT EXISTS dedupe_key text;

CREATE INDEX IF NOT EXISTS idx_user_inbox_messages_user_created
  ON public.user_inbox_messages (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_inbox_messages_user_unread
  ON public.user_inbox_messages (user_id, is_read);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_inbox_messages_dedupe
  ON public.user_inbox_messages (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

ALTER TABLE public.user_inbox_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own inbox messages" ON public.user_inbox_messages;
CREATE POLICY "Users can view own inbox messages"
  ON public.user_inbox_messages
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can send inbox messages" ON public.user_inbox_messages;
CREATE POLICY "Admins can send inbox messages"
  ON public.user_inbox_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Users can mark own inbox messages read" ON public.user_inbox_messages;
CREATE POLICY "Users can mark own inbox messages read"
  ON public.user_inbox_messages
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins can delete inbox messages" ON public.user_inbox_messages;
CREATE POLICY "Users or admins can delete inbox messages"
  ON public.user_inbox_messages
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- Función idempotente SECURITY DEFINER para enviar notificaciones de aprobación
-- tanto cuando aprueba el [Admin] como cuando aprueba la validación comunitaria.
CREATE OR REPLACE FUNCTION public.create_approval_inbox_message(
  p_user_id uuid,
  p_item_type text,
  p_item_id uuid,
  p_item_title text,
  p_item_category text,
  p_message text,
  p_points integer,
  p_dedupe_key text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_valid boolean := false;
BEGIN
  IF v_caller IS NULL OR p_user_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_item_type = 'map_report' AND p_item_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.map_reports
      WHERE id = p_item_id AND status IN ('approved', 'resolved')
    ) INTO v_valid;
  ELSIF p_item_type = 'collection_evidence' AND p_item_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.map_reports
      WHERE id = p_item_id AND status = 'resolved'
    ) INTO v_valid;
  ELSIF p_item_type = 'news_post' AND p_item_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.news_posts
      WHERE id = p_item_id AND status = 'approved'
    ) INTO v_valid;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = v_caller AND role = 'admin'
    ) INTO v_valid;
  END IF;

  IF NOT v_valid THEN
    RETURN false;
  END IF;

  INSERT INTO public.user_inbox_messages (
    user_id,
    notification_type,
    item_type,
    item_id,
    item_title,
    item_category,
    reason,
    points_awarded,
    dedupe_key,
    rejected_by,
    is_read
  )
  VALUES (
    p_user_id,
    'approved',
    p_item_type,
    p_item_id,
    p_item_title,
    p_item_category,
    p_message,
    GREATEST(0, COALESCE(p_points, 0)),
    p_dedupe_key,
    v_caller,
    false
  )
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL
  DO NOTHING;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_approval_inbox_message(
  uuid, text, uuid, text, text, text, integer, text
) TO authenticated;

-- Habilitar Realtime para alertas instantáneas en el buzón (seguro si ya existe)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'user_inbox_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_inbox_messages;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
