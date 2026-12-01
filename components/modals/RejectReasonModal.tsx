"use client";

import { useState } from "react";
import {
  REJECTION_TEMPLATES,
  type InboxItemType,
} from "@/lib/inboxMessages";
import { BanSvgIcon } from "@/components/icons/VillaIcons";

interface RejectReasonModalProps {
  open: boolean;
  itemType: InboxItemType;
  itemTitle: string;
  itemCategory?: string | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}

export function RejectReasonModal({
  open,
  itemType,
  itemTitle,
  itemCategory,
  busy = false,
  onCancel,
  onConfirm,
}: RejectReasonModalProps) {
  const templates = REJECTION_TEMPLATES[itemType];
  const defaultReason = templates[0]?.text ?? "";

  const [reason, setReason] = useState(defaultReason);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const modalKey = `${open ? "1" : "0"}-${itemType}-${itemTitle}`;
  const [lastKey, setLastKey] = useState(modalKey);
  if (modalKey !== lastKey) {
    setLastKey(modalKey);
    setReason(defaultReason);
    setErrorMsg(null);
  }

  if (!open) return null;

  const heading =
    itemType === "collection_evidence"
      ? "Rechazar evidencia de recolección"
      : itemType === "news_post"
        ? "Rechazar noticia o evento"
        : "Rechazar reporte del mapa";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = reason.trim();
    if (clean.length < 6) {
      setErrorMsg(
        "Escribe un motivo claro para el vecino (mínimo 6 caracteres)."
      );
      return;
    }
    setErrorMsg(null);
    await onConfirm(clean);
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-[#0B1C38]/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-reason-modal-title"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 text-red-700 px-2.5 py-0.5 text-[10px] font-extrabold mb-1">
              <BanSvgIcon className="w-3 h-3 shrink-0" />
              <span>Motivo para el buzón del vecino</span>
            </span>
            <h3
              id="reject-reason-modal-title"
              className="text-base font-extrabold text-[#0B1C38]"
            >
              {heading}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
              {itemCategory ? `${itemCategory} · ` : ""}
              <strong className="text-[#0B1C38]">&ldquo;{itemTitle}&rdquo;</strong>
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Cerrar"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer shrink-0 disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {/* Quick editable template chips */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-slate-600">
            Plantillas rápidas (editables):
          </div>
          <div className="flex flex-wrap gap-1.5">
            {templates.map((tpl) => {
              const selected = reason.trim() === tpl.text;
              return (
                <button
                  key={tpl.label}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setReason(tpl.text);
                    setErrorMsg(null);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold border transition cursor-pointer ${
                    selected
                      ? "bg-[#0B1C38] text-white border-[#0B1C38]"
                      : "bg-slate-50 hover:bg-slate-100 text-[#0B1C38] border-slate-200"
                  }`}
                >
                  {tpl.label}
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label
              htmlFor="admin-rejection-reason"
              className="block text-xs font-extrabold text-[#0B1C38] mb-1"
            >
              Mensaje explicativo para el autor *
            </label>
            <textarea
              id="admin-rejection-reason"
              rows={3}
              required
              maxLength={400}
              disabled={busy}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Explica brevemente por qué se rechaza para que el vecino pueda corregirlo..."
              className="w-full rounded-2xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] leading-relaxed focus:outline-none focus:ring-2 focus:ring-red-500 resize-none"
            />
            <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
              <span>Este mensaje llegará al buzón del vecino.</span>
              <span>{reason.trim().length}/400</span>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800 font-semibold"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 px-4 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || reason.trim().length < 6}
              className="flex-1 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white py-2.5 px-4 text-xs font-extrabold transition cursor-pointer disabled:cursor-not-allowed"
            >
              {busy ? "Rechazando..." : "Confirmar rechazo y notificar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
