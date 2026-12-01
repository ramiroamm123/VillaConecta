import { NextResponse } from "next/server";
import { isPointInsideVillaCarolina } from "@/lib/villaCarolinaBounds";

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org/search";
const VILLA_CAROLINA_VIEWBOX = "-74.832,11.028,-74.806,11.011";

export interface GeocodeResult {
  id: string;
  label: string;
  shortLabel: string;
  lat: number;
  lng: number;
  insidePerimeter: boolean;
}

interface NominatimItem {
  place_id?: number;
  display_name?: string;
  lat?: string;
  lon?: string;
}

function normalizeColombianAddress(raw: string): string {
  return raw
    .replace(/\bcl\.?\s+/gi, "Calle ")
    .replace(/\bcra\.?\s+/gi, "Carrera ")
    .replace(/\bkr\.?\s+/gi, "Carrera ")
    .replace(/\bcr\.?\s+/gi, "Carrera ")
    .replace(/\bcon\b/gi, " y ")
    .replace(/#/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildShortLabel(displayName: string): string {
  const parts = displayName
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.slice(0, 3).join(", ") || displayName;
}

async function queryNominatim(q: string): Promise<NominatimItem[]> {
  const params = new URLSearchParams({
    format: "json",
    countrycodes: "co",
    bounded: "1",
    viewbox: VILLA_CAROLINA_VIEWBOX,
    limit: "5",
    q,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(`${NOMINATIM_BASE}?${params.toString()}`, {
      headers: {
        "User-Agent":
          "VillaConecta-PWA/1.0 (Participacion civica Villa Carolina, Barranquilla)",
        "Accept-Language": "es-CO,es;q=0.9",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as NominatimItem[]) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get("q") ?? "").trim();

  if (rawQuery.length < 3) {
    return NextResponse.json({ results: [] as GeocodeResult[] });
  }

  const hasCity = /barranquilla/i.test(rawQuery);
  const primaryQuery = hasCity
    ? rawQuery
    : `${rawQuery}, Villa Carolina, Barranquilla, Atlántico`;

  let items = await queryNominatim(primaryQuery);

  // Fallback with normalized Colombian street abbreviations and broader Barranquilla suffix
  // (still strictly bounded to the Villa Carolina / Riomar viewbox)
  if (items.length === 0) {
    const normalized = normalizeColombianAddress(rawQuery);
    const fallbackQuery = /barranquilla/i.test(normalized)
      ? normalized
      : `${normalized}, Barranquilla, Atlántico`;
    if (fallbackQuery !== primaryQuery) {
      items = await queryNominatim(fallbackQuery);
    }
  }

  // Last fallback: try only the street part before "#" or "-" (e.g., "Calle 91, Villa Carolina, Barranquilla")
  if (items.length === 0 && /[#-]/.test(rawQuery)) {
    const streetOnly = normalizeColombianAddress(
      rawQuery.split(/[#-]/)[0] ?? ""
    );
    if (streetOnly.length >= 4) {
      items = await queryNominatim(
        `${streetOnly}, Villa Carolina, Barranquilla, Atlántico`
      );
    }
  }

  const seen = new Set<string>();
  const results: GeocodeResult[] = [];

  for (const item of items) {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const dedupeKey = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const label = item.display_name ?? `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    results.push({
      id: String(item.place_id ?? dedupeKey),
      label,
      shortLabel: buildShortLabel(label),
      lat,
      lng,
      insidePerimeter: isPointInsideVillaCarolina(lat, lng),
    });
  }

  // Prioritize matches inside the Villa Carolina perimeter first
  results.sort((a, b) => Number(b.insidePerimeter) - Number(a.insidePerimeter));

  return NextResponse.json({ results: results.slice(0, 5) });
}
