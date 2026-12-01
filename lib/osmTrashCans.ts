export interface OsmTrashCan {
  id: string;
  osmId: number;
  osmType: "node" | "way";
  amenity: "waste_basket" | "waste_disposal";
  title: string;
  wasteType: string;
  lat: number;
  lng: number;
  operator?: string | null;
}

const OSM_CACHE_KEY = "villaconecta_osm_trash_cans_v3";
const CLIENT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface StoredOsmCache {
  bins: OsmTrashCan[];
  savedAt: number;
}

export function loadCachedOsmTrashCans(): OsmTrashCan[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OSM_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredOsmCache>;
    if (!Array.isArray(parsed.bins)) return [];
    return parsed.bins.filter(
      (b): b is OsmTrashCan =>
        typeof b?.id === "string" &&
        typeof b?.lat === "number" &&
        typeof b?.lng === "number" &&
        Number.isFinite(b.lat) &&
        Number.isFinite(b.lng)
    );
  } catch {
    return [];
  }
}

function readCacheEntry(): StoredOsmCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(OSM_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOsmCache>;
    if (
      Array.isArray(parsed.bins) &&
      typeof parsed.savedAt === "number" &&
      Number.isFinite(parsed.savedAt)
    ) {
      return { bins: parsed.bins, savedAt: parsed.savedAt };
    }
    return null;
  } catch {
    return null;
  }
}

function saveOsmCache(bins: OsmTrashCan[]): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredOsmCache = {
      bins,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(OSM_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota/private mode errors
  }
}

/**
 * Fetches OSM trash cans from /api/osm-trash-cans with localStorage caching.
 * Never throws or blocks UI when offline or if Overpass API fails.
 */
export async function fetchOsmTrashCansWithCache(options?: {
  force?: boolean;
}): Promise<OsmTrashCan[]> {
  const cachedEntry = readCacheEntry();

  // If offline, return local cache immediately
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return cachedEntry?.bins ?? [];
  }

  // If cache is still fresh and not forced, reuse without hitting Overpass
  if (
    !options?.force &&
    cachedEntry &&
    Date.now() - cachedEntry.savedAt < CLIENT_CACHE_TTL_MS
  ) {
    return cachedEntry.bins;
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 11000);

  try {
    const res = await fetch("/api/osm-trash-cans", {
      signal: controller.signal,
    });
    if (!res.ok) {
      return cachedEntry?.bins ?? [];
    }

    const data = (await res.json()) as {
      bins?: OsmTrashCan[];
      fallback?: boolean;
    };

    if (Array.isArray(data.bins) && !data.fallback) {
      saveOsmCache(data.bins);
      return data.bins;
    }

    // If Overpass failed on server (fallback: true), keep existing client cache if any
    if (cachedEntry && cachedEntry.bins.length > 0) {
      return cachedEntry.bins;
    }
    return Array.isArray(data.bins) ? data.bins : [];
  } catch {
    return cachedEntry?.bins ?? [];
  } finally {
    window.clearTimeout(timeout);
  }
}
