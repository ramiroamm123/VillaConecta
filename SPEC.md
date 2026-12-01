# VillaConecta — Especificación Maestra
PWA de participación cívica y gestión barrial para Villa Carolina (Barranquilla). Stack: Next.js, Tailwind CSS, Supabase (Auth, DB, Storage, Realtime), Leaflet + OpenStreetMap, Gemini API.

## Barra superior fija (en todas las pantallas)
1. Botón "⚡ Sin señal": abre modal offline (guardado con Service Worker) con el Centro Comercial Villa Carolina como punto de encuentro preestablecido ante apagones, mapa SVG estático liviano del sector y protocolo vecinal.
2. Botón "🚨 Cuadrante": enlace directo tel: al cuadrante policial de Villa Carolina + botón para copiar/compartir coordenadas GPS actuales.

## 3 Pestañas inferiores
1. MapasConecta (2 mapas):
   - Alumbrado y Ruta Segura: botón "Reportar falta de luz" arriba a la izquierda (foto + ubicación/GPS). Pin inicia en revisión; vecinos votan Like/Dislike o admin aprueba. Pines aprobados muestran ícono verde pequeño en esquina superior derecha; al tocarlo muestra foto original y botones "A mí también me afecta" y "Ya lo arreglaron" (pide foto + confirmación de 2 vecinos o admin). Con suficiente apoyo, Gemini API redacta solicitud formal para Alcaldía/alumbrado. Calcula ruta segura evitando zonas oscuras.
   - Canecas, Basuras y Escombros: canecas con tipo de residuo y ruta más rápida. Botones "Registrar nuevo bote" y "Registrar escombros o basura" con el mismo flujo de validación, apoyo, solicitud con IA y botón "Recogido" (foto + confirmación de 2 vecinos o admin).
2. VeciConecta (Chat comunitario):
   - 3 canales: General, Parques y Basuras, Civismo y JAC. Texto e imágenes.
   - Admins tienen etiqueta visible [Admin] y pueden silenciar indefinidamente del chat o banear cuentas indefinidamente.
3. VillaNoticias:
   - Etiquetas: Apagón, Movilidad, Campaña Parque, General.
   - Noticias prioritarias de admins abren un pop-up centrado que tapa parte de la pantalla con botón X para cerrar.
   - Botón "Subir evento o noticia" para vecinos (nombre, duración, imagen referente) que pasa a aprobación de admins.

## Roles y Acceso Híbrido
- Visitante (sin cuenta): ve MapasConecta, VillaNoticias, Sin señal y Cuadrante. No ve VeciConecta.
- Vecino registrado: acceso completo + chat + reportes + votos + proponer noticias.
- Silenciado: bloqueado de escribir/mandar fotos en VeciConecta indefinidamente.
- Baneado: bloqueo indefinido de toda interacción.
- Admin: moderación total, aprobaciones, pop-ups, silencio y baneo.
