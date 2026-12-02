"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import {
  WASTE_TYPES,
  awardReportPointsIfNeeded,
  insertMapReportRecord,
  resolveReportPinVisual,
  type MapReportType,
} from "@/lib/mapReports";
import { sendApprovalInboxMessage } from "@/lib/inboxMessages";
import type { LatLngPoint } from "@/lib/routing";
import { saveLastLocation } from "@/lib/lastLocation";
import { isPointInsideVillaCarolina } from "@/lib/villaCarolinaBounds";
import { ImagePickerField } from "@/components/ImagePickerField";
import {
  CameraSvgIcon,
  DebrisBricksIcon,
  MapPinSvgIcon,
  StreetLampIcon,
  TrashBinLidIcon,
  UserSvgIcon,
} from "@/components/icons/VillaIcons";

const STORAGE_BUCKET = "villaconecta-media";

interface MapReportModalProps {
  open: boolean;
  reportType: MapReportType;
  initialCoords: LatLngPoint;
  autoLocateOnOpen?: boolean;
  onGpsCoordsDetected?: (point: LatLngPoint) => void;
  onRequestPickOnMap: () => void;
  onClose: () => void;
  onCreated: (message: string) => void;
  tourPreviewMode?: boolean;
  onTourBack?: () => void;
  onTourNext?: () => void;
  onTourSkip?: () => void;
}

export function MapReportModal({
  open,
  reportType,
  initialCoords,
  autoLocateOnOpen = true,
  onGpsCoordsDetected,
  onRequestPickOnMap,
  onClose,
  onCreated,
  tourPreviewMode = false,
  onTourBack,
  onTourNext,
  onTourSkip,
}: MapReportModalProps) {
  const { user, profile, refreshProfile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [wasteType, setWasteType] = useState<string>(
    reportType === "debris_trash" ? "Escombros / Voluminosos" : "Reciclable"
  );
  const [lastReportType, setLastReportType] =
    useState<MapReportType>(reportType);
  if (reportType !== lastReportType) {
    setLastReportType(reportType);
    setWasteType(
      reportType === "debris_trash" ? "Escombros / Voluminosos" : "Reciclable"
    );
  }
  const [coords, setCoords] = useState<LatLngPoint>(initialCoords);
  const [locating, setLocating] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [approveDirect, setApproveDirect] = useState(isAdmin);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const gpsRequestIdRef = useRef(0);
  const onGpsCoordsDetectedRef = useRef(onGpsCoordsDetected);

  useEffect(() => {
    onGpsCoordsDetectedRef.current = onGpsCoordsDetected;
  }, [onGpsCoordsDetected]);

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

  const requestGpsPosition = useCallback(
    (manual: boolean) => {
      if (typeof window === "undefined" || !("geolocation" in navigator)) {
        if (manual) {
          setErrorMsg("Tu dispositivo no soporta geolocalización GPS.");
        }
        return;
      }

      const reqId = gpsRequestIdRef.current + 1;
      gpsRequestIdRef.current = reqId;
      setLocating(true);
      if (manual) {
        setErrorMsg(null);
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (gpsRequestIdRef.current !== reqId) return;

          const nextLat = pos.coords.latitude;
          const nextLng = pos.coords.longitude;
          saveLastLocation({
            lat: nextLat,
            lng: nextLng,
            accuracy: pos.coords.accuracy,
          });
          setCoords({
            lat: nextLat,
            lng: nextLng,
          });
          onGpsCoordsDetectedRef.current?.({ lat: nextLat, lng: nextLng });

          if (!isPointInsideVillaCarolina(nextLat, nextLng)) {
            if (manual) {
              setErrorMsg(
                "Este punto está fuera del perímetro de Villa Carolina. Usa 'Elegir en el mapa' para señalar un punto dentro del barrio."
              );
            }
          } else {
            setErrorMsg((prev) =>
              prev && prev.includes("perímetro") ? null : prev
            );
          }
          setLocating(false);
        },
        () => {
          if (gpsRequestIdRef.current !== reqId) return;
          if (manual) {
            setErrorMsg(
              "No se pudo obtener tu GPS. Puedes elegir el punto tocando el mapa."
            );
          }
          setLocating(false);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    },
    []
  );

  // Automatically attempt to capture live GPS when the report modal opens fresh
  useEffect(() => {
    if (!open) {
      gpsRequestIdRef.current += 1;
      return;
    }
    if (!autoLocateOnOpen || tourPreviewMode) {
      return;
    }

    const timerId = window.setTimeout(() => {
      requestGpsPosition(false);
    }, 0);

    return () => {
      window.clearTimeout(timerId);
      gpsRequestIdRef.current += 1;
    };
  }, [open, autoLocateOnOpen, tourPreviewMode, requestGpsPosition]);

  if (!open) return null;

  const isInsidePerimeter = isPointInsideVillaCarolina(coords.lat, coords.lng);

  const heading =
    reportType === "light_outage"
      ? "Reportar falta de luz"
      : reportType === "trash_can"
        ? "Registrar nuevo bote"
        : "Registrar escombros o basura";

  const handleUseMyGps = () => {
    requestGpsPosition(true);
  };

  const handleCloseModal = () => {
    gpsRequestIdRef.current += 1;
    setLocating(false);
    onClose();
  };

  const handlePickOnMap = () => {
    gpsRequestIdRef.current += 1;
    setLocating(false);
    onRequestPickOnMap();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tourPreviewMode) {
      return;
    }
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
        .upload(filePath, file, {
          cacheControl: "3600",
          contentType: file.type || "image/jpeg",
          upsert: false,
        });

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

      const {
        error: insertErr,
        id: insertedId,
        pointsAwarded,
      } = await insertMapReportRecord({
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

      if (finalStatus === "approved") {
        await awardReportPointsIfNeeded(insertedId, user.id, pointsAwarded);
        const visual = resolveReportPinVisual({
          report_type: reportType,
          waste_type: reportType === "light_outage" ? null : wasteType,
        });
        await sendApprovalInboxMessage({
          userId: user.id,
          itemType: "map_report",
          itemId: insertedId,
          itemTitle: title.trim(),
          itemCategory: visual.label,
          message:
            "Tu reporte en el mapa fue publicado y aprobado directamente en Villa Carolina (+50 pts).",
          pointsAwarded: 50,
        });
        void refreshProfile();
      }

      setTitle("");
      setDescription("");
      setFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");

      onCreated(
        finalStatus === "approved"
          ? "Reporte publicado y aprobado en el mapa (+50 pts)."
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
      onClick={handleCloseModal}
    >
      <div
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Interactive Tour Sub-step 1C top header */}
        {tourPreviewMode && (
          <div className="px-4 py-2.5 bg-gradient-to-r from-[#0B1C38] to-[#13325f] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="rounded-full bg-[#18A878] text-white px-2.5 py-0.5 text-[10px] font-extrabold shrink-0">
                Paso 1 / 4 · 1C
              </span>
              <span className="text-[11px] font-bold truncate">
                Vista previa guiada del reporte
              </span>
            </div>
            <button
              type="button"
              onClick={onTourSkip ?? onClose}
              className="rounded-full bg-white/15 hover:bg-white/25 text-white px-2.5 py-1 text-[11px] font-bold transition shrink-0 cursor-pointer"
            >
              Omitir
            </button>
          </div>
        )}

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3
                id="map-report-modal-title"
                className="text-base font-extrabold text-[#0B1C38] flex items-center gap-2"
              >
                {reportType === "light_outage" ? (
                  <StreetLampIcon className="w-4 h-4 text-[#0B1C38] shrink-0" />
                ) : reportType === "trash_can" ? (
                  <TrashBinLidIcon className="w-4 h-4 text-[#12855F] shrink-0" />
                ) : (
                  <DebrisBricksIcon className="w-4 h-4 text-[#0B1C38] shrink-0" />
                )}
                <span>{heading}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {tourPreviewMode
                  ? "Recorre cada sección de la interfaz; en modo demostración no se guardan datos reales."
                  : "Adjunta foto obligatoria y confirma la ubicación en Villa Carolina."}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Cerrar formulario"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer shrink-0"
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
            {/* Tour callout 1: Location */}
            {tourPreviewMode && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-start gap-2 text-[11px] text-[#0B1C38]">
                <span className="w-4 h-4 rounded-full bg-[#18A878] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <p className="leading-snug">
                  <strong>Ubicación automática:</strong> El formulario detecta
                  tu GPS actual al abrirse; también puedes tocar{" "}
                  <strong>Elegir en el mapa</strong> para ajustar el pin dentro
                  del contorno verde de Villa Carolina.
                </p>
              </div>
            )}

            {/* Location picker */}
            <div
              className={`rounded-2xl border p-3 space-y-2 ${
                tourPreviewMode
                  ? "ring-2 ring-[#18A878]/35 bg-slate-50 border-emerald-300"
                  : isInsidePerimeter
                    ? "bg-slate-50 border-slate-200"
                    : "bg-amber-50 border-amber-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[#0B1C38] inline-flex items-center gap-1">
                  <MapPinSvgIcon className="w-3.5 h-3.5 text-[#12855F]" />
                  <span>Ubicación del pin</span>
                </span>
                <span className="font-mono text-[11px] text-slate-600 inline-flex items-center gap-1.5">
                  {locating && (
                    <span className="inline-flex items-center gap-1 font-sans text-[10px] font-bold text-[#12855F]">
                      <span className="w-2 h-2 rounded-full bg-[#18A878] animate-pulse" />
                      <span>Detectando GPS...</span>
                    </span>
                  )}
                  <span>
                    {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                  </span>
                </span>
              </div>
              {!isInsidePerimeter ? (
                <p className="text-[11px] font-bold text-amber-900 leading-snug">
                  Este punto está fuera del perímetro de Villa Carolina. Elige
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
                  {locating ? "Detectando GPS..." : "Usar mi GPS"}
                </button>
                <button
                  type="button"
                  onClick={tourPreviewMode ? undefined : handlePickOnMap}
                  disabled={tourPreviewMode}
                  className="rounded-xl bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-70 text-white py-2 px-2.5 text-[11px] font-bold cursor-pointer disabled:cursor-default"
                >
                  Elegir en el mapa
                </button>
              </div>
            </div>

            {/* Tour callout 2: Description / details */}
            {tourPreviewMode && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-start gap-2 text-[11px] text-[#0B1C38]">
                <span className="w-4 h-4 rounded-full bg-[#18A878] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <p className="leading-snug">
                  <strong>Descripción y detalles:</strong> Indica qué ocurre y
                  una referencia breve de la cuadra para ayudar a vecinos y
                  autoridades.
                </p>
              </div>
            )}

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
                required={!tourPreviewMode}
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

            {/* Tour callout 3: Photo evidence */}
            {tourPreviewMode && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-start gap-2 text-[11px] text-[#0B1C38]">
                <span className="w-4 h-4 rounded-full bg-[#18A878] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <p className="leading-snug flex items-start gap-1">
                  <CameraSvgIcon className="w-3.5 h-3.5 text-[#12855F] shrink-0 mt-0.5" />
                  <span>
                    <strong>Evidencia fotográfica:</strong> Toma una foto
                    directa con tu cámara o súbela desde tu galería; la app la
                    optimiza automáticamente.
                  </span>
                </p>
              </div>
            )}

            <ImagePickerField
              label="Fotografía de evidencia"
              required={!tourPreviewMode}
              file={file}
              previewUrl={previewUrl}
              disabled={submitting || tourPreviewMode}
              onChange={(nextFile, nextPreview) => {
                setFile(nextFile);
                setPreviewUrl(nextPreview);
              }}
              onError={setErrorMsg}
            />

            {isAdmin && !tourPreviewMode && (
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

            {/* Tour callout 4: Submission + Login notice */}
            {tourPreviewMode && (
              <div className="space-y-2">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-start gap-2 text-[11px] text-[#0B1C38]">
                  <span className="w-4 h-4 rounded-full bg-[#18A878] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    4
                  </span>
                  <p className="leading-snug">
                    <strong>Envío y validación:</strong> Al enviar, el reporte
                    pasa a revisión y, al aprobarse, aparece con el ícono verde{" "}
                    <strong className="text-[#12855F]">✓</strong> en el mapa (y
                    sumas +50 pts).
                  </p>
                </div>

                {!user && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2.5">
                    <div className="flex items-start gap-2 text-[11px] font-bold text-amber-950 leading-snug">
                      <UserSvgIcon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Inicia sesión con tu cuenta desde la barra superior para
                        enviar reportes reales.
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleCloseModal}
                className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 px-4 text-xs font-bold cursor-pointer"
              >
                {tourPreviewMode ? "Cerrar vista previa" : "Cancelar"}
              </button>
              <button
                type="submit"
                disabled={submitting || tourPreviewMode}
                className="flex-1 rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-55 text-white py-3 px-4 text-xs font-extrabold transition cursor-pointer disabled:cursor-not-allowed"
              >
                {tourPreviewMode
                  ? !user
                    ? "Enviar reporte (requiere cuenta)"
                    : "Enviar reporte (modo demo)"
                  : submitting
                    ? "Subiendo reporte..."
                    : "Enviar reporte"}
              </button>
            </div>
          </form>
        </div>

        {/* Sticky tour navigation footer when in Sub-step 1C */}
        {tourPreviewMode && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={onTourBack}
              className="rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-[#0B1C38] px-3 py-2.5 text-xs font-bold transition cursor-pointer"
            >
              ← Anterior
            </button>
            <button
              type="button"
              onClick={onTourNext}
              className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2.5 px-4 text-xs font-extrabold shadow-xs transition cursor-pointer"
            >
              Siguiente: VeciConecta →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
