"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase, type NewsCategory, type NewsPost } from "@/lib/supabase";
import {
  CalendarSvgIcon,
  MapPinSvgIcon,
  NewspaperSvgIcon,
  SirenBeaconIcon,
} from "@/components/icons/VillaIcons";

const SEEN_IMPORTANT_EVENTS_KEY = "villaconecta_seen_important_events";

const CATEGORY_LABELS: Record<NewsCategory, string> = {
  apagon: "Apagón",
  movilidad: "Movilidad",
  parque: "Campaña Parque",
  general: "General",
};

interface ImportantEventModalProps {
  blocked: boolean;
  onGoToNoticias: () => void;
}

function normalizeCategory(value: unknown): NewsCategory {
  if (
    value === "apagon" ||
    value === "movilidad" ||
    value === "parque" ||
    value === "general"
  ) {
    return value;
  }
  return "general";
}

function normalizePost(row: Record<string, unknown>): NewsPost {
  return {
    id: String(row.id ?? ""),
    title: String(row.title ?? ""),
    description: typeof row.description === "string" ? row.description : null,
    category: normalizeCategory(row.category),
    location: typeof row.location === "string" ? row.location : null,
    image_url: typeof row.image_url === "string" ? row.image_url : null,
    starts_at: typeof row.starts_at === "string" ? row.starts_at : null,
    expires_at: typeof row.expires_at === "string" ? row.expires_at : null,
    status:
      row.status === "approved" ||
      row.status === "pending" ||
      row.status === "rejected"
        ? row.status
        : "pending",
    is_popup: Boolean(row.is_popup),
    is_important: Boolean(row.is_important),
    author_id: typeof row.author_id === "string" ? row.author_id : null,
    created_at:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
  };
}

function readSeenEventIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SEEN_IMPORTANT_EVENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function saveSeenEventId(eventId: string): void {
  if (typeof window === "undefined" || !eventId) return;
  try {
    const existing = readSeenEventIds();
    if (!existing.includes(eventId)) {
      window.localStorage.setItem(
        SEEN_IMPORTANT_EVENTS_KEY,
        JSON.stringify([...existing, eventId])
      );
    }
  } catch {
    // Ignore storage errors in private/restricted browser modes
  }
}

function isActiveOrUpcoming(post: NewsPost, nowMs: number): boolean {
  if (!post.expires_at) return true;
  const endMs = new Date(post.expires_at).getTime();
  if (Number.isNaN(endMs)) return true;
  return endMs > nowMs;
}

function isInProgress(post: NewsPost, nowMs: number): boolean {
  const startIso = post.starts_at ?? post.created_at;
  const startMs = new Date(startIso).getTime();
  if (Number.isNaN(startMs)) return true;
  return nowMs >= startMs && isActiveOrUpcoming(post, nowMs);
}

function formatDateTimeEs(iso: string | null | undefined): string {
  if (!iso) return "Por confirmar";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Por confirmar";
  return d.toLocaleString("es-CO", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function pickHighestPriorityEvent(
  events: NewsPost[],
  nowMs: number
): NewsPost | null {
  if (events.length === 0) return null;
  const sorted = [...events].sort((a, b) => {
    const aActive = isInProgress(a, nowMs) ? 0 : 1;
    const bActive = isInProgress(b, nowMs) ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;

    const aStart = new Date(a.starts_at ?? a.created_at).getTime() || 0;
    const bStart = new Date(b.starts_at ?? b.created_at).getTime() || 0;
    if (aActive === 1) return aStart - bStart; // Soonest upcoming first

    const aCreated = new Date(a.created_at).getTime() || 0;
    const bCreated = new Date(b.created_at).getTime() || 0;
    return bCreated - aCreated; // Most recently published active first
  });
  return sorted[0] ?? null;
}

export function ImportantEventModal({
  blocked,
  onGoToNoticias,
}: ImportantEventModalProps) {
  const [activeEvent, setActiveEvent] = useState<NewsPost | null>(null);
  const [isLiveEventNow, setIsLiveEventNow] = useState(false);
  const activeEventRef = useRef<NewsPost | null>(null);

  useEffect(() => {
    activeEventRef.current = activeEvent;
  }, [activeEvent]);

  const presentEventIfUnseen = useCallback((candidate: NewsPost) => {
    const nowMs = Date.now();
    if (
      !candidate.id ||
      candidate.status !== "approved" ||
      !candidate.is_important ||
      !isActiveOrUpcoming(candidate, nowMs)
    ) {
      return;
    }

    const seen = readSeenEventIds();
    if (seen.includes(candidate.id)) return;

    setIsLiveEventNow(isInProgress(candidate, nowMs));
    setActiveEvent(candidate);
  }, []);

  // 1. Initial load: fetch active/future approved events with is_important = true
  useEffect(() => {
    let active = true;

    const loadImportantEvents = async () => {
      const { data, error } = await supabase
        .from("news_posts")
        .select("*")
        .eq("status", "approved")
        .eq("is_important", true)
        .order("created_at", { ascending: false })
        .limit(20);

      if (!active || error || !Array.isArray(data)) return;

      const nowMs = Date.now();
      const seen = readSeenEventIds();

      const unseenCandidates = (data as Record<string, unknown>[])
        .map(normalizePost)
        .filter(
          (post) =>
            post.id &&
            post.is_important &&
            isActiveOrUpcoming(post, nowMs) &&
            !seen.includes(post.id)
        );

      const selected = pickHighestPriorityEvent(unseenCandidates, nowMs);
      if (selected) {
        setIsLiveEventNow(isInProgress(selected, nowMs));
        setActiveEvent(selected);
      }
    };

    void loadImportantEvents();
    return () => {
      active = false;
    };
  }, []);

  // 2. Supabase Realtime: pop up live when an Admin publishes or marks an event as important
  useEffect(() => {
    const channel = supabase
      .channel("villaconecta-important-events")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "news_posts",
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row) return;
          const post = normalizePost(row);
          if (post.status === "approved" && post.is_important) {
            presentEventIfUnseen(post);
          }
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
          if (!row) return;
          const post = normalizePost(row);

          if (post.status === "approved" && post.is_important) {
            presentEventIfUnseen(post);
          } else if (activeEventRef.current?.id === post.id) {
            setActiveEvent(null);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "news_posts",
        },
        (payload) => {
          const oldRow = payload.old as Record<string, unknown> | undefined;
          const deletedId = oldRow?.id ? String(oldRow.id) : null;
          if (deletedId && activeEventRef.current?.id === deletedId) {
            setActiveEvent(null);
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [presentEventIfUnseen]);

  const handleClose = useCallback(() => {
    if (activeEvent) {
      saveSeenEventId(activeEvent.id);
    }
    setActiveEvent(null);
  }, [activeEvent]);

  const handleViewInNoticias = useCallback(() => {
    if (activeEvent) {
      saveSeenEventId(activeEvent.id);
    }
    setActiveEvent(null);
    onGoToNoticias();
  }, [activeEvent, onGoToNoticias]);

  // Close on Escape when visible
  useEffect(() => {
    if (!activeEvent || blocked) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeEvent, blocked, handleClose]);

  // Wait quietly while PWA onboarding is settling/open so modals never overlap
  if (blocked || !activeEvent) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1C38]/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="important-event-modal-title"
      onClick={handleClose}
    >
      <div
        className="relative w-full max-w-md rounded-3xl bg-white border-2 border-amber-300/90 shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Eye-catching Red/Amber header */}
        <div className="bg-gradient-to-r from-red-600 via-red-600 to-amber-500 text-white px-5 pt-4 pb-4 pr-12 shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 border border-white/30 backdrop-blur-xs px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
              <SirenBeaconIcon className="w-3 h-3 shrink-0" />
              <span>Aviso Importante • Villa Carolina</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#0B1C38]/85 text-white px-2 py-0.5 text-[10px] font-bold">
              {isLiveEventNow ? (
                <span>● En curso</span>
              ) : (
                <>
                  <CalendarSvgIcon className="w-3 h-3 shrink-0" />
                  <span>Próximo</span>
                </>
              )}
            </span>
          </div>

          <h2
            id="important-event-modal-title"
            className="text-base sm:text-lg font-extrabold leading-snug"
          >
            {activeEvent.title}
          </h2>
        </div>

        {/* Close X button */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Cerrar aviso importante"
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center text-sm font-extrabold transition cursor-pointer"
        >
          ✕
        </button>

        {/* Scrollable event details */}
        <div className="p-5 space-y-3.5 overflow-y-auto">
          {/* Date/Time & Location summary card */}
          <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-3 space-y-1.5 text-xs">
            <div className="flex items-start gap-2 text-[#0B1C38]">
              <CalendarSvgIcon className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div className="leading-snug">
                <span className="font-extrabold">Fecha y hora: </span>
                <span className="font-semibold">
                  {formatDateTimeEs(
                    activeEvent.starts_at ?? activeEvent.created_at
                  )}
                </span>
                {activeEvent.expires_at && (
                  <span className="block text-[11px] text-amber-900 font-medium mt-0.5">
                    Finaliza: {formatDateTimeEs(activeEvent.expires_at)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-start gap-2 text-[#0B1C38]">
              <MapPinSvgIcon className="w-4 h-4 shrink-0 mt-0.5 text-[#12855F]" />
              <div className="leading-snug">
                <span className="font-extrabold">Lugar: </span>
                <span className="font-semibold">
                  {activeEvent.location?.trim() || "Villa Carolina, Barranquilla"}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <span className="inline-flex items-center rounded-full bg-white border border-amber-200 text-amber-950 px-2.5 py-0.5 text-[10px] font-bold">
                Categoría: {CATEGORY_LABELS[activeEvent.category]}
              </span>
            </div>
          </div>

          {/* Optional event photo */}
          {activeEvent.image_url && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeEvent.image_url}
                alt={`Imagen de ${activeEvent.title}`}
                className="w-full max-h-52 object-cover"
              />
            </div>
          )}

          {/* Full description */}
          {activeEvent.description && (
            <p className="text-xs sm:text-[13px] text-slate-700 leading-relaxed whitespace-pre-line">
              {activeEvent.description}
            </p>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row gap-2 shrink-0">
          <button
            type="button"
            onClick={handleViewInNoticias}
            className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] active:scale-[0.99] text-white py-3 px-4 text-xs font-extrabold shadow-xs transition cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <NewspaperSvgIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Ver en VillaNoticias</span>
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-[#0B1C38] py-3 px-4 text-xs font-bold transition cursor-pointer"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}
