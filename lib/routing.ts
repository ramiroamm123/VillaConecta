export interface LatLngPoint {
  lat: number;
  lng: number;
}

export const DARK_ZONE_RADIUS_M = 52;

export interface ComputedRoute {
  coordinates: [number, number][]; // [lat, lng] pairs for Leaflet Polyline
  distanceMeters: number;
  durationMinutes: number;
  avoidedDarkSpots: number;
  darkSpotsNearRoute: number;
  darkExposureMeters: number;
  endpointInsideDarkZone: boolean;
  source: "osrm" | "fallback";
}

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

interface ExposureMetrics {
  avoidableHits: number;
  avoidableExposureMeters: number;
  endpointExposureMeters: number;
  totalHits: number;
  totalExposureMeters: number;
  hitAvoidableSpots: LatLngPoint[];
}

/**
 * Samples every segment of the polyline (~10 m intervals) to measure accurately
 * how many meters fall inside active dark-zone circles, distinguishing between
 * circles that contain Origin/Destination vs circles that can be detoured around.
 */
function measureDarkZoneExposure(
  coords: [number, number][],
  avoidableSpots: LatLngPoint[],
  endpointSpots: LatLngPoint[],
  radiusMeters = DARK_ZONE_RADIUS_M
): ExposureMetrics {
  if (
    coords.length < 2 ||
    (avoidableSpots.length === 0 && endpointSpots.length === 0)
  ) {
    return {
      avoidableHits: 0,
      avoidableExposureMeters: 0,
      endpointExposureMeters: 0,
      totalHits: 0,
      totalExposureMeters: 0,
      hitAvoidableSpots: [],
    };
  }

  const touchedAvoidable = new Set<number>();
  const touchedEndpoint = new Set<number>();
  let avoidableExposureMeters = 0;
  let endpointExposureMeters = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const a: LatLngPoint = { lat: coords[i][0], lng: coords[i][1] };
    const b: LatLngPoint = { lat: coords[i + 1][0], lng: coords[i + 1][1] };
    const segLen = haversineMeters(a, b);
    if (segLen <= 0.1) continue;

    const steps = Math.max(1, Math.ceil(segLen / 10));
    const stepLen = segLen / steps;

    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const sample: LatLngPoint = {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
      };

      let inAvoidable = false;
      for (let idx = 0; idx < avoidableSpots.length; idx++) {
        if (haversineMeters(sample, avoidableSpots[idx]) <= radiusMeters) {
          touchedAvoidable.add(idx);
          inAvoidable = true;
        }
      }

      let inEndpoint = false;
      for (let idx = 0; idx < endpointSpots.length; idx++) {
        if (haversineMeters(sample, endpointSpots[idx]) <= radiusMeters) {
          touchedEndpoint.add(idx);
          inEndpoint = true;
        }
      }

      if (inAvoidable) {
        avoidableExposureMeters += stepLen;
      } else if (inEndpoint) {
        endpointExposureMeters += stepLen;
      }
    }
  }

  const hitAvoidableSpots = Array.from(touchedAvoidable).map(
    (idx) => avoidableSpots[idx]
  );

  return {
    avoidableHits: touchedAvoidable.size,
    avoidableExposureMeters: Math.round(avoidableExposureMeters),
    endpointExposureMeters: Math.round(endpointExposureMeters),
    totalHits: touchedAvoidable.size + touchedEndpoint.size,
    totalExposureMeters: Math.round(
      avoidableExposureMeters + endpointExposureMeters
    ),
    hitAvoidableSpots,
  };
}

interface OsrmCandidate {
  coordinates: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
}

async function fetchOsrmRoutes(
  waypoints: LatLngPoint[],
  alternatives: boolean
): Promise<OsrmCandidate[]> {
  const coordStr = waypoints.map((w) => `${w.lng},${w.lat}`).join(";");
  const url = `https://router.project-osrm.org/route/v1/foot/${coordStr}?overview=full&geometries=geojson&alternatives=${alternatives ? "true" : "false"}`;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      routes?: {
        distance: number;
        duration: number;
        geometry?: { coordinates?: [number, number][] };
      }[];
    };

    if (!Array.isArray(data.routes)) return [];

    return data.routes
      .filter((r) => Array.isArray(r.geometry?.coordinates))
      .map((r) => ({
        coordinates: (r.geometry!.coordinates as [number, number][]).map(
          ([lng, lat]) => [lat, lng] as [number, number]
        ),
        distanceMeters: r.distance,
        durationSeconds: r.duration,
      }));
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeout);
  }
}

function offsetMeters(
  base: LatLngPoint,
  northMeters: number,
  eastMeters: number
): LatLngPoint {
  const cosLat = Math.cos((base.lat * Math.PI) / 180) || 1;
  return {
    lat: base.lat + northMeters / 111320,
    lng: base.lng + eastMeters / (111320 * cosLat),
  };
}

function buildSmartDetourWaypoints(
  origin: LatLngPoint,
  destination: LatLngPoint,
  blockingSpots: LatLngPoint[]
): LatLngPoint[] {
  const cosLat = Math.cos((origin.lat * Math.PI) / 180) || 1;
  const dNorth = (destination.lat - origin.lat) * 111320;
  const dEast = (destination.lng - origin.lng) * 111320 * cosLat;
  const len = Math.hypot(dNorth, dEast) || 1;

  // Unit perpendicular vector (left & right of the origin->destination line)
  const perpNorth = -dEast / len;
  const perpEast = dNorth / len;

  // Anchor detours around the centroid of the dark spots blocking the route
  const anchor: LatLngPoint =
    blockingSpots.length > 0
      ? {
          lat:
            blockingSpots.reduce((s, p) => s + p.lat, 0) / blockingSpots.length,
          lng:
            blockingSpots.reduce((s, p) => s + p.lng, 0) / blockingSpots.length,
        }
      : {
          lat: (origin.lat + destination.lat) / 2,
          lng: (origin.lng + destination.lng) / 2,
        };

  // Generate offsets outside the 52 m dark circle radius (105 m and 170 m on both sides)
  const distances = [105, 170];
  const candidates: LatLngPoint[] = [];

  for (const dist of distances) {
    const left = offsetMeters(anchor, perpNorth * dist, perpEast * dist);
    const right = offsetMeters(anchor, -perpNorth * dist, -perpEast * dist);
    candidates.push(left, right);
  }

  // Filter out any waypoint that accidentally lands inside another blocking spot
  const clean = candidates.filter((wp) =>
    blockingSpots.every((s) => haversineMeters(wp, s) > DARK_ZONE_RADIUS_M + 15)
  );

  return clean.length > 0 ? clean : candidates.slice(0, 2);
}

interface ScoredCandidate extends OsrmCandidate {
  exposure: ExposureMetrics;
}

function pickSafestRoute(
  scored: ScoredCandidate[],
  baselineDistance: number
): ScoredCandidate {
  // Prevent disproportionate detours (allow up to 1.85x or +320m for short urban blocks)
  const maxReasonableDistance = Math.max(
    baselineDistance * 1.85,
    baselineDistance + 320
  );

  const reasonable = scored.filter(
    (c) => c.distanceMeters <= maxReasonableDistance
  );
  const pool = reasonable.length > 0 ? reasonable : scored;

  // 1. If any reasonable route completely avoids all avoidable dark zones, pick the shortest
  //    (with minimal exit/entry exposure if A or B is inside a red circle)
  const zeroAvoidable = pool.filter(
    (c) => c.exposure.avoidableExposureMeters === 0
  );

  if (zeroAvoidable.length > 0) {
    zeroAvoidable.sort((a, b) => {
      if (a.exposure.endpointExposureMeters !== b.exposure.endpointExposureMeters) {
        return (
          a.exposure.endpointExposureMeters - b.exposure.endpointExposureMeters
        );
      }
      return a.distanceMeters - b.distanceMeters;
    });
    return zeroAvoidable[0];
  }

  // 2. Fallback by lowest exposure inside dark zones, breaking ties by hits then distance
  const byLowestExposure = [...pool].sort((a, b) => {
    if (a.exposure.totalExposureMeters !== b.exposure.totalExposureMeters) {
      return a.exposure.totalExposureMeters - b.exposure.totalExposureMeters;
    }
    if (a.exposure.totalHits !== b.exposure.totalHits) {
      return a.exposure.totalHits - b.exposure.totalHits;
    }
    return a.distanceMeters - b.distanceMeters;
  });

  return byLowestExposure[0];
}

export async function calculateWalkingRoute(params: {
  origin: LatLngPoint;
  destination: LatLngPoint;
  avoidDarkSpots?: LatLngPoint[];
}): Promise<ComputedRoute> {
  const { origin, destination, avoidDarkSpots = [] } = params;

  // Separate dark spots that contain Origin (A) or Destination (B) from avoidable ones
  const endpointSpots: LatLngPoint[] = [];
  const avoidableSpots: LatLngPoint[] = [];

  for (const spot of avoidDarkSpots) {
    const nearOrigin = haversineMeters(origin, spot) <= DARK_ZONE_RADIUS_M;
    const nearDest = haversineMeters(destination, spot) <= DARK_ZONE_RADIUS_M;
    if (nearOrigin || nearDest) {
      endpointSpots.push(spot);
    } else {
      avoidableSpots.push(spot);
    }
  }

  const endpointInsideDarkZone = endpointSpots.length > 0;
  const directCandidates = await fetchOsrmRoutes([origin, destination], true);

  if (directCandidates.length > 0) {
    if (avoidDarkSpots.length === 0) {
      const fastest = directCandidates.reduce((best, curr) =>
        curr.distanceMeters < best.distanceMeters ? curr : best
      );
      return {
        coordinates: fastest.coordinates,
        distanceMeters: Math.round(fastest.distanceMeters),
        durationMinutes: Math.max(1, Math.round(fastest.durationSeconds / 60)),
        avoidedDarkSpots: 0,
        darkSpotsNearRoute: 0,
        darkExposureMeters: 0,
        endpointInsideDarkZone: false,
        source: "osrm",
      };
    }

    const scored: ScoredCandidate[] = directCandidates.map((c) => ({
      ...c,
      exposure: measureDarkZoneExposure(
        c.coordinates,
        avoidableSpots,
        endpointSpots
      ),
    }));

    const primary = scored[0];
    const baselineDistance = primary.distanceMeters;

    const bestDirect = pickSafestRoute(scored, baselineDistance);

    // If direct + OSRM alternatives still cross any avoidable red circle, query parallel detours
    if (bestDirect.exposure.avoidableHits > 0) {
      const blocking =
        bestDirect.exposure.hitAvoidableSpots.length > 0
          ? bestDirect.exposure.hitAvoidableSpots
          : avoidableSpots;

      const detours = buildSmartDetourWaypoints(origin, destination, blocking);

      const detourGroups = await Promise.all(
        detours.map((wp) => fetchOsrmRoutes([origin, wp, destination], false))
      );

      for (const group of detourGroups) {
        for (const alt of group) {
          scored.push({
            ...alt,
            exposure: measureDarkZoneExposure(
              alt.coordinates,
              avoidableSpots,
              endpointSpots
            ),
          });
        }
      }
    }

    const winner = pickSafestRoute(scored, baselineDistance);
    const avoidedDarkSpots = Math.max(
      0,
      primary.exposure.avoidableHits - winner.exposure.avoidableHits
    );

    return {
      coordinates: winner.coordinates,
      distanceMeters: Math.round(winner.distanceMeters),
      durationMinutes: Math.max(1, Math.round(winner.durationSeconds / 60)),
      avoidedDarkSpots,
      darkSpotsNearRoute: winner.exposure.totalHits,
      darkExposureMeters: winner.exposure.totalExposureMeters,
      endpointInsideDarkZone,
      source: "osrm",
    };
  }

  // Fallback polyline if OSRM is unreachable / offline
  const directCoords: [number, number][] = [
    [origin.lat, origin.lng],
    [destination.lat, destination.lng],
  ];
  const directExposure = measureDarkZoneExposure(
    directCoords,
    avoidableSpots,
    endpointSpots
  );

  let bestCoords = directCoords;
  let bestExposure = directExposure;
  let bestDistance = haversineMeters(origin, destination);

  if (directExposure.avoidableHits > 0) {
    const detours = buildSmartDetourWaypoints(
      origin,
      destination,
      directExposure.hitAvoidableSpots
    );
    for (const wp of detours) {
      const candidateCoords: [number, number][] = [
        [origin.lat, origin.lng],
        [wp.lat, wp.lng],
        [destination.lat, destination.lng],
      ];
      const exp = measureDarkZoneExposure(
        candidateCoords,
        avoidableSpots,
        endpointSpots
      );
      const dist =
        haversineMeters(origin, wp) + haversineMeters(wp, destination);
      if (
        exp.totalExposureMeters < bestExposure.totalExposureMeters &&
        dist <= Math.max(bestDistance * 1.85, bestDistance + 320)
      ) {
        bestCoords = candidateCoords;
        bestExposure = exp;
        bestDistance = dist;
      }
    }
  }

  return {
    coordinates: bestCoords,
    distanceMeters: Math.round(bestDistance),
    durationMinutes: Math.max(1, Math.round(bestDistance / 75)),
    avoidedDarkSpots: Math.max(
      0,
      directExposure.avoidableHits - bestExposure.avoidableHits
    ),
    darkSpotsNearRoute: bestExposure.totalHits,
    darkExposureMeters: bestExposure.totalExposureMeters,
    endpointInsideDarkZone,
    source: "fallback",
  };
}
