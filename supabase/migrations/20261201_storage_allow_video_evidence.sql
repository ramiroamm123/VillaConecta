-- =====================================================================
-- VillaConecta: Permitir videos de evidencia (<= 20 MB) en Storage
-- Bucket: villaconecta-media
-- =====================================================================

-- Aumentar el límite de tamaño del bucket a al menos 20 MB si era menor,
-- y agregar MIME types de video si allowed_mime_types está restringido.
UPDATE storage.buckets
SET
  file_size_limit = CASE
    WHEN file_size_limit IS NULL THEN 20971520
    WHEN file_size_limit < 20971520 THEN 20971520
    ELSE file_size_limit
  END,
  allowed_mime_types = CASE
    WHEN allowed_mime_types IS NULL THEN NULL
    ELSE (
      SELECT ARRAY(
        SELECT DISTINCT m
        FROM unnest(
          allowed_mime_types || ARRAY[
            'video/mp4',
            'video/webm',
            'video/quicktime',
            'video/3gpp',
            'video/x-m4v'
          ]
        ) AS m
      )
    )
  END
WHERE id = 'villaconecta-media';
