"use client";

import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  markAllInboxMessagesRead,
  markInboxMessageRead,
  type UserInboxMessage,
} from "@/lib/inboxMessages";
import {
  BanSvgIcon,
  CheckCircleSvgIcon,
  MailboxSvgIcon,
  StarSvgIcon,
} from "@/components/icons/VillaIcons";

interface InboxModalProps {
  open: boolean;
  messages: UserInboxMessage[];
  loading: boolean;
  onClose: () => void;
  onMessagesChange: (next: UserInboxMessage[]) => void;
}

function formatDateTimeEs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function itemTypeLabel(msg: UserInboxMessage): string {
  if (msg.item_category) return msg.item_category;
  if (msg.item_type === "collection_evidence") return "Recolección";
  if (msg.item_type === "news_post") return "VillaNoticias";
  return "Reporte en mapa";
}

export function InboxModal({
  open,
  messages,
  loading,
  onClose,
  onMessagesChange,
}: InboxModalProps) {
  const { user, openAuthModal } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  if (!open) return null;

  const unreadCount = messages.filter((m) => !m.is_read).length;

  const handleMarkOneRead = async (msg: UserInboxMessage) => {
    if (msg.is_read || busyId) return;
    setBusyId(msg.id);
    try {
      const ok = await markInboxMessageRead(msg.id);
      if (ok) {
        onMessagesChange(
          messages.map((m) =>
            m.id === msg.id
              ? { ...m, is_read: true, read_at: new Date().toISOString() }
              : m
          )
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!user || unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      const ok = await markAllInboxMessagesRead(user.id);
      if (ok) {
        const now = new Date().toISOString();
        onMessagesChange(
          messages.map((m) => ({
            ...m,
            is_read: true,
            read_at: m.read_at ?? now,
          }))
        );
      }
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-inbox-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#0B1C38] to-[#142e59] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="user-inbox-modal-title"
              className="text-base font-extrabold flex items-center gap-2"
            >
              <MailboxSvgIcon className="w-4 h-4 text-[#18A878] shrink-0" />
              <span>Buzón de notificaciones</span>
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Aprobaciones con puntos ganados y motivos de revisión
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar buzón"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-sm font-bold cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Sub-bar with Mark all read */}
        {user && unreadCount > 0 && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] font-bold text-[#0B1C38]">
              {unreadCount} mensaje{unreadCount === 1 ? "" : "s"} sin leer
            </span>
            <button
              type="button"
              disabled={markingAll}
              onClick={() => void handleMarkAllRead()}
              className="rounded-full bg-white hover:bg-slate-100 border border-slate-200 text-[#12855F] px-3 py-1 text-[11px] font-extrabold transition cursor-pointer disabled:opacity-50"
            >
              {markingAll ? "Marcando..." : "✓ Marcar todo como leído"}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-4 space-y-2.5 overflow-y-auto flex-1">
          {!user ? (
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center space-y-3">
              <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200 text-[#0B1C38] mx-auto flex items-center justify-center">
                <MailboxSvgIcon className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-extrabold text-[#0B1C38]">
                  Inicia sesión para ver tu buzón
                </p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Aquí recibirás avisos cuando aprueben tus reportes o
                  recolecciones (con tus puntos ganados) o si alguna solicitud
                  requiere ajustes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openAuthModal();
                }}
                className="w-full rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2.5 text-xs font-extrabold cursor-pointer"
              >
                Ingresar o crear cuenta
              </button>
            </div>
          ) : loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <span className="w-6 h-6 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
              <span>Cargando mensajes del buzón...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-7 text-center space-y-2">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#12855F] mx-auto flex items-center justify-center">
                <CheckCircleSvgIcon className="w-5 h-5" />
              </div>
              <p className="text-xs font-extrabold text-[#0B1C38]">
                Tu buzón está al día
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed max-w-xs mx-auto">
                Cuando aprueben tus reportes o recolecciones (con los puntos
                sumados), o si un administrador rechaza una solicitud, verás el
                aviso aquí.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isApproved = msg.notification_type === "approved";

              return (
                <article
                  key={msg.id}
                  className={`rounded-2xl border p-3.5 space-y-2 transition ${
                    msg.is_read
                      ? "bg-white border-slate-200/90"
                      : isApproved
                        ? "bg-emerald-50/55 border-emerald-300 ring-1 ring-emerald-200/70"
                        : "bg-red-50/40 border-red-200 ring-1 ring-red-200/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!msg.is_read && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isApproved ? "bg-[#18A878]" : "bg-red-600"
                          }`}
                          aria-label="Sin leer"
                        />
                      )}

                      {isApproved ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878]/15 text-[#12855F] border border-[#18A878]/30 px-2 py-0.5 text-[10px] font-extrabold">
                          <CheckCircleSvgIcon className="w-3 h-3 shrink-0" />
                          <span>Aprobada</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 text-red-800 border border-red-200 px-2 py-0.5 text-[10px] font-extrabold">
                          <BanSvgIcon className="w-3 h-3 shrink-0" />
                          <span>Rechazada</span>
                        </span>
                      )}

                      {isApproved && msg.points_awarded > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878] text-white px-2 py-0.5 text-[10px] font-black shadow-xs">
                          <StarSvgIcon className="w-3 h-3 shrink-0" />
                          <span>+{msg.points_awarded} pts</span>
                        </span>
                      )}

                      {isApproved && msg.points_awarded === 0 && (
                        <span className="rounded-full bg-slate-100 text-slate-600 border border-slate-200 px-2 py-0.5 text-[10px] font-bold">
                          Sin puntos adicionales
                        </span>
                      )}

                      <span className="rounded-full bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 text-[10px] font-bold">
                        {itemTypeLabel(msg)}
                      </span>
                    </div>

                    <span className="text-[10px] text-slate-400 font-medium shrink-0">
                      {formatDateTimeEs(msg.created_at)}
                    </span>
                  </div>

                  <h3 className="text-xs font-extrabold text-[#0B1C38] leading-snug">
                    {msg.item_title}
                  </h3>

                  <div
                    className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                      isApproved
                        ? "bg-white border-emerald-200/80 text-emerald-950"
                        : "bg-white border-slate-200/90 text-slate-700"
                    }`}
                  >
                    <span
                      className={`block text-[10px] font-extrabold uppercase tracking-wide mb-0.5 ${
                        isApproved ? "text-[#12855F]" : "text-slate-400"
                      }`}
                    >
                      {isApproved ? "Confirmación" : "Motivo del [Admin]"}
                    </span>
                    {msg.reason}
                  </div>

                  <div className="flex items-center justify-end">
                    {msg.is_read ? (
                      <span className="text-[10px] font-bold text-slate-400">
                        ✓ Leído
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === msg.id}
                        onClick={() => void handleMarkOneRead(msg)}
                        className={`rounded-full disabled:opacity-50 text-white px-3 py-1 text-[10px] font-extrabold transition cursor-pointer ${
                          isApproved
                            ? "bg-[#18A878] hover:bg-[#12855F]"
                            : "bg-[#0B1C38] hover:bg-[#142e59]"
                        }`}
                      >
                        {busyId === msg.id
                          ? "Guardando..."
                          : "✓ Marcar como leído"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
