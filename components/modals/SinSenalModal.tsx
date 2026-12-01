"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CAI_REFERENCE_COORDS,
  CC_VILLA_CAROLINA_COORDS,
  PARQUE_VILLA_CAROLINA_COORDS,
  buildFallbackRouteToCC,
  createDynamicOfflineProjection,
  distanceToCCVillaCarolinaMeters,
  fetchAndCacheOfflineRouteToCC,
  formatDistanceEs,
  formatRelativeTimeEs,
  saveLastLocation,
  type SavedLastLocation,
  type SavedOfflineRoute,
} from "@/lib/lastLocation";
import {
  ClipboardSvgIcon,
  CompassDirectionIcon,
  MapPinSvgIcon,
  SignalOffIcon,
  SirenBeaconIcon,
  WalkSvgIcon,
} from "@/components/icons/VillaIcons";

interface SinSenalModalProps {
  open: boolean;
  isOffline: boolean;
  lastLocation: SavedLastLocation | null;
  offlineRoute: SavedOfflineRoute | null;
  onUpdateLastLocation: (loc: SavedLastLocation) => void;
  onUpdateOfflineRoute: (route: SavedOfflineRoute) => void;
  onClose: () => void;
  onOpenCuadrante: () => void;
}

export function SinSenalModal({
  open,
  isOffline,
  lastLocation,
  offlineRoute,
  onUpdateLastLocation,
  onUpdateOfflineRoute,
  onClose,
  onOpenCuadrante,
}: SinSenalModalProps) {
  const [updatingGps, setUpdatingGps] = useState(false);
  const [updatingRoute, setUpdatingRoute] = useState(false);
  const [gpsFeedback, setGpsFeedback] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    if (!open) return;
    const init = window.setTimeout(() => setNowMs(Date.now()), 0);
    const tick = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(tick);
    };
  }, [open]);

  // Whenever the modal opens online with a saved location and no real OSRM route yet, fetch & cache it
  useEffect(() => {
    if (!open || isOffline || !lastLocation) return;
    if (offlineRoute && offlineRoute.source === "osrm") return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setUpdatingRoute(true);
      try {
        const route = await fetchAndCacheOfflineRouteToCC(lastLocation);
        if (!cancelled) {
          onUpdateOfflineRoute(route);
        }
      } finally {
        if (!cancelled) setUpdatingRoute(false);
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, isOffline, lastLocation, offlineRoute, onUpdateOfflineRoute]);

  // Resolve the route to display: cached real OSRM route if available, else reference line from saved GPS
  const displayedRoute = useMemo<SavedOfflineRoute | null>(() => {
    if (offlineRoute && offlineRoute.coordinates.length >= 2) {
      return offlineRoute;
    }
    if (lastLocation) {
      return buildFallbackRouteToCC(lastLocation);
    }
    return null;
  }, [offlineRoute, lastLocation]);

  // Build auto-framed projection covering user's saved GPS, C.C. Villa Carolina, and entire route polyline
  const projection = useMemo(() => {
    const pts: { lat: number; lng: number }[] = [
      CC_VILLA_CAROLINA_COORDS,
      PARQUE_VILLA_CAROLINA_COORDS,
    ];
    if (lastLocation) {
      pts.push({ lat: lastLocation.lat, lng: lastLocation.lng });
    }
    if (displayedRoute) {
      for (const [lat, lng] of displayedRoute.coordinates) {
        pts.push({ lat, lng });
      }
    }
    return createDynamicOfflineProjection(pts);
  }, [lastLocation, displayedRoute]);

  if (!open) return null;

  const ccPt = projection.project(
    CC_VILLA_CAROLINA_COORDS.lat,
    CC_VILLA_CAROLINA_COORDS.lng
  );
  const parquePt = projection.project(
    PARQUE_VILLA_CAROLINA_COORDS.lat,
    PARQUE_VILLA_CAROLINA_COORDS.lng
  );
  const caiPt = projection.project(
    CAI_REFERENCE_COORDS.lat,
    CAI_REFERENCE_COORDS.lng
  );
  const userOriginCoords = lastLocation
    ? { lat: lastLocation.lat, lng: lastLocation.lng }
    : displayedRoute
      ? { lat: displayedRoute.originLat, lng: displayedRoute.originLng }
      : null;

  const userPt = userOriginCoords
    ? projection.project(userOriginCoords.lat, userOriginCoords.lng)
    : null;

  const routeSvgPath = displayedRoute
    ? displayedRoute.coordinates
        .map(([lat, lng], idx) => {
          const p = projection.project(lat, lng);
          return `${idx === 0 ? "M" : "L"} ${p.x} ${p.y}`;
        })
        .join(" ")
    : null;

  const directDistanceMeters = lastLocation
    ? distanceToCCVillaCarolinaMeters(lastLocation)
    : displayedRoute?.distanceMeters ?? null;

  const handleRefreshLocationAndRoute = () => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setGpsFeedback("Tu dispositivo no soporta geolocalización GPS.");
      return;
    }

    setUpdatingGps(true);
    setGpsFeedback(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const saved = saveLastLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        onUpdateLastLocation(saved);
        setNowMs(Date.now());
        setUpdatingGps(false);

        if (navigator.onLine) {
          setUpdatingRoute(true);
          try {
            const route = await fetchAndCacheOfflineRouteToCC(saved, {
              force: true,
            });
            onUpdateOfflineRoute(route);
            setGpsFeedback(
              route.source === "osrm"
                ? "¡GPS y ruta real de calles actualizados y guardados para uso offline!"
                : "GPS guardado. No se pudo consultar OSRM; se muestra ruta de referencia."
            );
          } finally {
            setUpdatingRoute(false);
          }
        } else {
          setGpsFeedback(
            "GPS actualizado sin señal. Se usa la ruta guardada en caché / referencia."
          );
        }

        window.setTimeout(() => setGpsFeedback(null), 4500);
      },
      (err) => {
        setUpdatingGps(false);
        setGpsFeedback(
          err.code === err.PERMISSION_DENIED
            ? "Permiso de ubicación denegado. Actívalo en el navegador para guardar tu GPS."
            : "No se pudo obtener señal GPS en este momento."
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
  };

  const clampLabelX = (x: number, halfWidth: number) =>
    Math.min(Math.max(x, halfWidth + 6), 360 - halfWidth - 6);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sin-senal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-amber-50 border-b border-amber-200 px-5 py-4 flex items-start justify-between gap-3 rounded-t-3xl">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white border border-amber-300 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 mb-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  isOffline ? "bg-amber-500 animate-pulse" : "bg-[#18A878]"
                }`}
              />
              {isOffline
                ? "Sin conexión — Cargado desde caché local"
                : "Guardado offline (Service Worker + ruta local)"}
            </div>
            <h2
              id="sin-senal-title"
              className="text-lg font-extrabold text-[#0B1C38] leading-snug inline-flex items-center gap-2"
            >
              <SignalOffIcon className="w-5 h-5 shrink-0 text-amber-700" />
              <span>Modo Sin Señal — Apagón</span>
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal Sin señal"
            className="w-9 h-9 rounded-full bg-white/90 hover:bg-white border border-amber-200 flex items-center justify-center text-[#0B1C38] font-bold shadow-xs shrink-0 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Predefined meeting point */}
          <div className="rounded-2xl bg-[#0B1C38] text-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider font-semibold text-emerald-300">
                  Punto de encuentro preestablecido
                </p>
                <h3 className="text-base font-extrabold mt-0.5">
                  Centro Comercial Villa Carolina
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  Calle 93 con Carrera 71 · Plazoleta principal (zona abierta,
                  iluminación de respaldo y vigilancia privada).
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-[#18A878]/20 border border-[#18A878]/50 flex items-center justify-center text-emerald-300 shrink-0">
                <MapPinSvgIcon className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Last saved GPS location before blackout */}
          <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-blue-200 shrink-0" />
                <h3 className="text-xs font-extrabold text-[#0B1C38]">
                  Tu última ubicación guardada
                </h3>
              </div>

              <button
                type="button"
                onClick={handleRefreshLocationAndRoute}
                disabled={updatingGps || updatingRoute}
                className="shrink-0 rounded-full bg-white hover:bg-blue-100/70 border border-blue-200 text-blue-900 px-2.5 py-1 text-[10px] font-extrabold transition cursor-pointer disabled:opacity-50"
              >
                {updatingGps
                  ? "Buscando GPS..."
                  : updatingRoute
                    ? "Calculando ruta..."
                    : "↻ Actualizar GPS y ruta"}
              </button>
            </div>

            {lastLocation ? (
              <div className="rounded-xl bg-white border border-blue-100 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-mono text-xs font-extrabold text-[#0B1C38] select-all">
                    {lastLocation.lat.toFixed(6)}, {lastLocation.lng.toFixed(6)}
                  </span>
                  <span className="rounded-full bg-blue-100 text-blue-900 px-2 py-0.5 text-[10px] font-bold">
                    ±{lastLocation.accuracy} m
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-600">
                  <span>
                    Guardada{" "}
                    <strong className="text-[#0B1C38]">
                      {nowMs > 0
                        ? formatRelativeTimeEs(lastLocation.savedAt, nowMs)
                        : "recientemente"}
                    </strong>
                  </span>
                  {displayedRoute ? (
                    <span className="font-bold text-[#12855F] inline-flex items-center gap-1">
                      <WalkSvgIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {formatDistanceEs(displayedRoute.distanceMeters)} · ~
                        {displayedRoute.durationMinutes} min
                      </span>
                    </span>
                  ) : directDistanceMeters !== null ? (
                    <span className="font-semibold text-[#12855F]">
                      ~{formatDistanceEs(directDistanceMeters)} al C.C.
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-white border border-blue-100 p-3 text-xs text-slate-600">
                Aún no hay una ubicación GPS guardada. Pulsa{" "}
                <strong>&quot;↻ Actualizar GPS y ruta&quot;</strong> mientras
                tengas señal para guardar tu posición y la ruta real de calles
                hacia el C.C. Villa Carolina.
              </div>
            )}

            {gpsFeedback && (
              <p className="text-[11px] font-bold text-blue-900">
                {gpsFeedback}
              </p>
            )}
          </div>

          {/* Dynamic auto-framed offline SVG map with real cached OSRM route */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-[#0B1C38]">
                Esquema offline con ruta al punto de encuentro
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  displayedRoute?.source === "osrm"
                    ? "bg-emerald-100 text-emerald-900"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {displayedRoute?.source === "osrm"
                  ? "✓ Ruta real (OSRM en caché)"
                  : projection.isExpandedView
                    ? "Encuadre ampliado"
                    : "Sector Villa Carolina"}
              </span>
            </div>

            <div className="p-3">
              <svg
                viewBox="0 0 360 230"
                className="w-full h-auto rounded-xl bg-[#eef4f6] border border-slate-200"
                role="img"
                aria-label="Esquema offline conectando tu última ubicación guardada con el Centro Comercial Villa Carolina"
              >
                {/* Subtle geographic reference grid */}
                <defs>
                  <pattern
                    id="vc-offline-grid"
                    width="30"
                    height="30"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 30 0 L 0 0 0 30"
                      fill="none"
                      stroke="#dce6ec"
                      strokeWidth="1"
                    />
                  </pattern>
                </defs>
                <rect width="360" height="230" fill="url(#vc-offline-grid)" />

                {/* Immediate Villa Carolina neighborhood context around C.C. Villa Carolina */}
                <circle
                  cx={ccPt.x}
                  cy={ccPt.y}
                  r={projection.isExpandedView ? 22 : 42}
                  fill="#fef3c7"
                  fillOpacity="0.5"
                  stroke="#f59e0b"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />

                {/* Parque Villa Carolina reference */}
                <g>
                  <circle
                    cx={parquePt.x}
                    cy={parquePt.y}
                    r={projection.isExpandedView ? 7 : 14}
                    fill="#d1fae5"
                    stroke="#18A878"
                    strokeWidth="1.2"
                  />
                  <text
                    x={clampLabelX(parquePt.x, 28)}
                    y={parquePt.y + (projection.isExpandedView ? 15 : 22)}
                    textAnchor="middle"
                    fontSize="7"
                    fontWeight="700"
                    fill="#065f46"
                  >
                    Parque V.C.
                  </text>
                </g>

                {/* CAI / Cuadrante reference (shown cleanly when not overcrowded) */}
                {!projection.isExpandedView && (
                  <g>
                    <circle
                      cx={caiPt.x}
                      cy={caiPt.y}
                      r="5.5"
                      fill="#dc2626"
                      stroke="#ffffff"
                      strokeWidth="1.8"
                    />
                    <text
                      x={clampLabelX(caiPt.x, 32)}
                      y={caiPt.y - 9}
                      textAnchor="middle"
                      fontSize="7"
                      fontWeight="700"
                      fill="#991b1b"
                    >
                      CAI / Cuadrante
                    </text>
                  </g>
                )}

                {/* Real cached OSRM route (or fallback reference route) */}
                {routeSvgPath && (
                  <g>
                    {/* White halo for legibility */}
                    <path
                      d={routeSvgPath}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={routeSvgPath}
                      fill="none"
                      stroke="#18A878"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={
                        displayedRoute?.source === "osrm" ? undefined : "7 5"
                      }
                    />
                  </g>
                )}

                {/* User's Last Saved Location Marker */}
                {userPt && (
                  <g>
                    <circle
                      cx={userPt.x}
                      cy={userPt.y}
                      r="13"
                      fill="#2563eb"
                      fillOpacity="0.2"
                    />
                    <circle
                      cx={userPt.x}
                      cy={userPt.y}
                      r="6.5"
                      fill="#2563eb"
                      stroke="#ffffff"
                      strokeWidth="2.2"
                    />
                    <rect
                      x={clampLabelX(userPt.x, 48) - 48}
                      y={userPt.y > 38 ? userPt.y - 26 : userPt.y + 11}
                      width="96"
                      height="15"
                      rx="4"
                      fill="#1d4ed8"
                    />
                    <text
                      x={clampLabelX(userPt.x, 48)}
                      y={userPt.y > 38 ? userPt.y - 15.5 : userPt.y + 21.5}
                      textAnchor="middle"
                      fontSize="7.2"
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      Tu última ubicación
                    </text>
                  </g>
                )}

                {/* Destination Marker: C.C. Villa Carolina */}
                <g>
                  <circle
                    cx={ccPt.x}
                    cy={ccPt.y}
                    r="14"
                    fill="#18A878"
                    fillOpacity="0.22"
                  />
                  <circle
                    cx={ccPt.x}
                    cy={ccPt.y}
                    r="8"
                    fill="#0B1C38"
                    stroke="#18A878"
                    strokeWidth="2.5"
                  />
                  <text
                    x={ccPt.x}
                    y={ccPt.y + 3}
                    textAnchor="middle"
                    fontSize="8"
                    fontWeight="800"
                    fill="#ffffff"
                  >
                    ★
                  </text>
                  <rect
                    x={clampLabelX(ccPt.x, 48) - 48}
                    y={
                      userPt && Math.abs(ccPt.y - userPt.y) < 28 && ccPt.y < 185
                        ? ccPt.y + 12
                        : ccPt.y > 38
                          ? ccPt.y - 27
                          : ccPt.y + 12
                    }
                    width="96"
                    height="15"
                    rx="4"
                    fill="#0B1C38"
                  />
                  <text
                    x={clampLabelX(ccPt.x, 48)}
                    y={
                      userPt && Math.abs(ccPt.y - userPt.y) < 28 && ccPt.y < 185
                        ? ccPt.y + 22.5
                        : ccPt.y > 38
                          ? ccPt.y - 16.5
                          : ccPt.y + 22.5
                    }
                    textAnchor="middle"
                    fontSize="7.4"
                    fontWeight="700"
                    fill="#ffffff"
                  >
                    C.C. Villa Carolina
                  </text>
                </g>

                {/* Dynamic scale bar */}
                <g transform="translate(12, 206)">
                  <rect
                    x="0"
                    y="-10"
                    width={projection.scaleBarPixels + 14}
                    height="18"
                    rx="4"
                    fill="#ffffff"
                    fillOpacity="0.88"
                    stroke="#cbd5e1"
                    strokeWidth="0.8"
                  />
                  <line
                    x1="7"
                    y1="2"
                    x2={7 + projection.scaleBarPixels}
                    y2="2"
                    stroke="#0B1C38"
                    strokeWidth="2"
                  />
                  <line x1="7" y1="-1" x2="7" y2="4" stroke="#0B1C38" strokeWidth="1.5" />
                  <line
                    x1={7 + projection.scaleBarPixels}
                    y1="-1"
                    x2={7 + projection.scaleBarPixels}
                    y2="4"
                    stroke="#0B1C38"
                    strokeWidth="1.5"
                  />
                  <text
                    x={7 + projection.scaleBarPixels / 2}
                    y="-2"
                    textAnchor="middle"
                    fontSize="7"
                    fontWeight="700"
                    fill="#0B1C38"
                  >
                    {projection.scaleBarLabel}
                  </text>
                </g>

                {/* Compass */}
                <g transform="translate(334, 24)">
                  <circle
                    cx="0"
                    cy="0"
                    r="11"
                    fill="#ffffff"
                    stroke="#cbd5e1"
                    strokeWidth="1"
                  />
                  <text
                    x="0"
                    y="3"
                    textAnchor="middle"
                    fontSize="8"
                    fontWeight="800"
                    fill="#0B1C38"
                  >
                    N↑
                  </text>
                </g>
              </svg>

              <div className="flex flex-wrap items-center gap-3 mt-2.5 px-1 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-blue-200" />
                  Tu última ubicación
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0B1C38] ring-2 ring-[#18A878]" />
                  C.C. Villa Carolina
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-1 rounded-full bg-[#18A878] inline-block" />
                  {displayedRoute?.source === "osrm"
                    ? "Ruta peatonal real"
                    : "Ruta de referencia"}
                </span>
              </div>
            </div>
          </div>

          {/* Cached turn-by-turn street summary (100% readable offline) */}
          {displayedRoute && displayedRoute.steps.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs font-extrabold text-[#0B1C38] flex items-center gap-1.5">
                  <CompassDirectionIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
                  <span>Indicaciones de calles hacia el C.C. Villa Carolina</span>
                </h3>
                <span className="text-[11px] font-extrabold text-[#12855F]">
                  {formatDistanceEs(displayedRoute.distanceMeters)} · ~
                  {displayedRoute.durationMinutes} min
                </span>
              </div>

              <ol className="space-y-1.5 text-xs text-slate-700 leading-snug max-h-44 overflow-y-auto pr-1">
                {displayedRoute.steps.map((step, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="w-4 h-4 rounded-full bg-[#18A878]/20 text-[#12855F] font-extrabold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>

              <p className="text-[10px] text-slate-500">
                {displayedRoute.source === "osrm"
                  ? `Ruta real de calles guardada en este dispositivo (${
                      nowMs > 0
                        ? formatRelativeTimeEs(displayedRoute.savedAt, nowMs)
                        : "recientemente"
                    }). Disponible sin conexión.`
                  : "Trazado de referencia offline. Al conectarte y pulsar 'Actualizar GPS y ruta' se guardará el recorrido exacto por calles."}
              </p>
            </div>
          )}

          {/* Neighborhood Protocol */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-extrabold text-[#0B1C38] mb-3 flex items-center gap-1.5">
              <ClipboardSvgIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
              <span>Protocolo vecinal ante apagones</span>
            </h3>
            <ol className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#18A878]/15 text-[#12855F] font-bold flex items-center justify-center shrink-0 text-[11px]">
                  1
                </span>
                <span>
                  <strong>Ahorra batería:</strong> baja el brillo, cierra apps en
                  segundo plano y mantén el celular listo para llamadas de
                  emergencia.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#18A878]/15 text-[#12855F] font-bold flex items-center justify-center shrink-0 text-[11px]">
                  2
                </span>
                <span>
                  <strong>Verifica tu cuadra:</strong> revisa el bienestar de
                  adultos mayores, niños o vecinos con equipos médicos que
                  dependan de electricidad.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#18A878]/15 text-[#12855F] font-bold flex items-center justify-center shrink-0 text-[11px]">
                  3
                </span>
                <span>
                  <strong>Punto de encuentro:</strong> si el corte supera 2 horas
                  en horario nocturno o hay emergencia barrial, desplázate en
                  grupo con linterna al <strong>C.C. Villa Carolina</strong>.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#18A878]/15 text-[#12855F] font-bold flex items-center justify-center shrink-0 text-[11px]">
                  4
                </span>
                <span>
                  <strong>Reporta riesgos:</strong> ante cables caídos, chispas o
                  actividad sospechosa, mantén distancia y llama al Cuadrante.
                </span>
              </li>
            </ol>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCuadrante();
              }}
              className="flex-1 rounded-xl bg-red-600 hover:bg-red-700 text-white py-3 px-4 text-xs font-bold shadow-xs transition cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <SirenBeaconIcon className="w-4 h-4 shrink-0" />
              <span>Ir al Cuadrante / GPS</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 px-4 text-xs font-bold transition cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
