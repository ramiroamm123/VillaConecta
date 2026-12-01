/**
 * Expanded street-traced perimeter for Sector Villa Carolina (Riomar, Barranquilla, Colombia).
 * Preserves the original eastern/right contour while generously enclosing:
 * - Villa Carolina core: Parque Boulevard Villa Carolina, Boulevard de Villa Carolina,
 *   C.C. Villa Carolina and CAI Villa Carolina
 * - North / Northwest: Parque Karla González (Cl. 94 # 72) and the Calle 94 / Carrera 72 corridor
 * - Northeast / East: La Floresta (Carrera 75A / Calle 88 / Calle 87) keeping the eastern contour intact
 * - South / Southeast: El Limoncito (Calle 86 / Calle 87 / Carrera 70) and Parque del Tivoly
 *   (Cra. 70 / Cl. 91) down to Carrera 65
 */
export const VILLA_CAROLINA_POLYGON: [number, number][] = [
  [11.0152, -74.8215], // Suroeste: Carrera 65 con Calle 94 (borde Andalucía / conjuntos occidentales)
  [11.0225, -74.8226], // Oeste: Corredor occidental Calle 94 / Carrera 72
  [11.0268, -74.8212], // Noroeste: Envolviendo Parque Karla González (Cl. 94 # 72) y tramo Cra. 72
  [11.0278, -74.8132], // Norte: Eje Calle 92 / Carrera 75A (Villa Carolina / La Floresta)
  [11.0256, -74.8076], // Noreste: Contorno oriental conservado (La Floresta / Calle 87-88)
  [11.0215, -74.8075], // Este: Contorno oriental conservado (La Floresta / Carrera 75B)
  [11.016, -74.808], // Sureste: Expandido hacia El Limoncito (Calle 86 / Calle 87 / Carrera 70)
  [11.0148, -74.8138], // Sur: Eje Carrera 65 / El Limoncito y zona Parque del Tivoly
];

/** Synchronized bounding box derived directly from VILLA_CAROLINA_POLYGON for Overpass queries */
export const VILLA_CAROLINA_BBOX = {
  south: 11.0145,
  west: -74.823,
  north: 11.0281,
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
export const VILLA_CAROLINA_LABEL_POS: [number, number] = [11.0277, -74.8152];

/** Comfortable panning limits (~600 m margin around the expanded perimeter) */
export const VILLA_CAROLINA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [11.0095, -74.829],
  [11.033, -74.8015],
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
