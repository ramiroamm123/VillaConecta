import { NextResponse } from "next/server";
import type { OsmTrashCan } from "@/lib/osmTrashCans";
import {
  VILLA_CAROLINA_BBOX,
  isPointInsideVillaCarolina,
} from "@/lib/villaCarolinaBounds";

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

// Bounding box covering the expanded Barrio Villa Carolina perimeter
const BBOX_STR = `${VILLA_CAROLINA_BBOX.south},${VILLA_CAROLINA_BBOX.west},${VILLA_CAROLINA_BBOX.north},${VILLA_CAROLINA_BBOX.east}`;

const OVERPASS_QUERY = `[out:json][timeout:10];
(
  node["amenity"="waste_basket"](${BBOX_STR});
  way["amenity"="waste_basket"](${BBOX_STR});
  node["amenity"="waste_disposal"](${BBOX_STR});
  way["amenity"="waste_disposal"](${BBOX_STR});
);
out center;`;

const SERVER_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

let serverCache: { bins: OsmTrashCan[]; fetchedAt: number } | null = null;

interface OverpassElement {
  type?: "node" | "way" | string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
}

function inferWasteType(
  amenity: "waste_basket" | "waste_disposal",
  tags: Record<string, string>
): string {
  const wasteTag = (tags.waste ?? "").toLowerCase();
  if (wasteTag.includes("recycl") || tags.recycling_type) return "Reciclable";
  if (wasteTag.includes("organic") || wasteTag.includes("compost"))
    return "Orgánico";
  if (wasteTag.includes("dog")) return "Residuos de mascotas";
  return amenity === "waste_disposal"
    ? "Contenedor / Punto de residuos"
    : "Ordinario / Papelera pública";
}

function mapOverpassElements(elements: OverpassElement[]): OsmTrashCan[] {
  const result: OsmTrashCan[] = [];
  const seen = new Set<string>();

  for (const el of elements) {
    const osmType = el.type === "way" ? "way" : el.type === "node" ? "node" : null;
    if (!osmType || typeof el.id !== "number") continue;

    const lat = osmType === "node" ? el.lat : el.center?.lat;
    const lng = osmType === "node" ? el.lon : el.center?.lon;
    if (
      typeof lat !== "number" ||
      typeof lng !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng)
    ) {
      continue;
    }

    // Filter strictly to points inside the Villa Carolina perimeter polygon
    if (!isPointInsideVillaCarolina(lat, lng)) continue;

    const key = `osm-${osmType}-${el.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const tags = el.tags ?? {};
    const amenity: "waste_basket" | "waste_disposal" =
      tags.amenity === "waste_disposal" ? "waste_disposal" : "waste_basket";

    const customName = tags.name?.trim() || tags.description?.trim();

    result.push({
      id: key,
      osmId: el.id,
      osmType,
      amenity,
      title:
        customName ||
        (amenity === "waste_disposal"
          ? "Contenedor de basura (OSM)"
          : "Bote de basura público (OSM)"),
      wasteType: inferWasteType(amenity, tags),
      lat,
      lng,
      operator: tags.operator?.trim() || null,
    });
  }

  return result;
}

export async function GET() {
  const now = Date.now();
  if (serverCache && now - serverCache.fetchedAt < SERVER_CACHE_TTL_MS) {
    return NextResponse.json({
      bins: serverCache.bins,
      cached: true,
      fallback: false,
    });
  }

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": "VillaConecta-PWA/1.0 (Villa Carolina, Barranquilla)",
        },
        body: `data=${encodeURIComponent(OVERPASS_QUERY)}`,
        signal: controller.signal,
        cache: "no-store",
      });

      if (!res.ok) continue;

      const json = (await res.json()) as { elements?: OverpassElement[] };
      const bins = mapOverpassElements(
        Array.isArray(json.elements) ? json.elements : []
      );

      serverCache = { bins, fetchedAt: Date.now() };
      return NextResponse.json({
        bins,
        cached: false,
        fallback: false,
      });
    } catch {
      // Try next Overpass mirror
    } finally {
      clearTimeout(timeout);
    }
  }

  // Graceful non-blocking fallback if Overpass is slow or unavailable
  return NextResponse.json({
    bins: serverCache?.bins ?? [],
    cached: Boolean(serverCache),
    fallback: true,
  });
}
