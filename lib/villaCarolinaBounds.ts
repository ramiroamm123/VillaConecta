/**
 * Expanded street-traced perimeter for Barrio Villa Carolina (Riomar, Barranquilla, Colombia).
 * Generously covers the full residential footprint of Villa Carolina and its border complexes:
 * - South / Southwest: Carrera 65 axis & Andalucía border (covering Parques del Tivoly on Cra. 70 #91-35)
 * - West / Northwest: Calle 94 corridor (passing C.C. Villa Carolina and western residential complexes)
 * - North / Northeast: Calle 92, Carrera 75A & Carrera 75B toward La Floresta
 * - East / Southeast: La Floresta / Carrera 75B eastern edge down through Calle 86-87 toward Andalucía
 */
export const VILLA_CAROLINA_POLYGON: [number, number][] = [
  [11.0165, -74.8198], // Suroeste: Carrera 65 con Calle 94 (borde Andalucía / conjuntos occidentales)
  [11.0215, -74.8191], // Oeste: Eje Calle 94 (altura C.C. Villa Carolina y sector Cra. 70 / Parques del Tivoly)
  [11.0259, -74.8172], // Noroeste: Extremo norte de Calle 94
  [11.0262, -74.8128], // Norte: Calle 92 con Carrera 75A
  [11.0255, -74.8084], // Noreste: Carrera 75B / límite con La Floresta
  [11.0216, -74.8079], // Este: Borde oriental hacia La Floresta / Carrera 75B
  [11.0182, -74.8096], // Sureste: Transición Calle 86-87 hacia Andalucía / Carrera 75
  [11.0159, -74.8136], // Sur: Eje Carrera 65 / límite con Andalucía
];

/** Synchronized bounding box derived directly from VILLA_CAROLINA_POLYGON for Overpass queries */
export const VILLA_CAROLINA_BBOX = {
  south: 11.0155,
  west: -74.8202,
  north: 11.0266,
  east: -74.8075,
} as const;

/** Outer ring used with VILLA_CAROLINA_POLYGON as a hole for a subtle exterior mask */
export const WORLD_MASK_RING: [number, number][] = [
  [90, -180],
  [90, 180],
  [-90, 180],
  [-90, -180],
];

/** Label anchor along the northern perimeter of Villa Carolina */
export const VILLA_CAROLINA_LABEL_POS: [number, number] = [11.0262, -74.8138];

/** Comfortable panning limits (~550 m margin around the expanded Villa Carolina perimeter) */
export const VILLA_CAROLINA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [11.0105, -74.826],
  [11.0315, -74.802],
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
