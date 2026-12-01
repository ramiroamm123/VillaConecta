"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import {
  CONFIRMATIONS_TO_RESOLVE,
  type MapReport,
} from "@/lib/mapReports";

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
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open || !report) return null;

  const isLighting = report.report_type === "light_outage";
  const actionLabel = isLighting ? "Ya lo arreglaron" : "Recogido";

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!selected) {
      setFile(null);
      setPreviewUrl("");
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setErrorMsg("La foto de evidencia no debe superar 5 MB.");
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
      setErrorMsg("Debes iniciar sesión para confirmar la solución.");
      return;
    }
    if (!file) {
      setErrorMsg("Debes adjuntar una foto demostrando que ya se resolvió.");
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
        .upload(filePath, file, { cacheControl: "3600", upsert: false });

      if (uploadErr) {
        setErrorMsg(`Error al subir foto a ${STORAGE_BUCKET}: ${uploadErr.message}`);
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

      const { error: updateErr } = await supabase
        .from("map_reports")
        .update({
          resolved_image_url: pubData.publicUrl,
          resolved_confirmations_count: nextConfirmations,
          ...(shouldResolveNow
            ? { status: "resolved", resolved_at: new Date().toISOString() }
            : {}),
        })
        .eq("id", report.id);

      if (updateErr) {
        setErrorMsg(`No se pudo actualizar el reporte: ${updateErr.message}`);
        return;
      }

      setFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");

      onResolved(
        shouldResolveNow
          ? `¡Confirmado! El reporte pasó a estado Resuelto (${actionLabel}).`
          : `Evidencia registrada (${nextConfirmations}/${CONFIRMATIONS_TO_RESOLVE}). Falta la confirmación de 1 vecino más o de un Admin.`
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
      aria-labelledby="resolve-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="resolve-modal-title"
              className="text-base font-extrabold text-[#0B1C38]"
            >
              ✅ Confirmar: {actionLabel}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{report.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950">
          {isAdmin ? (
            <span>
              Al confirmar como <strong>[Admin]</strong> con foto, este reporte
              pasará inmediatamente a estado <strong>Resuelto</strong>.
            </span>
          ) : (
            <span>
              Confirmaciones actuales:{" "}
              <strong>
                {currentConfirmations}/{CONFIRMATIONS_TO_RESOLVE} vecinos
              </strong>
              . Se requiere foto de evidencia y confirmación de 2 vecinos o de
              un Admin.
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
          <div>
            <label
              htmlFor="resolve-photo"
              className="block text-xs font-bold text-[#0B1C38] mb-1"
            >
              Foto de evidencia actual * (máx. 5 MB)
            </label>
            <input
              id="resolve-photo"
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
                alt="Evidencia de solución"
                className="mt-2 w-full h-36 object-cover rounded-2xl border border-slate-200"
              />
            )}
          </div>

          <div className="flex gap-2">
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
              {submitting ? "Subiendo evidencia..." : `Confirmar "${actionLabel}"`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
