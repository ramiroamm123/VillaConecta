/**
 * Exact pixel-calibrated perimeter for Sector Villa Carolina (Riomar, Barranquilla, Colombia),
 * matching the reference contour faithfully vertex-by-vertex:
 * - West / Southwest: solid green contour along Calle 96 from Carrera 65 to Carrera 72B
 * - North: straight top edge just above "Sector Villa Carolina" (below Termoflores)
 * - East / Southeast: exact original right contour via La Floresta, Calle 87 / Carrera 75
 *   down to Calle 87 / Carrera 65
 * - South: straight Carrera 65 corridor closing back to Calle 96
 */
export const VILLA_CAROLINA_POLYGON: [number, number][] = [
  [11.019, -74.82068], // Suroeste: Calle 96 con Carrera 65
  [11.0227, -74.81922], // Oeste: Quiebre occidental sobre Calle 96
  [11.0256, -74.81663], // Noroeste: Esquina superior izquierda (Calle 96 / Carrera 72B)
  [11.02534, -74.81034], // Noreste-Norte: Esquina superior derecha sobre "Sector Villa Carolina"
  [11.02451, -74.80971], // Noreste: Chaflán superior derecho hacia La Floresta
  [11.02255, -74.80995], // Este: Borde oriental (La Floresta)
  [11.02145, -74.81155], // Sureste-Este: Quiebre Calle 87 con Carrera 75
  [11.01745, -74.8133], // Sureste: Calle 87 con Carrera 65
];

/** Synchronized bounding box derived directly from VILLA_CAROLINA_POLYGON for Overpass queries */
export const VILLA_CAROLINA_BBOX = {
  south: 11.0172,
  west: -74.821,
  north: 11.0259,
  east: -74.8094,
} as const;

/** Outer ring used with VILLA_CAROLINA_POLYGON as a hole for a subtle exterior mask */
export const WORLD_MASK_RING: [number, number][] = [
  [90, -180],
  [90, 180],
  [-90, 180],
  [-90, -180],
];

/** Label anchor positioned cleanly along the upper border of Sector Villa Carolina */
export const VILLA_CAROLINA_LABEL_POS: [number, number] = [11.0251, -74.8135];

/** Comfortable panning limits (~500 m margin around the Sector Villa Carolina perimeter) */
export const VILLA_CAROLINA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [11.0125, -74.826],
  [11.0305, -74.8045],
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
