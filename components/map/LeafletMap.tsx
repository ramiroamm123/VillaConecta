"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  VILLA_CAROLINA_CENTER,
  resolveReportPinVisual,
  type MapMode,
  type MapReport,
} from "@/lib/mapReports";
import {
  VILLA_CAROLINA_LABEL_POS,
  VILLA_CAROLINA_MAX_BOUNDS,
  VILLA_CAROLINA_POLYGON,
  WORLD_MASK_RING,
  isPointInsideVillaCarolina,
} from "@/lib/villaCarolinaBounds";
import type { OsmTrashCan } from "@/lib/osmTrashCans";
import {
  DARK_ZONE_RADIUS_M,
  type ComputedRoute,
  type LatLngPoint,
} from "@/lib/routing";

export interface LeafletMapProps {
  mode: MapMode;
  reports: MapReport[];
  osmTrashCans?: OsmTrashCan[];
  selectedReportId: string | null;
  selectedOsmBinId?: string | null;
  onSelectReport: (id: string) => void;
  onSelectOsmBin?: (id: string) => void;
  userLocation: LatLngPoint | null;
  recenterNonce: number;
  centerNeighborhoodNonce: number;
  focusPoint?: LatLngPoint | null;
  focusPointNonce?: number;
  pickingLabel: string | null;
  pickedPoint: LatLngPoint | null;
  onMapClick?: (point: LatLngPoint) => void;
  routeOrigin: LatLngPoint | null;
  routeDestination: LatLngPoint | null;
  activeRoute: ComputedRoute | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createReportIcon(report: MapReport, selected: boolean): L.DivIcon {
  const visual = resolveReportPinVisual(report);

  let svgIcon: string;
  if (visual.variant === "light_outage") {
    svgIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="${visual.iconColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V7a3 3 0 0 1 3-3h5.5"/><path d="M3.5 21h5"/><path d="M13 4h5.5a1.5 1.5 0 0 1 1.5 1.5V7h-7V4Z"/><path d="M16.5 10v2.5"/><path d="M13.2 9.5l-1.2 2"/><path d="M19.8 9.5l1.2 2"/></svg>`;
  } else if (visual.variant === "debris_alert") {
    svgIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="${visual.iconColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="15" width="8" height="4.5" rx="0.8" fill="${visual.iconFill}"/><rect x="13" y="15.5" width="8.5" height="4" rx="0.8" fill="${visual.iconFill}"/><path d="M6 15l1.5-4.5 6.5 1.2L12.5 15" fill="${visual.iconFill}"/><path d="M14 11.5l3.5-3 3.5 3.5-2.5 3.5" fill="${visual.iconFill}"/><path d="M10.5 7.5l2.5-2.5 2 1.8"/></svg>`;
  } else if (visual.variant === "bin_recyclable") {
    svgIcon = `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="${visual.iconColor}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6h17"/><path d="M8.5 6V4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v2"/><path d="M5.8 6l1 14a1.5 1.5 0 0 0 1.5 1.5h7.4A1.5 1.5 0 0 0 17.2 20l1-14Z" fill="${visual.iconFill}"/><path d="M12 10.2l-1.9 3.1h3.8L12 10.2Z" stroke-width="1.55"/><path d="M10.1 13.3l-.9 1.6h2.1" stroke-width="1.55"/><path d="M13.9 13.3l.9 1.6h-2.1" stroke-width="1.55"/></svg>`;
  } else {
    svgIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="${visual.iconColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M6 6l1 14a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 20l1-14Z" fill="${visual.iconFill}"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
  }

  const borderColor =
    report.status === "approved"
      ? visual.approvedBorderColor
      : report.status === "resolved"
        ? "#64748b"
        : "#d97706";

  const bgColor =
    report.status === "pending_review"
      ? "#fffbeb"
      : report.status === "resolved"
        ? "#f1f5f9"
        : "#ffffff";

  const borderStyle =
    report.status === "pending_review" ? "dashed" : "solid";

  const ring = selected
    ? "box-shadow: 0 0 0 4px rgba(24,168,120,0.4), 0 4px 10px rgba(11,28,56,0.28); transform: scale(1.1);"
    : "box-shadow: 0 3px 8px rgba(11,28,56,0.22);";

  // Spec: Approved pins show a small green icon in the top-right corner
  const badgeHtml =
    report.status === "approved"
      ? `<span title="Aprobado" style="position:absolute;top:-5px;right:-5px;width:15px;height:15px;border-radius:9999px;background:#18A878;color:#ffffff;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;line-height:1;">✓</span>`
      : report.status === "pending_review"
        ? `<span title="En revisión" style="position:absolute;top:-5px;right:-5px;width:15px;height:15px;border-radius:9999px;background:#f59e0b;color:#ffffff;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;line-height:1;">?</span>`
        : `<span title="Resuelto" style="position:absolute;top:-5px;right:-5px;width:15px;height:15px;border-radius:9999px;background:#475569;color:#ffffff;font-size:9px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;line-height:1;">✔</span>`;

  const html = `
    <div style="position:relative;width:36px;height:36px;border-radius:12px;background:${bgColor};border:2px ${borderStyle} ${borderColor};display:flex;align-items:center;justify-content:center;${ring}transition:transform 0.15s ease;">
      ${svgIcon}
      ${badgeHtml}
    </div>
  `;

  return L.divIcon({
    html,
    className: "vc-pin-icon",
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function createEndpointIcon(label: string, bg: string): L.DivIcon {
  return L.divIcon({
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:#ffffff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2.5px solid #ffffff;box-shadow:0 3px 8px rgba(11,28,56,0.3);">${escapeHtml(label)}</div>`,
    className: "vc-endpoint-icon",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function createOsmTrashCanIcon(selected: boolean): L.DivIcon {
  const ring = selected
    ? "box-shadow: 0 0 0 4px rgba(245,158,11,0.45), 0 4px 12px rgba(11,28,56,0.35); transform: scale(1.14);"
    : "box-shadow: 0 3px 10px rgba(11,28,56,0.28);";

  const html = `
    <div style="position:relative;width:34px;height:34px;border-radius:9999px;background:linear-gradient(135deg,#f59e0b 0%,#d97706 100%);border:2.5px solid #0B1C38;display:flex;align-items:center;justify-content:center;${ring}transition:transform 0.15s ease;">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M6 6l1 14a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 20l1-14"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
      <span title="OpenStreetMap" style="position:absolute;bottom:-5px;right:-6px;padding:1px 4px;border-radius:9999px;background:#0B1C38;color:#34d399;font-size:7px;font-weight:900;letter-spacing:0.03em;border:1.5px solid #ffffff;line-height:1;">OSM</span>
    </div>
  `;

  return L.divIcon({
    html,
    className: "vc-pin-icon",
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

/** Tracks whether the one-time initial GPS flyTo has already run in this session */
let hasCompletedSessionInitialFly = false;

function createUserGpsIcon(): L.DivIcon {
  const html = `
    <div style="position:relative;width:28px;height:28px;">
      <span class="vc-gps-pulse" style="position:absolute;top:50%;left:50%;width:16px;height:16px;border-radius:9999px;background:rgba(37,99,235,0.45);pointer-events:none;"></span>
      <span style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:14px;height:14px;border-radius:9999px;background:#2563eb;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(37,99,235,0.55);"></span>
    </div>
  `;
  return L.divIcon({
    html,
    className: "vc-gps-icon",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export default function LeafletMap({
  mode,
  reports,
  osmTrashCans = [],
  selectedReportId,
  selectedOsmBinId = null,
  onSelectReport,
  onSelectOsmBin,
  userLocation,
  recenterNonce,
  centerNeighborhoodNonce,
  focusPoint = null,
  focusPointNonce = 0,
  pickingLabel,
  pickedPoint,
  onMapClick,
  routeOrigin,
  routeDestination,
  activeRoute,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const neighborhoodBoundsRef = useRef<L.LatLngBounds | null>(null);
  const pinsLayerRef = useRef<L.LayerGroup | null>(null);
  const osmBinsLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const pickerLayerRef = useRef<L.LayerGroup | null>(null);

  const onMapClickRef = useRef(onMapClick);
  const onSelectReportRef = useRef(onSelectReport);
  const onSelectOsmBinRef = useRef(onSelectOsmBin);
  const hasInitialCentered = useRef(hasCompletedSessionInitialFly);
  const userInteractedRef = useRef(false);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  useEffect(() => {
    onSelectReportRef.current = onSelectReport;
  }, [onSelectReport]);

  useEffect(() => {
    onSelectOsmBinRef.current = onSelectOsmBin;
  }, [onSelectOsmBin]);

  // Initialize Leaflet map with Villa Carolina perimeter, exterior mask, fitBounds, maxBounds & minZoom
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const leafletEl = container as HTMLDivElement & { _leaflet_id?: number };
    if (leafletEl._leaflet_id) {
      delete leafletEl._leaflet_id;
    }

    const map = L.map(container, {
      center: VILLA_CAROLINA_CENTER,
      zoom: 15,
      minZoom: 14,
      maxZoom: 19,
      maxBounds: L.latLngBounds(
        VILLA_CAROLINA_MAX_BOUNDS[0],
        VILLA_CAROLINA_MAX_BOUNDS[1]
      ),
      maxBoundsViscosity: 0.8,
      zoomControl: false,
      attributionControl: true,
    });

    const fallbackTileDataUri =
      "data:image/svg+xml," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" fill="#eef4f6"/><path d="M 64 0 V 256 M 128 0 V 256 M 192 0 V 256 M 0 64 H 256 M 0 128 H 256 M 0 192 H 256" stroke="#dde7ec" stroke-width="1"/></svg>`
      );

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
      errorTileUrl: fallbackTileDataUri,
    }).addTo(map);

    L.control.zoom({ position: "bottomright" }).addTo(map);

    // Subtle exterior mask outside Villa Carolina so the active neighborhood stands out cleanly
    L.polygon([WORLD_MASK_RING, VILLA_CAROLINA_POLYGON], {
      stroke: false,
      fillColor: "#0B1C38",
      fillOpacity: 0.13,
      interactive: false,
    }).addTo(map);

    // Villa Carolina perimeter outline (#10b981, weight 3, fillOpacity 0.05)
    const boundaryPolygon = L.polygon(VILLA_CAROLINA_POLYGON, {
      color: "#10b981",
      weight: 3,
      dashArray: "7 5",
      fillColor: "#10b981",
      fillOpacity: 0.05,
      interactive: false,
    }).addTo(map);

    // Discreet neighborhood label along the upper boundary
    const sectorLabelIcon = L.divIcon({
      html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:9999px;background:rgba(11,28,56,0.86);color:#ffffff;font-size:10px;font-weight:800;letter-spacing:0.01em;white-space:nowrap;border:1.5px solid #10b981;box-shadow:0 2px 6px rgba(11,28,56,0.22);pointer-events:none;"><span style="width:6px;height:6px;border-radius:9999px;background:#10b981;display:inline-block;"></span>Sector Villa Carolina</div>`,
      className: "vc-endpoint-icon",
      iconSize: [128, 22],
      iconAnchor: [64, 11],
    });
    L.marker(VILLA_CAROLINA_LABEL_POS, {
      icon: sectorLabelIcon,
      interactive: false,
      keyboard: false,
    }).addTo(map);

    const polygonBounds = boundaryPolygon.getBounds();
    neighborhoodBoundsRef.current = polygonBounds;

    // Fit initial view cleanly to the expanded Villa Carolina perimeter
    map.fitBounds(polygonBounds, { padding: [26, 26], maxZoom: 16 });

    pinsLayerRef.current = L.layerGroup().addTo(map);
    osmBinsLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    pickerLayerRef.current = L.layerGroup().addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      if (onMapClickRef.current) {
        onMapClickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    });

    // Never override the camera if the user already started panning or zooming manually
    const markUserInteracted = () => {
      userInteractedRef.current = true;
    };
    map.once("dragstart", markUserInteracted);
    container.addEventListener("wheel", markUserInteracted, {
      once: true,
      passive: true,
    });
    container.addEventListener("touchstart", markUserInteracted, {
      once: true,
      passive: true,
    });

    mapRef.current = map;

    const rafId = window.requestAnimationFrame(() => {
      map.invalidateSize();
      map.fitBounds(polygonBounds, { padding: [22, 22], maxZoom: 17 });
    });
    const timerId = window.setTimeout(() => {
      map.invalidateSize();
    }, 220);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(container);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      container.removeEventListener("wheel", markUserInteracted);
      container.removeEventListener("touchstart", markUserInteracted);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      neighborhoodBoundsRef.current = null;
      pinsLayerRef.current = null;
      osmBinsLayerRef.current = null;
      userLayerRef.current = null;
      routeLayerRef.current = null;
      pickerLayerRef.current = null;
    };
  }, []);

  // Quick recenter on Villa Carolina perimeter
  useEffect(() => {
    if (!mapRef.current || centerNeighborhoodNonce === 0) return;
    if (neighborhoodBoundsRef.current) {
      mapRef.current.flyToBounds(neighborhoodBoundsRef.current, {
        padding: [26, 26],
        maxZoom: 16,
        duration: 0.55,
      });
    } else {
      mapRef.current.flyTo(VILLA_CAROLINA_CENTER, 15, { duration: 0.55 });
    }
  }, [centerNeighborhoodNonce]);

  // Recenter when user clicks "Mi ubicación"
  useEffect(() => {
    if (!mapRef.current || recenterNonce === 0) return;
    if (userLocation) {
      mapRef.current.flyTo([userLocation.lat, userLocation.lng], 17, {
        duration: 0.6,
      });
    } else if (neighborhoodBoundsRef.current) {
      mapRef.current.flyToBounds(neighborhoodBoundsRef.current, {
        padding: [22, 22],
        maxZoom: 17,
        duration: 0.6,
      });
    }
  }, [recenterNonce, userLocation]);

  // Smoothly focus/frame newly searched Origin (A) or Destination (B)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusPoint || focusPointNonce === 0) return;

    if (routeOrigin && routeDestination) {
      const bounds = L.latLngBounds(
        [routeOrigin.lat, routeOrigin.lng],
        [routeDestination.lat, routeDestination.lng]
      );
      map.flyToBounds(bounds, {
        padding: [48, 48],
        maxZoom: 17,
        duration: 0.6,
      });
    } else {
      map.flyTo([focusPoint.lat, focusPoint.lng], 17, { duration: 0.6 });
    }
  }, [focusPoint, focusPointNonce, routeOrigin, routeDestination]);

  // One-time smooth flyTo toward user's GPS location when inside Villa Carolina
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !userLocation ||
      hasInitialCentered.current ||
      userInteractedRef.current
    ) {
      return;
    }

    hasInitialCentered.current = true;
    hasCompletedSessionInitialFly = true;

    if (isPointInsideVillaCarolina(userLocation.lat, userLocation.lng)) {
      const timer = window.setTimeout(() => {
        if (!userInteractedRef.current && mapRef.current) {
          mapRef.current.flyTo([userLocation.lat, userLocation.lng], 17, {
            duration: 1.4,
          });
        }
      }, 280);
      return () => window.clearTimeout(timer);
    }
  }, [userLocation]);

  // Render pulsing blue "Tu ubicación" GPS location marker
  useEffect(() => {
    const layer = userLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (!userLocation) return;

    L.circle([userLocation.lat, userLocation.lng], {
      radius: 24,
      color: "#2563eb",
      fillColor: "#3b82f6",
      fillOpacity: 0.14,
      weight: 1,
      interactive: false,
    }).addTo(layer);

    L.marker([userLocation.lat, userLocation.lng], {
      icon: createUserGpsIcon(),
      zIndexOffset: 500,
    })
      .bindTooltip("Tu ubicación", { direction: "top", offset: [0, -10] })
      .addTo(layer);
  }, [userLocation]);

  // Render report pins (+ subtle dark zone circles in alumbrado mode)
  useEffect(() => {
    const layer = pinsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const report of reports) {
      if (!Number.isFinite(report.lat) || !Number.isFinite(report.lng)) {
        continue;
      }

      if (
        mode === "alumbrado" &&
        report.report_type === "light_outage" &&
        report.status !== "resolved" &&
        report.status !== "rejected"
      ) {
        L.circle([report.lat, report.lng], {
          radius: DARK_ZONE_RADIUS_M,
          color: report.status === "approved" ? "#dc2626" : "#f59e0b",
          fillColor: report.status === "approved" ? "#ef4444" : "#fbbf24",
          fillOpacity: report.status === "approved" ? 0.14 : 0.1,
          weight: 1,
          dashArray: "4 4",
          interactive: false,
        }).addTo(layer);
      }

      const marker = L.marker([report.lat, report.lng], {
        icon: createReportIcon(report, report.id === selectedReportId),
      });

      marker.on("click", () => {
        onSelectReportRef.current(report.id);
      });

      marker.addTo(layer);
    }
  }, [reports, selectedReportId, mode]);

  // Render OpenStreetMap trash cans (only in residuos mode)
  useEffect(() => {
    const layer = osmBinsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (mode !== "residuos") return;

    for (const bin of osmTrashCans) {
      if (!Number.isFinite(bin.lat) || !Number.isFinite(bin.lng)) continue;

      const marker = L.marker([bin.lat, bin.lng], {
        icon: createOsmTrashCanIcon(bin.id === selectedOsmBinId),
      });

      marker.on("click", () => {
        if (onSelectOsmBinRef.current) {
          onSelectOsmBinRef.current(bin.id);
        }
      });

      marker.addTo(layer);
    }
  }, [osmTrashCans, selectedOsmBinId, mode]);

  // Render picked point when selecting location on map
  useEffect(() => {
    const layer = pickerLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (!pickedPoint) return;

    L.marker([pickedPoint.lat, pickedPoint.lng], {
      icon: createEndpointIcon("📍", "#0B1C38"),
    }).addTo(layer);
  }, [pickedPoint]);

  // Render active route polyline + origin/destination markers
  useEffect(() => {
    const layer = routeLayerRef.current;
    const map = mapRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (routeOrigin) {
      L.marker([routeOrigin.lat, routeOrigin.lng], {
        icon: createEndpointIcon("A", "#0B1C38"),
      })
        .bindTooltip("Origen", { direction: "top" })
        .addTo(layer);
    }

    if (routeDestination) {
      L.marker([routeDestination.lat, routeDestination.lng], {
        icon: createEndpointIcon("B", "#18A878"),
      })
        .bindTooltip("Destino", { direction: "top" })
        .addTo(layer);
    }

    if (activeRoute && activeRoute.coordinates.length >= 2) {
      const polyline = L.polyline(activeRoute.coordinates, {
        color: mode === "alumbrado" ? "#18A878" : "#0B1C38",
        weight: 5,
        opacity: 0.92,
        dashArray: activeRoute.source === "fallback" ? "8 6" : undefined,
      }).addTo(layer);

      if (map) {
        map.fitBounds(polyline.getBounds(), {
          padding: [42, 42],
          maxZoom: 17,
        });
      }
    }
  }, [routeOrigin, routeDestination, activeRoute, mode]);

  return (
    <div
      className={`villaconecta-map relative w-full h-full ${
        pickingLabel ? "cursor-crosshair" : ""
      }`}
      style={{ width: "100%", height: "100%", minHeight: "370px" }}
    >
      <div
        ref={containerRef}
        className="w-full h-full"
        style={{ width: "100%", height: "100%", minHeight: "370px" }}
      />
      {pickingLabel && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-[1001] rounded-full bg-[#0B1C38] text-white px-3.5 py-1.5 text-[11px] font-bold shadow-lg whitespace-nowrap">
          👆 {pickingLabel}
        </div>
      )}
    </div>
  );
}
