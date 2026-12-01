import { haversineMeters } from "@/lib/routing";

export const LAST_LOCATION_STORAGE_KEY = "villaconecta_last_gps";
export const OFFLINE_ROUTE_STORAGE_KEY = "villaconecta_offline_route_cc";

export const CC_VILLA_CAROLINA_COORDS = {
  lat: 11.02117,
  lng: -74.81677,
};

export const PARQUE_VILLA_CAROLINA_COORDS = {
  lat: 11.02309,
  lng: -74.8156,
};

export const CAI_REFERENCE_COORDS = {
  lat: 11.0195,
  lng: -74.8165,
};

export interface SavedLastLocation {
  lat: number;
  lng: number;
  accuracy: number;
  savedAt: string; // ISO timestamp
}

export interface SavedOfflineRoute {
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  coordinates: [number, number][]; // [lat, lng]
  distanceMeters: number;
  durationMinutes: number;
  steps: string[];
  source: "osrm" | "fallback";
  savedAt: string; // ISO timestamp
}

export function loadLastLocation(): SavedLastLocation | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedLastLocation>;
    if (
      typeof parsed.lat === "number" &&
      typeof parsed.lng === "number" &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      typeof parsed.savedAt === "string"
    ) {
      return {
        lat: parsed.lat,
        lng: parsed.lng,
        accuracy:
          typeof parsed.accuracy === "number" && Number.isFinite(parsed.accuracy)
            ? Math.round(parsed.accuracy)
            : 0,
        savedAt: parsed.savedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function loadSavedOfflineRoute(): SavedOfflineRoute | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_ROUTE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedOfflineRoute>;
    if (
      typeof parsed.originLat === "number" &&
      typeof parsed.originLng === "number" &&
      Array.isArray(parsed.coordinates) &&
      parsed.coordinates.length >= 2 &&
      typeof parsed.distanceMeters === "number" &&
      typeof parsed.savedAt === "string"
    ) {
      return {
        originLat: parsed.originLat,
        originLng: parsed.originLng,
        destinationLat:
          typeof parsed.destinationLat === "number"
            ? parsed.destinationLat
            : CC_VILLA_CAROLINA_COORDS.lat,
        destinationLng:
          typeof parsed.destinationLng === "number"
            ? parsed.destinationLng
            : CC_VILLA_CAROLINA_COORDS.lng,
        coordinates: parsed.coordinates,
        distanceMeters: Math.round(parsed.distanceMeters),
        durationMinutes: Math.max(1, Math.round(parsed.durationMinutes ?? 1)),
        steps: Array.isArray(parsed.steps)
          ? parsed.steps.map(String)
          : [],
        source: parsed.source === "osrm" ? "osrm" : "fallback",
        savedAt: parsed.savedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function persistOfflineRoute(route: SavedOfflineRoute): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      OFFLINE_ROUTE_STORAGE_KEY,
      JSON.stringify(route)
    );
    window.dispatchEvent(
      new CustomEvent<SavedOfflineRoute>("villaconecta:offline-route", {
        detail: route,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function buildFallbackRouteToCC(origin: {
  lat: number;
  lng: number;
}): SavedOfflineRoute {
  const dist = Math.round(haversineMeters(origin, CC_VILLA_CAROLINA_COORDS));
  const durationMinutes = Math.max(1, Math.round(dist / 75));
  const cardinal = describeCardinalDirection(origin, CC_VILLA_CAROLINA_COORDS);

  return {
    originLat: origin.lat,
    originLng: origin.lng,
    destinationLat: CC_VILLA_CAROLINA_COORDS.lat,
    destinationLng: CC_VILLA_CAROLINA_COORDS.lng,
    coordinates: [
      [origin.lat, origin.lng],
      [CC_VILLA_CAROLINA_COORDS.lat, CC_VILLA_CAROLINA_COORDS.lng],
    ],
    distanceMeters: dist,
    durationMinutes,
    steps: [
      `Dirígete en dirección ${cardinal} hacia el C.C. Villa Carolina (Calle 93 con Cra. 71, aprox. ${formatDistanceEs(dist)}).`,
      "Al acercarte a Villa Carolina, toma Calle 93 o Carrera 71 hacia la plazoleta principal.",
    ],
    source: "fallback",
    savedAt: new Date().toISOString(),
  };
}

function describeCardinalDirection(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): string {
  const dLat = to.lat - from.lat;
  const dLng = to.lng - from.lng;
  const ns = Math.abs(dLat) < 0.0004 ? "" : dLat > 0 ? "norte" : "sur";
  const ew = Math.abs(dLng) < 0.0004 ? "" : dLng > 0 ? "este" : "oeste";
  if (ns && ew) return `${ns}${ew}`;
  return ns || ew || "al punto de encuentro";
}

export function formatDistanceEs(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

interface OsrmStep {
  name?: string;
  distance?: number;
  maneuver?: {
    type?: string;
    modifier?: string;
  };
}

function formatOsrmStepEs(step: OsrmStep): string | null {
  const type = step.maneuver?.type ?? "";
  const mod = step.maneuver?.modifier ?? "";
  const street = (step.name ?? "").trim();
  const dist = Math.round(step.distance ?? 0);
  const distLabel = dist >= 15 ? ` (${formatDistanceEs(dist)})` : "";
  const onStreet = street ? ` por ${street}` : "";
  const toStreet = street ? ` hacia ${street}` : "";

  if (type === "arrive") {
    return "Llegas al punto de encuentro: C.C. Villa Carolina.";
  }

  if (type === "depart") {
    return `Sal${onStreet || " desde tu ubicación"}${distLabel}.`;
  }

  if (type === "roundabout" || type === "rotary") {
    return `Toma la glorieta${toStreet}${distLabel}.`;
  }

  const modMap: Record<string, string> = {
    left: "Gira a la izquierda",
    "slight left": "Mantente ligeramente a la izquierda",
    "sharp left": "Gira cerrado a la izquierda",
    right: "Gira a la derecha",
    "slight right": "Mantente ligeramente a la derecha",
    "sharp right": "Gira cerrado a la derecha",
    uturn: "Da la vuelta",
    straight: "Continúa recto",
  };

  if (type === "turn" || type === "end of road" || type === "fork" || type === "new name") {
    const action = modMap[mod] ?? "Continúa";
    if (!street && dist < 20) return null;
    return `${action}${toStreet || onStreet}${distLabel}.`;
  }

  if (type === "continue" || type === "merge") {
    if (!street && dist < 25) return null;
    return `Continúa${onStreet}${distLabel}.`;
  }

  if (street && dist >= 25) {
    return `Sigue${onStreet}${distLabel}.`;
  }
  return null;
}

/**
 * Fetches a real walking route from OSRM (no API key) from `origin` to C.C. Villa Carolina,
 * caches it in localStorage, and falls back cleanly when offline or if OSRM fails.
 */
export async function fetchAndCacheOfflineRouteToCC(
  origin: { lat: number; lng: number },
  options?: { force?: boolean }
): Promise<SavedOfflineRoute> {
  const existing = loadSavedOfflineRoute();

  // Reuse recent real OSRM cache if origin barely moved (< 60m) and not forced
  if (
    !options?.force &&
    existing &&
    existing.source === "osrm" &&
    haversineMeters(origin, {
      lat: existing.originLat,
      lng: existing.originLng,
    }) < 60
  ) {
    return existing;
  }

  // If offline right now, prefer cached real route if available, else reference line
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    if (existing && existing.source === "osrm") {
      return existing;
    }
    return buildFallbackRouteToCC(origin);
  }

  const url = `https://router.project-osrm.org/route/v1/foot/${origin.lng},${origin.lat};${CC_VILLA_CAROLINA_COORDS.lng},${CC_VILLA_CAROLINA_COORDS.lat}?overview=full&geometries=geojson&steps=true`;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);

    const data = (await res.json()) as {
      routes?: {
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
        legs?: { steps?: OsrmStep[] }[];
      }[];
    };

    const best = data.routes?.[0];
    const rawCoords = best?.geometry?.coordinates;
    if (!best || !Array.isArray(rawCoords) || rawCoords.length < 2) {
      throw new Error("Sin geometría OSRM");
    }

    // Simplify polyline slightly if huge (keep at most ~160 points to stay lightweight in localStorage)
    const stepStride = Math.max(1, Math.floor(rawCoords.length / 140));
    const coords: [number, number][] = [];
    for (let i = 0; i < rawCoords.length; i += stepStride) {
      coords.push([rawCoords[i][1], rawCoords[i][0]]);
    }
    const lastCoord = rawCoords[rawCoords.length - 1];
    const lastLatLng: [number, number] = [lastCoord[1], lastCoord[0]];
    if (
      coords[coords.length - 1][0] !== lastLatLng[0] ||
      coords[coords.length - 1][1] !== lastLatLng[1]
    ) {
      coords.push(lastLatLng);
    }

    const rawSteps = best.legs?.[0]?.steps ?? [];
    const steps: string[] = [];
    for (const s of rawSteps) {
      const formatted = formatOsrmStepEs(s);
      if (formatted && steps[steps.length - 1] !== formatted) {
        steps.push(formatted);
      }
    }

    const savedRoute: SavedOfflineRoute = {
      originLat: origin.lat,
      originLng: origin.lng,
      destinationLat: CC_VILLA_CAROLINA_COORDS.lat,
      destinationLng: CC_VILLA_CAROLINA_COORDS.lng,
      coordinates: coords,
      distanceMeters: Math.round(
        best.distance ?? haversineMeters(origin, CC_VILLA_CAROLINA_COORDS)
      ),
      durationMinutes: Math.max(
        1,
        Math.round(
          (best.duration ??
            haversineMeters(origin, CC_VILLA_CAROLINA_COORDS) / 1.25) / 60
        )
      ),
      steps:
        steps.length > 0
          ? steps
          : buildFallbackRouteToCC(origin).steps,
      source: "osrm",
      savedAt: new Date().toISOString(),
    };

    persistOfflineRoute(savedRoute);
    return savedRoute;
  } catch {
    // Preserve any previously cached real OSRM route if close enough, otherwise return fallback
    if (
      existing &&
      existing.source === "osrm" &&
      haversineMeters(origin, {
        lat: existing.originLat,
        lng: existing.originLng,
      }) < 350
    ) {
      return existing;
    }
    return buildFallbackRouteToCC(origin);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function saveLastLocation(coords: {
  lat: number;
  lng: number;
  accuracy?: number;
}): SavedLastLocation {
  const record: SavedLastLocation = {
    lat: coords.lat,
    lng: coords.lng,
    accuracy: Math.round(coords.accuracy ?? 0),
    savedAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        LAST_LOCATION_STORAGE_KEY,
        JSON.stringify(record)
      );
      window.dispatchEvent(
        new CustomEvent<SavedLastLocation>("villaconecta:last-location", {
          detail: record,
        })
      );
    } catch {
      // Ignore storage quota / private mode issues
    }

    // Automatically pre-cache the real OSRM walking route to C.C. Villa Carolina while online
    if (navigator.onLine) {
      void fetchAndCacheOfflineRouteToCC(record);
    }
  }

  return record;
}

export function formatRelativeTimeEs(iso: string, nowMs: number): string {
  const savedMs = new Date(iso).getTime();
  if (Number.isNaN(savedMs)) return "fecha desconocida";
  const diffSec = Math.max(0, Math.floor((nowMs - savedMs) / 1000));

  if (diffSec < 45) return "hace unos segundos";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `hace ${diffHours} h${diffMin % 60 > 0 ? ` ${diffMin % 60} min` : ""}`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `hace ${diffDays} día${diffDays === 1 ? "" : "s"}`;
}

export function distanceToCCVillaCarolinaMeters(loc: {
  lat: number;
  lng: number;
}): number {
  return Math.round(haversineMeters(loc, CC_VILLA_CAROLINA_COORDS));
}

export interface DynamicSvgProjection {
  project: (lat: number, lng: number) => { x: number; y: number };
  scaleBarPixels: number;
  scaleBarLabel: string;
  isExpandedView: boolean;
}

/**
 * Builds an aspect-ratio-preserving projection for the offline SVG schematic (360x230)
 * that automatically expands its framing whenever the user's saved GPS or OSRM route
 * lies outside the immediate Villa Carolina block so BOTH points & the full route stay visible.
 */
export function createDynamicOfflineProjection(points: {
  lat: number;
  lng: number;
}[]): DynamicSvgProjection {
  const WIDTH = 360;
  const HEIGHT = 230;
  const PAD_X = 32;
  const PAD_Y = 30;

  // Base bounding box covering immediate Villa Carolina sector
  let minLat = 11.0175;
  let maxLat = 11.0252;
  let minLng = -74.8185;
  let maxLng = -74.8098;

  let expanded = false;

  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    if (p.lat < minLat || p.lat > maxLat || p.lng < minLng || p.lng > maxLng) {
      expanded = true;
    }
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  // Add comfortable padding around bounds
  const latPad = Math.max((maxLat - minLat) * 0.16, 0.0008);
  const lngPad = Math.max((maxLng - minLng) * 0.16, 0.0008);
  minLat -= latPad;
  maxLat += latPad;
  minLng -= lngPad;
  maxLng += lngPad;

  const cosLat = Math.cos((11.015 * Math.PI) / 180);
  const innerW = WIDTH - PAD_X * 2;
  const innerH = HEIGHT - PAD_Y * 2;

  const spanX = Math.max((maxLng - minLng) * cosLat, 0.001);
  const spanY = Math.max(maxLat - minLat, 0.001);

  const scale = Math.min(innerW / spanX, innerH / spanY);
  const usedW = spanX * scale;
  const usedH = spanY * scale;
  const offsetX = (WIDTH - usedW) / 2;
  const offsetY = (HEIGHT - usedH) / 2;

  const project = (lat: number, lng: number) => ({
    x: Number((offsetX + (lng - minLng) * cosLat * scale).toFixed(1)),
    y: Number((offsetY + (maxLat - lat) * scale).toFixed(1)),
  });

  // Compute human-friendly scale bar (~55-90 px wide)
  const metersPerDegLat = 111320;
  const metersPerPixel = metersPerDegLat / scale;
  const targetMeters = metersPerPixel * 70;
  const niceSteps = [50, 100, 200, 300, 500, 1000, 2000, 5000];
  let chosenMeters = niceSteps[niceSteps.length - 1];
  for (const step of niceSteps) {
    if (step >= targetMeters * 0.7) {
      chosenMeters = step;
      break;
    }
  }
  const scaleBarPixels = Math.max(
    28,
    Math.min(110, Math.round(chosenMeters / metersPerPixel))
  );
  const scaleBarLabel =
    chosenMeters >= 1000 ? `${chosenMeters / 1000} km` : `${chosenMeters} m`;

  return {
    project,
    scaleBarPixels,
    scaleBarLabel,
    isExpandedView: expanded,
  };
}
