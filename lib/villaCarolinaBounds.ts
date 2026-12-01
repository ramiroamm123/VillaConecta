/**
 * Exact street-traced perimeter for Sector Villa Carolina (Riomar, Barranquilla, Colombia),
 * aligned to the user's reference map contour:
 * - North border: trimmed cleanly along the northern residential edge (~11.0252–11.0255,
 *   right along the "Sector Villa Carolina" label and below Termoflores)
 * - West / Northwest: follows Calle 96 from Carrera 65 up to Carrera 72B, enclosing
 *   Parque Karla González and the western residential blocks
 * - East / Southeast: cleanly covers La Floresta and El Limoncito without invading
 *   neighboring industrial or outer zones
 * - South: follows Carrera 65 enclosing Parque del Tivoly / Parques del Tivoly
 */
export const VILLA_CAROLINA_POLYGON: [number, number][] = [
  [11.01915, -74.8207], // Suroeste: Calle 96 con Carrera 65
  [11.02265, -74.81955], // Oeste: Costado occidental de Calle 96 (Parque Karla González)
  [11.02555, -74.81685], // Noroeste: Calle 96 con Carrera 72B (debajo de Termoflores)
  [11.02545, -74.813], // Norte: Franja superior alineada con "Sector Villa Carolina"
  [11.0252, -74.80945], // Noreste: Borde norte de La Floresta
  [11.02235, -74.80885], // Este: Borde oriental cubriendo La Floresta
  [11.01915, -74.8098], // Sureste-Este: Cubriendo El Limoncito (Calle 87 / Calle 86)
  [11.01725, -74.81255], // Sureste: Carrera 65 con Calle 87 / Carrera 70 (Parque del Tivoly)
];

/** Synchronized bounding box derived directly from VILLA_CAROLINA_POLYGON for Overpass queries */
export const VILLA_CAROLINA_BBOX = {
  south: 11.017,
  west: -74.821,
  north: 11.0258,
  east: -74.8085,
} as const;

/** Outer ring used with VILLA_CAROLINA_POLYGON as a hole for a subtle exterior mask */
export const WORLD_MASK_RING: [number, number][] = [
  [90, -180],
  [90, 180],
  [-90, 180],
  [-90, -180],
];

/** Label anchor along the northern perimeter of Villa Carolina */
export const VILLA_CAROLINA_LABEL_POS: [number, number] = [11.02545, -74.8132];

/** Comfortable panning limits (~550 m margin around the Villa Carolina perimeter) */
export const VILLA_CAROLINA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [11.012, -74.8265],
  [11.0305, -74.803],
];

/**
 * Ray-casting point-in-polygon check for [lat, lng] against VILLA_CAROLINA_POLYGON.
 */
export function isPointInsideVillaCarolina(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;

  let inside = false;
  const poly = VILLA_CAROLINA_POLYGON;

  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i][0];
    const xi = poly[i][1];
    const yj = poly[j][0];
    const xj = poly[j][1];

    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;

    if (intersects) inside = !inside;
  }

  return inside;
}
