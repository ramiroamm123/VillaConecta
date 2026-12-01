/**
 * Expanded street-traced perimeter for Barrio Villa Carolina (Riomar, Barranquilla, Colombia).
 * Generously covers the full residential footprint of Villa Carolina and its border parks/complexes:
 * - South / Southeast: Parque del Tivoly & Conjunto Residencial Parques del Tivoly (Cra. 70 / Cl. 91),
 *   extending to Carrera 65 and the Andalucía / La Floresta limits
 * - North / Northwest: Parque Karla González (Cl. 94 # 72) and the surrounding Calle 94 / Carrera 72
 *   residential corridor (up to -74.8226 / 11.0270)
 * - Core interior: Parque Boulevard Villa Carolina, Boulevard de Villa Carolina, C.C. Villa Carolina
 *   and CAI Villa Carolina
 */
export const VILLA_CAROLINA_POLYGON: [number, number][] = [
  [11.0162, -74.8215], // Suroeste: Carrera 65 con Calle 94 (borde Andalucía / conjuntos occidentales)
  [11.0225, -74.8226], // Oeste: Corredor occidental Calle 94 / Carrera 72
  [11.0268, -74.8212], // Noroeste: Envolviendo Parque Karla González (Cl. 94 # 72) y tramo Cra. 72
  [11.027, -74.8128], // Norte: Eje Calle 92 / Carrera 75A
  [11.0256, -74.808], // Noreste: Carrera 75B / límite con La Floresta
  [11.0215, -74.8075], // Este: Borde oriental hacia La Floresta / Carrera 75B
  [11.0178, -74.8092], // Sureste: Transición Calle 86-87 hacia Andalucía / Carrera 75
  [11.0155, -74.8138], // Sur: Eje Carrera 65 / límite con Andalucía y zona Parque del Tivoly
];

/** Synchronized bounding box derived directly from VILLA_CAROLINA_POLYGON for Overpass queries */
export const VILLA_CAROLINA_BBOX = {
  south: 11.0152,
  west: -74.823,
  north: 11.0273,
  east: -74.8072,
} as const;

/** Outer ring used with VILLA_CAROLINA_POLYGON as a hole for a subtle exterior mask */
export const WORLD_MASK_RING: [number, number][] = [
  [90, -180],
  [90, 180],
  [-90, 180],
  [-90, -180],
];

/** Label anchor along the northern perimeter of Villa Carolina */
export const VILLA_CAROLINA_LABEL_POS: [number, number] = [11.0269, -74.8152];

/** Comfortable panning limits (~600 m margin around the expanded Villa Carolina perimeter) */
export const VILLA_CAROLINA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [11.01, -74.829],
  [11.0325, -74.8015],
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
