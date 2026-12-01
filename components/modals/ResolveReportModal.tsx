"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import {
  COLLECTION_REWARD_POINTS,
  CONFIRMATIONS_TO_RESOLVE,
  awardCollectionPointsIfNeeded,
  updateMapReportCollection,
  type CollectedByType,
  type MapReport,
} from "@/lib/mapReports";
import { ImagePickerField } from "@/components/ImagePickerField";
import { sendApprovalInboxMessage } from "@/lib/inboxMessages";
import {
  CheckCircleSvgIcon,
  StarSvgIcon,
  UserSvgIcon,
} from "@/components/icons/VillaIcons";

const STORAGE_BUCKET = "villaconecta-media";

interface ResolveReportModalProps {
  open: boolean;
  report: MapReport | null;
  currentConfirmations: number;
  alreadyConfirmedByUser: boolean;
  onClose: () => void;
  onResolved: (message: string) => void;
}

export function ResolveReportModal({
  open,
  report,
  currentConfirmations,
  alreadyConfirmedByUser,
  onClose,
  onResolved,
}: ResolveReportModalProps) {
  const { user, profile, refreshProfile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [collectedBy, setCollectedBy] = useState<CollectedByType | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const reportId = report?.id ?? null;
  const [lastReportId, setLastReportId] = useState<string | null>(reportId);
  if (reportId !== lastReportId) {
    setLastReportId(reportId);
    setCollectedBy(null);
    setFile(null);
    setPreviewUrl("");
    setErrorMsg(null);
  }

  if (!open || !report) return null;

  const isLighting = report.report_type === "light_outage";
  const isWasteCollection = !isLighting;
  const actionLabel = isLighting ? "Ya lo arreglaron" : "Ya está recogida";

  const handleCloseModal = () => {
    setErrorMsg(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setErrorMsg("Debes iniciar sesión para confirmar la solución.");
      return;
    }
    if (isWasteCollection && !collectedBy) {
      setErrorMsg(
        'Selecciona si "La recogí yo" o "La recogió alguien más" antes de confirmar.'
      );
      return;
    }
    if (!file) {
      setErrorMsg(
        isWasteCollection && collectedBy === "self"
          ? 'La foto de prueba es obligatoria cuando eliges "La recogí yo".'
          : "Debes adjuntar una foto de evidencia para confirmar."
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeName = file.name
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 48);
      const filePath = `map-resolutions/${user.id}/${Date.now()}-${safeName || `fixed.${ext}`}`;

      const { error: uploadErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, file, {
          cacheControl: "3600",
          contentType: file.type || "image/jpeg",
          upsert: false,
        });

      if (uploadErr) {
        setErrorMsg(
          `Error al subir foto a ${STORAGE_BUCKET}: ${uploadErr.message}`
        );
        return;
      }

      const { data: pubData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath);

      // Record neighbor confirmation in map_report_votes if not already voted
      if (!alreadyConfirmedByUser) {
        await supabase.from("map_report_votes").insert({
          report_id: report.id,
          user_id: user.id,
          vote_type: "confirm_resolved",
        });
      }

      const nextConfirmations = alreadyConfirmedByUser
        ? currentConfirmations
        : currentConfirmations + 1;

      const shouldResolveNow =
        isAdmin || nextConfirmations >= CONFIRMATIONS_TO_RESOLVE;

      // Preserve existing pending collector if a second neighbor is confirming via modal
      const hasExistingPendingCollector =
        isWasteCollection &&
        report.collection_status === "pending_approval" &&
        report.collected_by_type !== null &&
        report.collected_by_user_id !== null &&
        report.collected_by_user_id !== user.id;

      const effectiveCollectedBy: CollectedByType | null = isWasteCollection
        ? hasExistingPendingCollector
          ? report.collected_by_type
          : collectedBy
        : null;

      const effectiveCollectorUserId: string | null = isWasteCollection
        ? hasExistingPendingCollector
          ? report.collected_by_user_id
          : user.id
        : null;

      const { error: updateErr, collectionPointsAwardedByTrigger } =
        await updateMapReportCollection({
          reportId: report.id,
          resolvedImageUrl: pubData.publicUrl,
          resolvedConfirmationsCount: nextConfirmations,
          ...(isWasteCollection
            ? {
                collectedByType: effectiveCollectedBy,
                collectedByUserId: effectiveCollectorUserId,
                collectionStatus: shouldResolveNow
                  ? "approved"
                  : "pending_approval",
              }
            : {}),
          markResolved: shouldResolveNow,
        });

      if (updateErr) {
        setErrorMsg(`No se pudo actualizar el reporte: ${updateErr.message}`);
        return;
      }

      let collectionPointsCredited = false;
      if (isWasteCollection && shouldResolveNow) {
        collectionPointsCredited = await awardCollectionPointsIfNeeded({
          reportId: report.id,
          collectedByType: effectiveCollectedBy,
          collectorUserId: effectiveCollectorUserId,
          alreadyAwardedByTrigger: collectionPointsAwardedByTrigger,
        });
        const isSelfCollection = effectiveCollectedBy === "self";
        await sendApprovalInboxMessage({
          userId: effectiveCollectorUserId,
          itemType: "collection_evidence",
          itemId: report.id,
          itemTitle: report.title,
          itemCategory: "Recolección aprobada",
          message: isSelfCollection
            ? `¡Gracias por cuidar Villa Carolina! Tu recolección ("La recogí yo") fue aprobada y el punto pasó a estado Resuelto (+${COLLECTION_REWARD_POINTS} pts).`
            : 'Tu evidencia de recolección ("La recogió alguien más") fue aprobada y el punto pasó a estado Resuelto (sin puntos adicionales de recolección).',
          pointsAwarded: isSelfCollection ? COLLECTION_REWARD_POINTS : 0,
        });
        if (collectionPointsCredited) {
          void refreshProfile();
        }
      }

      setFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
      setCollectedBy(null);

      if (shouldResolveNow) {
        if (isWasteCollection && collectionPointsCredited) {
          onResolved(
            `¡Recolección aprobada! El reporte pasó a Resuelto (+${COLLECTION_REWARD_POINTS} pts acreditados).`
          );
        } else {
          onResolved(
            `¡Confirmado! El reporte pasó a estado Resuelto (${actionLabel}).`
          );
        }
      } else if (isWasteCollection && collectedBy === "self") {
        onResolved(
          `Evidencia enviada (${nextConfirmations}/${CONFIRMATIONS_TO_RESOLVE}). Al aprobarse por la comunidad o el Admin, pasará a Resuelto y recibirás +${COLLECTION_REWARD_POINTS} pts.`
        );
      } else {
        onResolved(
          `Evidencia registrada (${nextConfirmations}/${CONFIRMATIONS_TO_RESOLVE}). Falta la aprobación de 1 vecino más o de un Admin.`
        );
      }

      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit =
    !submitting && Boolean(file) && (!isWasteCollection || Boolean(collectedBy));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resolve-modal-title"
      onClick={handleCloseModal}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="resolve-modal-title"
              className="text-base font-extrabold text-[#0B1C38] inline-flex items-center gap-1.5"
            >
              <CheckCircleSvgIcon className="w-4 h-4 shrink-0 text-[#18A878]" />
              <span>Confirmar: {actionLabel}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{report.title}</p>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Cerrar"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950 leading-relaxed">
          {isAdmin ? (
            <span>
              Al confirmar como <strong>[Admin]</strong> con foto, este reporte
              pasará inmediatamente a estado <strong>Resuelto</strong>
              {isWasteCollection
                ? ` (y sumará +${COLLECTION_REWARD_POINTS} pts si eliges "La recogí yo").`
                : "."}
            </span>
          ) : (
            <span>
              Confirmaciones actuales:{" "}
              <strong>
                {currentConfirmations}/{CONFIRMATIONS_TO_RESOLVE} vecinos
              </strong>
              . Se requiere foto de prueba y aprobación de la comunidad (2
              vecinos) o de un Admin para pasar a <strong>Resuelto</strong>.
            </span>
          )}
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
          {/* Waste collection authorship selector */}
          {isWasteCollection && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-extrabold text-[#0B1C38]">
                ¿Quién realizó la recolección? *
              </legend>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setCollectedBy("self");
                    setErrorMsg(null);
                  }}
                  aria-pressed={collectedBy === "self"}
                  className={`w-full text-left rounded-2xl border p-3 transition cursor-pointer flex items-start gap-2.5 ${
                    collectedBy === "self"
                      ? "bg-emerald-50/90 border-[#18A878] ring-2 ring-[#18A878]/25"
                      : "bg-slate-50/80 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                      collectedBy === "self"
                        ? "border-[#18A878] bg-[#18A878] text-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {collectedBy === "self" && (
                      <span className="w-2 h-2 rounded-full bg-white" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-[#0B1C38]">
                        La recogí yo
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878]/15 text-[#12855F] px-2 py-0.5 text-[10px] font-extrabold">
                        <StarSvgIcon className="w-3 h-3 shrink-0" />
                        <span>+{COLLECTION_REWARD_POINTS} pts al aprobar</span>
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Adjunta foto obligatoria de prueba. Cuando la comunidad o
                      el Admin la aprueben, el punto pasará a{" "}
                      <strong>Resuelto</strong> y recibirás tus puntos.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setCollectedBy("other");
                    setErrorMsg(null);
                  }}
                  aria-pressed={collectedBy === "other"}
                  className={`w-full text-left rounded-2xl border p-3 transition cursor-pointer flex items-start gap-2.5 ${
                    collectedBy === "other"
                      ? "bg-slate-100 border-[#0B1C38] ring-2 ring-[#0B1C38]/20"
                      : "bg-slate-50/80 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                      collectedBy === "other"
                        ? "border-[#0B1C38] bg-[#0B1C38] text-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {collectedBy === "other" && (
                      <span className="w-2 h-2 rounded-full bg-white" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-[#0B1C38]">
                        La recogió alguien más
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 text-slate-700 px-2 py-0.5 text-[10px] font-bold">
                        <UserSvgIcon className="w-3 h-3 shrink-0" />
                        <span>Solo evidencia</span>
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Reporta con foto que el lugar ya quedó limpio (no asigna
                      puntos de recolección a tu cuenta).
                    </p>
                  </div>
                </button>
              </div>
            </fieldset>
          )}

          <ImagePickerField
            label={
              isWasteCollection
                ? collectedBy === "self"
                  ? "Foto de prueba obligatoria (evidencia de recolección)"
                  : "Foto de prueba del punto limpio"
                : "Foto de evidencia actual"
            }
            required
            file={file}
            previewUrl={previewUrl}
            disabled={submitting}
            onChange={(nextFile, nextPreview) => {
              setFile(nextFile);
              setPreviewUrl(nextPreview);
              if (nextFile) setErrorMsg(null);
            }}
            onError={setErrorMsg}
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCloseModal}
              className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 px-4 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex-1 rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-3 px-4 text-xs font-extrabold transition cursor-pointer disabled:cursor-not-allowed"
            >
              {submitting
                ? "Subiendo evidencia..."
                : `Confirmar "${actionLabel}"`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
