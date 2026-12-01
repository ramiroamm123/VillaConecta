"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { MegaphoneSvgIcon, SirenBeaconIcon } from "@/components/icons/VillaIcons";

interface LiveEventAlert {
  id: string;
  title: string;
  location: string | null;
  startsAt: string | null;
  isImportant: boolean;
}

interface NewEventRealtimeBannerProps {
  onGoToNoticias: () => void;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function NewEventRealtimeBanner({
  onGoToNoticias,
}: NewEventRealtimeBannerProps) {
  const [alert, setAlert] = useState<LiveEventAlert | null>(null);
  const shownIdsRef = useRef<Set<string>>(new Set());
  const hideTimerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setAlert(null);
  }, []);

  const showBanner = useCallback((item: LiveEventAlert) => {
    if (!item.id || shownIdsRef.current.has(item.id)) return;
    shownIdsRef.current.add(item.id);

    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
    }

    setAlert(item);
    hideTimerRef.current = window.setTimeout(() => {
      setAlert(null);
      hideTimerRef.current = null;
    }, 10000);
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel("villaconecta-new-event-banner")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "news_posts",
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row || row.status !== "approved") return;

          showBanner({
            id: String(row.id ?? ""),
            title: String(row.title ?? "Nuevo evento en Villa Carolina"),
            location: typeof row.location === "string" ? row.location : null,
            startsAt: typeof row.starts_at === "string" ? row.starts_at : null,
            isImportant: Boolean(row.is_important),
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "news_posts",
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          const oldRow = payload.old as Record<string, unknown> | undefined;
          if (!row || row.status !== "approved") return;

          // Trigger banner when a pending event gets approved live
          if (oldRow && oldRow.status === "approved") return;

          showBanner({
            id: String(row.id ?? ""),
            title: String(row.title ?? "Nuevo evento en Villa Carolina"),
            location: typeof row.location === "string" ? row.location : null,
            startsAt: typeof row.starts_at === "string" ? row.starts_at : null,
            isImportant: Boolean(row.is_important),
          });
        }
      )
      .subscribe();

    return () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
      }
      void supabase.removeChannel(channel);
    };
  }, [showBanner]);

  if (!alert) return null;

  const dateText = formatShortDate(alert.startsAt);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-3 rounded-2xl border px-3.5 py-3 shadow-md flex items-start justify-between gap-2.5 ${
        alert.isImportant
          ? "bg-gradient-to-r from-red-600 to-amber-500 border-amber-300 text-white"
          : "bg-[#0B1C38] border-[#18A878]/50 text-white"
      }`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="text-[10px] font-extrabold uppercase tracking-wide opacity-90 inline-flex items-center gap-1">
          {alert.isImportant ? (
            <>
              <SirenBeaconIcon className="w-3 h-3 shrink-0" />
              <span>Evento Importante publicado</span>
            </>
          ) : (
            <>
              <MegaphoneSvgIcon className="w-3 h-3 shrink-0" />
              <span>Nuevo evento en VillaNoticias</span>
            </>
          )}
        </div>
        <p className="text-xs font-extrabold leading-snug line-clamp-2">
          {alert.title}
        </p>
        {(dateText || alert.location) && (
          <p className="text-[11px] opacity-90 truncate">
            {[dateText, alert.location].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            dismiss();
            onGoToNoticias();
          }}
          className={`rounded-full px-2.5 py-1.5 text-[11px] font-extrabold transition cursor-pointer ${
            alert.isImportant
              ? "bg-white text-red-700 hover:bg-amber-50"
              : "bg-[#18A878] hover:bg-[#12855F] text-white"
          }`}
        >
          Ver
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Cerrar alerta de evento"
          className="w-6 h-6 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center justify-center cursor-pointer"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
