"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import {
  WASTE_TYPES,
  insertMapReportRecord,
  type MapReportType,
} from "@/lib/mapReports";
import type { LatLngPoint } from "@/lib/routing";
import { saveLastLocation } from "@/lib/lastLocation";
import { isPointInsideVillaCarolina } from "@/lib/villaCarolinaBounds";

const STORAGE_BUCKET = "villaconecta-media";

interface MapReportModalProps {
  open: boolean;
  reportType: MapReportType;
  initialCoords: LatLngPoint;
  onRequestPickOnMap: () => void;
  onClose: () => void;
  onCreated: (message: string) => void;
}

export function MapReportModal({
  open,
  reportType,
  initialCoords,
  onRequestPickOnMap,
  onClose,
  onCreated,
}: MapReportModalProps) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [wasteType, setWasteType] = useState<string>(
    reportType === "debris_trash" ? "Escombros / Voluminosos" : "Reciclable"
  );
  const [coords, setCoords] = useState<LatLngPoint>(initialCoords);
  const [locating, setLocating] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [approveDirect, setApproveDirect] = useState(isAdmin);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync coords if parent updated picked map location
  const activeLat = initialCoords.lat;
  const activeLng = initialCoords.lng;
  const [lastSyncedKey, setLastSyncedKey] = useState(
    `${activeLat.toFixed(6)},${activeLng.toFixed(6)}`
  );
  const incomingKey = `${activeLat.toFixed(6)},${activeLng.toFixed(6)}`;
  if (incomingKey !== lastSyncedKey) {
    setLastSyncedKey(incomingKey);
    setCoords({ lat: activeLat, lng: activeLng });
  }

  if (!open) return null;

  const isInsidePerimeter = isPointInsideVillaCarolina(coords.lat, coords.lng);

  const heading =
    reportType === "light_outage"
      ? "🔦 Reportar falta de luz"
      : reportType === "trash_can"
        ? "🗑️ Registrar nuevo bote"
        : "🧱 Registrar escombros o basura";

  const handleUseMyGps = () => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setErrorMsg("Tu dispositivo no soporta geolocalización GPS.");
      return;
    }
    setLocating(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        saveLastLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        setCoords({
          lat: nextLat,
          lng: nextLng,
        });
        if (!isPointInsideVillaCarolina(nextLat, nextLng)) {
          setErrorMsg(
            "Este punto está fuera del perímetro de Villa Carolina. Usa 'Elegir en el mapa' para señalar un punto dentro del barrio."
          );
        }
        setLocating(false);
      },
      () => {
        setErrorMsg(
          "No se pudo obtener tu GPS. Puedes elegir el punto tocando el mapa."
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);

    if (!selected) {
      setFile(null);
      setPreviewUrl("");
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setErrorMsg("La fotografía no debe superar 5 MB.");
      setFile(null);
      setPreviewUrl("");
      return;
    }
    setErrorMsg(null);
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setErrorMsg("Debes iniciar sesión para enviar un reporte.");
      return;
    }
    if (!title.trim()) {
      setErrorMsg("Ingresa un título claro para el reporte.");
      return;
    }
    if (!isPointInsideVillaCarolina(coords.lat, coords.lng)) {
      setErrorMsg(
        "Este punto está fuera del perímetro de Villa Carolina. Selecciona una ubicación dentro del sector delimitado en verde antes de guardar."
      );
      return;
    }
    if (!file) {
      setErrorMsg("La fotografía de evidencia es obligatoria.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeName = file.name
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 48);
      const filePath = `map-reports/${user.id}/${Date.now()}-${safeName || `photo.${ext}`}`;

      const { error: uploadErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, file, { cacheControl: "3600", upsert: false });

      if (uploadErr) {
        setErrorMsg(
          `No se pudo subir la foto a ${STORAGE_BUCKET}: ${uploadErr.message}`
        );
        return;
      }

      const { data: pubData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath);

      const finalStatus =
        isAdmin && approveDirect ? "approved" : "pending_review";

      const { error: insertErr } = await insertMapReportRecord({
        reportKind: reportType,
        title: title.trim(),
        description: description.trim() || null,
        wasteType: reportType === "light_outage" ? null : wasteType,
        lat: coords.lat,
        lng: coords.lng,
        imageUrl: pubData.publicUrl,
        status: finalStatus,
        authorId: user.id,
      });

      if (insertErr) {
        setErrorMsg(`Error al guardar el reporte: ${insertErr.message}`);
        return;
      }

      setTitle("");
      setDescription("");
      setFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");

      onCreated(
        finalStatus === "approved"
          ? "Reporte publicado y aprobado en el mapa."
          : "Reporte enviado. Queda en revisión vecinal (Like/Dislike o aprobación de Admin)."
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="map-report-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="map-report-modal-title"
              className="text-base font-extrabold text-[#0B1C38]"
            >
              {heading}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjunta foto obligatoria y confirma la ubicación en Villa Carolina.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar formulario"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {/* Location picker */}
          <div
            className={`rounded-2xl border p-3 space-y-2 ${
              isInsidePerimeter
                ? "bg-slate-50 border-slate-200"
                : "bg-amber-50 border-amber-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-[#0B1C38]">
                📍 Ubicación del pin
              </span>
              <span className="font-mono text-[11px] text-slate-600">
                {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
              </span>
            </div>
            {!isInsidePerimeter ? (
              <p className="text-[11px] font-bold text-amber-900 leading-snug">
                ⚠️ Este punto está fuera del perímetro de Villa Carolina. Elige
                un punto dentro del contorno verde del barrio.
              </p>
            ) : (
              <p className="text-[10px] font-semibold text-[#12855F]">
                ✓ Ubicación dentro del perímetro de Villa Carolina.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleUseMyGps}
                disabled={locating}
                className="rounded-xl bg-white hover:bg-slate-100 border border-slate-200 py-2 px-2.5 text-[11px] font-bold text-[#0B1C38] cursor-pointer disabled:opacity-50"
              >
                {locating ? "Buscando GPS..." : "🛰️ Usar mi GPS"}
              </button>
              <button
                type="button"
                onClick={onRequestPickOnMap}
                className="rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2 px-2.5 text-[11px] font-bold cursor-pointer"
              >
                🗺️ Elegir en el mapa
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="report-title"
              className="block text-xs font-bold text-[#0B1C38] mb-1"
            >
              Título del reporte *
            </label>
            <input
              id="report-title"
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                reportType === "light_outage"
                  ? "Ej. Poste apagado en Calle 93 con Cra. 71"
                  : reportType === "trash_can"
                    ? "Ej. Caneca reciclaje entrada Parque"
                    : "Ej. Escombros sobre andén Cra. 73"
              }
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
            />
          </div>

          {reportType !== "light_outage" && (
            <div>
              <label
                htmlFor="report-waste-type"
                className="block text-xs font-bold text-[#0B1C38] mb-1"
              >
                Tipo de residuo *
              </label>
              <select
                id="report-waste-type"
                value={wasteType}
                onChange={(e) => setWasteType(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
              >
                {WASTE_TYPES.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="report-desc"
              className="block text-xs font-bold text-[#0B1C38] mb-1"
            >
              Detalle adicional
            </label>
            <textarea
              id="report-desc"
              rows={2}
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Referencia exacta, riesgo peatonal o cuánto tiempo lleva..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878] resize-none"
            />
          </div>

          <div>
            <label
              htmlFor="report-photo"
              className="block text-xs font-bold text-[#0B1C38] mb-1"
            >
              Fotografía de evidencia * (máx. 5 MB)
            </label>
            <input
              id="report-photo"
              type="file"
              accept="image/*"
              capture="environment"
              required
              onChange={handleFileChange}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-bold file:text-[#0B1C38] hover:file:bg-slate-200 cursor-pointer"
            />
            {previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="Vista previa de evidencia"
                className="mt-2 w-full h-36 object-cover rounded-2xl border border-slate-200"
              />
            )}
          </div>

          {isAdmin && (
            <label className="flex items-center gap-2 rounded-xl bg-[#0B1C38]/5 border border-[#0B1C38]/15 px-3 py-2.5 text-xs font-semibold text-[#0B1C38] cursor-pointer">
              <input
                type="checkbox"
                checked={approveDirect}
                onChange={(e) => setApproveDirect(e.target.checked)}
                className="w-4 h-4 accent-[#18A878]"
              />
              <span>Aprobar directamente como [Admin]</span>
            </label>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 px-4 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-60 text-white py-3 px-4 text-xs font-extrabold transition cursor-pointer"
            >
              {submitting ? "Subiendo reporte..." : "Enviar reporte"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
