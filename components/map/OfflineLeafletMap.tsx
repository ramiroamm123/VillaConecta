"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  CAI_REFERENCE_COORDS,
  CC_VILLA_CAROLINA_COORDS,
  PARQUE_VILLA_CAROLINA_COORDS,
  type SavedLastLocation,
  type SavedOfflineRoute,
} from "@/lib/lastLocation";
import { VILLA_CAROLINA_POLYGON } from "@/lib/villaCarolinaBounds";

interface OfflineLeafletMapProps {
  lastLocation: SavedLastLocation | null;
  route: SavedOfflineRoute | null;
}

const FALLBACK_TILE_DATA_URI =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" fill="#eef4f6"/><path d="M 64 0 V 256 M 128 0 V 256 M 192 0 V 256 M 0 64 H 256 M 0 128 H 256 M 0 192 H 256" stroke="#dde7ec" stroke-width="1"/></svg>`
  );

function createUserLocationIcon(): L.DivIcon {
  const html = `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div style="white-space:nowrap;margin-bottom:4px;padding:2px 7px;border-radius:9999px;background:#1d4ed8;color:#ffffff;font-size:10px;font-weight:800;letter-spacing:0.01em;border:1.5px solid #ffffff;box-shadow:0 2px 6px rgba(29,78,216,0.38);">
        Tu última ubicación
      </div>
      <div style="position:relative;width:22px;height:22px;">
        <span class="vc-gps-pulse" style="position:absolute;top:50%;left:50%;width:16px;height:16px;border-radius:9999px;background:rgba(37,99,235,0.45);pointer-events:none;"></span>
        <span style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:13px;height:13px;border-radius:9999px;background:#2563eb;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(37,99,235,0.55);"></span>
      </div>
    </div>
  `;
  return L.divIcon({
    html,
    className: "vc-offline-marker",
    iconSize: [120, 44],
    iconAnchor: [60, 33],
  });
}

function createDestinationCcIcon(): L.DivIcon {
  const html = `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div style="white-space:nowrap;margin-bottom:4px;padding:2px 8px;border-radius:9999px;background:#0B1C38;color:#ffffff;font-size:10px;font-weight:800;letter-spacing:0.01em;border:1.5px solid #18A878;box-shadow:0 2px 6px rgba(11,28,56,0.35);">
        C.C. Villa Carolina
      </div>
      <div style="width:24px;height:24px;border-radius:9999px;background:#0B1C38;border:2.5px solid #18A878;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;box-shadow:0 3px 8px rgba(11,28,56,0.35);">
        ★
      </div>
    </div>
  `;
  return L.divIcon({
    html,
    className: "vc-offline-marker",
    iconSize: [124, 48],
    iconAnchor: [62, 36],
  });
}

function createCaiReferenceIcon(): L.DivIcon {
  const html = `
    <div style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;padding:2px 7px;border-radius:9999px;background:rgba(255,255,255,0.95);color:#991b1b;font-size:9.5px;font-weight:800;border:1.5px solid #dc2626;box-shadow:0 2px 5px rgba(153,27,27,0.22);">
      <span style="width:7px;height:7px;border-radius:9999px;background:#dc2626;display:inline-block;"></span>
      <span>CAI / Cuadrante</span>
    </div>
  `;
  return L.divIcon({
    html,
    className: "vc-offline-marker",
    iconSize: [108, 22],
    iconAnchor: [54, 11],
  });
}

function createParqueReferenceIcon(): L.DivIcon {
  const html = `
    <div style="display:inline-flex;align-items:center;gap:3px;white-space:nowrap;padding:1.5px 6px;border-radius:9999px;background:rgba(236,253,245,0.92);color:#065f46;font-size:9px;font-weight:700;border:1px solid #18A878;">
      <span style="width:5px;height:5px;border-radius:9999px;background:#18A878;display:inline-block;"></span>
      <span>Parque V.C.</span>
    </div>
  `;
  return L.divIcon({
    html,
    className: "vc-offline-marker",
    iconSize: [78, 18],
    iconAnchor: [39, 9],
  });
}

export default function OfflineLeafletMap({
  lastLocation,
  route,
}: OfflineLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const dynamicLayerRef = useRef<L.LayerGroup | null>(null);

  // Initialize independent Leaflet map instance strictly scoped to the modal container
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const leafletEl = container as HTMLDivElement & { _leaflet_id?: number };
    if (leafletEl._leaflet_id) {
      delete leafletEl._leaflet_id;
    }

    const map = L.map(container, {
      center: [CC_VILLA_CAROLINA_COORDS.lat, CC_VILLA_CAROLINA_COORDS.lng],
      zoom: 16,
      minZoom: 14,
      maxZoom: 17,
      zoomControl: false,
      attributionControl: true,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      minZoom: 14,
      maxZoom: 17,
      errorTileUrl: FALLBACK_TILE_DATA_URI,
    }).addTo(map);

    L.control.zoom({ position: "bottomright" }).addTo(map);

    // Subtle Villa Carolina neighborhood contour for clear orientation even offline
    L.polygon(VILLA_CAROLINA_POLYGON, {
      color: "#18A878",
      weight: 2,
      opacity: 0.75,
      dashArray: "6 5",
      fillColor: "#18A878",
      fillOpacity: 0.04,
      interactive: false,
    }).addTo(map);

    // CAI / Cuadrante reference zone circle + label
    L.circle([CAI_REFERENCE_COORDS.lat, CAI_REFERENCE_COORDS.lng], {
      radius: 55,
      color: "#dc2626",
      weight: 1.5,
      dashArray: "4 4",
      fillColor: "#ef4444",
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(map);

    L.marker([CAI_REFERENCE_COORDS.lat, CAI_REFERENCE_COORDS.lng], {
      icon: createCaiReferenceIcon(),
      zIndexOffset: 250,
    })
      .bindPopup(
        "<strong>CAI / Cuadrante Villa Carolina</strong><br/>Referencia policial del sector"
      )
      .addTo(map);

    // Parque Villa Carolina orientation label
    L.marker(
      [PARQUE_VILLA_CAROLINA_COORDS.lat, PARQUE_VILLA_CAROLINA_COORDS.lng],
      {
        icon: createParqueReferenceIcon(),
        interactive: false,
        zIndexOffset: 100,
      }
    ).addTo(map);

    // C.C. Villa Carolina destination halo + pin
    L.circle([CC_VILLA_CAROLINA_COORDS.lat, CC_VILLA_CAROLINA_COORDS.lng], {
      radius: 48,
      color: "#18A878",
      weight: 1.5,
      fillColor: "#18A878",
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(map);

    L.marker([CC_VILLA_CAROLINA_COORDS.lat, CC_VILLA_CAROLINA_COORDS.lng], {
      icon: createDestinationCcIcon(),
      zIndexOffset: 500,
    })
      .bindPopup(
        "<strong>C.C. Villa Carolina</strong><br/>Punto de encuentro · Calle 93 con Cra. 71"
      )
      .addTo(map);

    dynamicLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Ensure Leaflet measures container accurately inside modal transition
    const rafId = window.requestAnimationFrame(() => {
      map.invalidateSize();
    });
    const timerId = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      map.remove();
      mapRef.current = null;
      dynamicLayerRef.current = null;
    };
  }, []);

  // Update user's last saved GPS marker, cached OSRM route polyline, and fitBounds framing
  useEffect(() => {
    const map = mapRef.current;
    const layer = dynamicLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const boundsPoints: [number, number][] = [
      [CC_VILLA_CAROLINA_COORDS.lat, CC_VILLA_CAROLINA_COORDS.lng],
    ];

    if (route && route.coordinates.length >= 2) {
      // White halo for strong contrast over map streets
      L.polyline(route.coordinates, {
        color: "#ffffff",
        weight: 7,
        opacity: 0.92,
        lineCap: "round",
        lineJoin: "round",
        interactive: false,
      }).addTo(layer);

      L.polyline(route.coordinates, {
        color: "#18A878",
        weight: 4.5,
        opacity: 0.98,
        dashArray: route.source === "osrm" ? undefined : "7 6",
        lineCap: "round",
        lineJoin: "round",
      }).addTo(layer);

      for (const pt of route.coordinates) {
        boundsPoints.push(pt);
      }
    }

    if (lastLocation) {
      const userCoords: [number, number] = [lastLocation.lat, lastLocation.lng];
      boundsPoints.push(userCoords);

      L.marker(userCoords, {
        icon: createUserLocationIcon(),
        zIndexOffset: 600,
      })
        .bindPopup(
          `<strong>Tu última ubicación</strong><br/>${lastLocation.lat.toFixed(5)}, ${lastLocation.lng.toFixed(5)}${
            lastLocation.accuracy > 0 ? `<br/>Precisión ±${lastLocation.accuracy} m` : ""
          }`
        )
        .addTo(layer);
    } else {
      // When no GPS is saved yet, frame C.C. Villa Carolina + CAI + Parque nicely
      boundsPoints.push([CAI_REFERENCE_COORDS.lat, CAI_REFERENCE_COORDS.lng]);
      boundsPoints.push([
        PARQUE_VILLA_CAROLINA_COORDS.lat,
        PARQUE_VILLA_CAROLINA_COORDS.lng,
      ]);
    }

    const bounds = L.latLngBounds(boundsPoints);
    if (bounds.isValid()) {
      map.fitBounds(bounds, {
        padding: [42, 42],
        maxZoom: 17,
        animate: false,
      });
    }
  }, [lastLocation, route]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Mapa offline interactivo con ruta hacia el Centro Comercial Villa Carolina"
      className="h-[250px] sm:h-[280px] w-full rounded-xl overflow-hidden border border-slate-200 bg-[#eef4f6]"
    />
  );
}
