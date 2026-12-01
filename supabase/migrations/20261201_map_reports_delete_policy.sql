-- Permite a los administradores eliminar puntos/reportes en public.map_reports
ALTER TABLE public.map_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins eliminan reportes de mapa" ON public.map_reports;
CREATE POLICY "Admins eliminan reportes de mapa"
  ON public.map_reports
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );
