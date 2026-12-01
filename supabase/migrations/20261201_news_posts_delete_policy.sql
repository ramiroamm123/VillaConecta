-- Permite eliminar eventos/noticias en public.news_posts (política RLS DELETE)
ALTER TABLE public.news_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins eliminan noticias" ON public.news_posts;
CREATE POLICY "Admins eliminan noticias"
  ON public.news_posts
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );
