/**
 * Street-traced perimeter for Barrio Villa Carolina (Barranquilla, Colombia)
 * Following real OpenStreetMap intersections:
 * - West/SW: Carrera 65 (from Calle 94 [11.01872, -74.81790] to Calle 87 [11.01774, -74.81340])
 * - South/SE: Calle 87 (from Carrera 65 up to Carrera 75 [11.02163, -74.81162] / 75A / 75B)
 * - NW: Calle 94 (passing C.C. Villa Carolina [11.02117, -74.81677] up to northern bend [11.02458, -74.81574])
 * - North/NE: Calle 92 & Carrera 75A extended slightly NE to Calle 91 / 91B / Carrera 75B
 *   so Cl. 91 #75b-27 ([11.02377, -74.81084]) sits comfortably inside the interior.
 */
export const VILLA_CAROLINA_POLYGON: [number, number][] = [
  [11.01855, -74.81825], // Suroeste: Carrera 65 con Calle 94
  [11.02135, -74.81735], // Noroeste-Oeste: Calle 94 (altura C.C. Villa Carolina)
  [11.02485, -74.81605], // Noroeste: Extremo norte / rotonda de Calle 94
  [11.02505, -74.81285], // Norte: Calle 92 con Carrera 75A
  [11.02475, -74.80985], // Noreste: Sector Cl. 91 / Cl. 91B / Cra. 75B (cubre Cl. 91 #75b-27)
  [11.02255, -74.80995], // Este: Borde este por Cra. 75B hacia Calle 87
  [11.02145, -74.81155], // Sureste-Este: Calle 87 con Carrera 75
  [11.01745, -74.8133], // Sureste: Calle 87 con Carrera 65
];

/** Synchronized bounding box derived directly from VILLA_CAROLINA_POLYGON for Overpass queries */
export const VILLA_CAROLINA_BBOX = {
  south: 11.017,
  west: -74.819,
  north: 11.0255,
  east: -74.8092,
} as const;

/** Outer ring used with VILLA_CAROLINA_POLYGON as a hole for a subtle exterior mask */
export const WORLD_MASK_RING: [number, number][] = [
  [90, -180],
  [90, 180],
  [-90, 180],
  [-90, -180],
];

/** Label anchor along the northern perimeter of Villa Carolina */
export const VILLA_CAROLINA_LABEL_POS: [number, number] = [11.0251, -74.8138];

/** Comfortable panning limits (~450 m margin around the real Villa Carolina perimeter) */
export const VILLA_CAROLINA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [11.0125, -74.824],
  [11.0295, -74.8045],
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
