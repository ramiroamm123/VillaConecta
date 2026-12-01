"use client";

import { useCallback, useEffect, useState } from "react";
import { saveLastLocation } from "@/lib/lastLocation";
import {
  ClipboardSvgIcon,
  CrosshairGpsIcon,
  PhoneSvgIcon,
  ShareSvgIcon,
  ShieldRankSvgIcon,
  SirenBeaconIcon,
} from "@/components/icons/VillaIcons";

interface CuadranteModalProps {
  open: boolean;
  onClose: () => void;
}

interface CoordsState {
  lat: number;
  lng: number;
  accuracy: number;
  updatedAt: string;
}

const CUADRANTE_PHONE = "+573005550199";
const CUADRANTE_DISPLAY = "300 555 0199";

export function CuadranteModal({ open, onClose }: CuadranteModalProps) {
  const [coords, setCoords] = useState<CoordsState | null>(null);
  const [loadingGps, setLoadingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fetchLocation = useCallback(() => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setGpsError("Tu navegador no soporta geolocalización GPS.");
      return;
    }

    setLoadingGps(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        saveLastLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
        setCoords({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: Math.round(position.coords.accuracy),
          updatedAt: new Date().toLocaleTimeString("es-CO", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
        });
        setLoadingGps(false);
      },
      (err) => {
        const message =
          err.code === err.PERMISSION_DENIED
            ? "Permiso de ubicación denegado. Activa el GPS en tu navegador para compartir tus coordenadas."
            : err.code === err.POSITION_UNAVAILABLE
              ? "No se pudo determinar la ubicación actual. Intenta nuevamente al aire libre."
              : "Tiempo de espera agotado al obtener el GPS. Intenta de nuevo.";
        setGpsError(message);
        setLoadingGps(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 10000,
      }
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      fetchLocation();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, fetchLocation]);

  if (!open) return null;

  const formattedCoords = coords
    ? `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`
    : null;

  const mapsLink = coords
    ? `https://www.google.com/maps?q=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`
    : null;

  const shareText = coords
    ? `🚨 Emergencia en Villa Carolina (Barranquilla). Mis coordenadas GPS: ${formattedCoords} (precisión ±${coords.accuracy}m). Mapa: ${mapsLink}`
    : "";

  const handleCopy = async () => {
    if (!shareText) return;
    try {
      await navigator.clipboard.writeText(shareText);
      setFeedback("¡Coordenadas copiadas al portapapeles!");
      window.setTimeout(() => setFeedback(null), 2800);
    } catch {
      setFeedback("No se pudo copiar automáticamente.");
      window.setTimeout(() => setFeedback(null), 2800);
    }
  };

  const handleShare = async () => {
    if (!shareText) return;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: "Ubicación GPS — VillaConecta",
          text: shareText,
          url: mapsLink ?? undefined,
        });
        return;
      } catch {
        // User cancelled or share failed; fall back to copy
      }
    }
    await handleCopy();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cuadrante-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-red-600 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider font-semibold text-red-100">
              Atención inmediata · Villa Carolina
            </p>
            <h2
              id="cuadrante-title"
              className="text-lg font-extrabold inline-flex items-center gap-2"
            >
              <SirenBeaconIcon className="w-5 h-5 shrink-0" />
              <span>Cuadrante Policial</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal Cuadrante"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Direct tel: call links */}
          <div className="space-y-2.5">
            <a
              href={`tel:${CUADRANTE_PHONE}`}
              className="w-full flex items-center justify-between gap-3 rounded-2xl bg-red-600 hover:bg-red-700 active:scale-[0.99] text-white px-4 py-3.5 shadow-md transition"
            >
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
                  <PhoneSvgIcon className="w-5 h-5" />
                </span>
                <div>
                  <div className="text-sm font-extrabold">
                    Llamar al Cuadrante Villa Carolina
                  </div>
                  <div className="text-xs text-red-100 font-mono">
                    {CUADRANTE_DISPLAY} (enlace tel:)
                  </div>
                </div>
              </div>
              <span className="text-xs font-bold bg-white/20 px-2.5 py-1 rounded-full">
                Llamar
              </span>
            </a>

            <a
              href="tel:123"
              className="w-full flex items-center justify-between gap-3 rounded-2xl bg-slate-100 hover:bg-slate-200/80 text-[#0B1C38] px-4 py-3 transition"
            >
              <div className="flex items-center gap-2.5">
                <ShieldRankSvgIcon className="w-4 h-4 shrink-0 text-[#0B1C38]" />
                <span className="text-xs font-bold">
                  Línea Nacional de Emergencias — Policía
                </span>
              </div>
              <span className="text-xs font-extrabold font-mono text-red-600">
                123
              </span>
            </a>
          </div>

          {/* Live GPS coordinates box */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#0B1C38] flex items-center gap-1.5">
                <CrosshairGpsIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
                <span>Tus coordenadas GPS actuales</span>
              </h3>
              <button
                type="button"
                onClick={fetchLocation}
                disabled={loadingGps}
                className="text-[11px] font-bold text-[#12855F] hover:text-[#0B1C38] disabled:opacity-50 cursor-pointer"
              >
                {loadingGps ? "Buscando..." : "↻ Actualizar"}
              </button>
            </div>

            {loadingGps && !coords && (
              <div className="rounded-xl bg-white border border-slate-200 p-3.5 text-xs text-slate-600 flex items-center gap-2.5">
                <span className="w-4 h-4 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin shrink-0" />
                Obteniendo señal GPS del dispositivo...
              </div>
            )}

            {gpsError && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-2">
                <p>{gpsError}</p>
                <button
                  type="button"
                  onClick={fetchLocation}
                  className="inline-flex items-center rounded-lg bg-amber-600 text-white px-3 py-1.5 text-[11px] font-bold cursor-pointer"
                >
                  Reintentar GPS
                </button>
              </div>
            )}

            {coords && (
              <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 font-medium">
                    Latitud / Longitud
                  </span>
                  <span className="text-[10px] font-semibold text-[#12855F] bg-[#18A878]/10 px-2 py-0.5 rounded-full">
                    ±{coords.accuracy} m · {coords.updatedAt}
                  </span>
                </div>
                <p className="font-mono text-sm font-bold text-[#0B1C38] select-all">
                  {formattedCoords}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!coords}
                className="rounded-xl bg-[#0B1C38] hover:bg-[#132c54] disabled:bg-slate-300 text-white py-2.5 px-3 text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
              >
                <ClipboardSvgIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Copiar GPS</span>
              </button>
              <button
                type="button"
                onClick={handleShare}
                disabled={!coords}
                className="rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:bg-slate-300 text-white py-2.5 px-3 text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
              >
                <ShareSvgIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Compartir GPS</span>
              </button>
            </div>

            {feedback && (
              <p className="text-center text-xs font-bold text-[#12855F]">
                {feedback}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
