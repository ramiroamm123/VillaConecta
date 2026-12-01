-- Agrega soporte para "Eventos Importantes" (ventana emergente al abrir VillaConecta)
ALTER TABLE public.news_posts
  ADD COLUMN IF NOT EXISTS is_important boolean NOT NULL DEFAULT false;

ALTER TABLE public.news_posts
  ADD COLUMN IF NOT EXISTS location text;

-- Habilita Supabase Realtime para public.news_posts (idempotente)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'news_posts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.news_posts;
  END IF;
END $$;
