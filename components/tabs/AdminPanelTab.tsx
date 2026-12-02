"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  supabase,
  type NewsCategory,
  type NewsPost,
} from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { UserAvatar } from "@/components/UserAvatar";
import {
  COLLECTION_REWARD_POINTS,
  awardCollectionPointsIfNeeded,
  awardReportPointsIfNeeded,
  isVideoEvidenceUrl,
  normalizeMapReport,
  resolveReportPinVisual,
  updateMapReportCollection,
  type MapReport,
} from "@/lib/mapReports";
import {
  sendApprovalInboxMessage,
  sendRejectionInboxMessage,
  type InboxItemType,
} from "@/lib/inboxMessages";
import { RejectReasonModal } from "@/components/modals/RejectReasonModal";
import {
  CheckCircleSvgIcon,
  DebrisBricksIcon,
  MapPinSvgIcon,
  NewspaperSvgIcon,
  ShieldRankSvgIcon,
  StarSvgIcon,
  StreetLampIcon,
  TrashBinLidIcon,
  TrashBinRecycleIcon,
} from "@/components/icons/VillaIcons";

type AdminFilter = "todas" | "mapa" | "recolecciones" | "noticias";

const STORAGE_BUCKET = "villaconecta-media";

const NEWS_CATEGORY_LABELS: Record<NewsCategory, string> = {
  apagon: "Apagón",
  movilidad: "Movilidad",
  parque: "Campaña Parque",
  general: "General",
};

function extractStoragePathFromUrl(
  imageUrl: string | null | undefined
): string | null {
  if (!imageUrl) return null;
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const idx = imageUrl.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = imageUrl.slice(idx + marker.length).split("?")[0];
  if (!rawPath) return null;
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

function formatDateTimeEs(iso: string | null | undefined): string {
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

interface PendingRejectTarget {
  itemType: InboxItemType;
  itemId: string;
  itemTitle: string;
  itemCategory: string;
  authorId: string | null;
  report?: MapReport;
  newsPost?: NewsPost;
}

interface AdminPanelTabProps {
  onPendingCountChange?: (count: number) => void;
}

export function AdminPanelTab({
  onPendingCountChange,
}: AdminPanelTabProps = {}) {
  const { user, profile, session, refreshProfile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [filter, setFilter] = useState<AdminFilter>("todas");
  const [loading, setLoading] = useState(true);
  const [pendingMapReports, setPendingMapReports] = useState<MapReport[]>([]);
  const [pendingCollections, setPendingCollections] = useState<MapReport[]>([]);
  const [pendingNews, setPendingNews] = useState<NewsPost[]>([]);
  const [authorProfiles, setAuthorProfiles] = useState<
    Record<string, { full_name: string; avatar_url: string | null; role: string }>
  >({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] =
    useState<PendingRejectTarget | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  const loadPendingItems = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [reportsRes, newsRes] = await Promise.all([
        supabase
          .from("map_reports")
          .select("*")
          .in("status", ["pending_review", "approved"])
          .order("created_at", { ascending: false }),
        supabase
          .from("news_posts")
          .select("*")
          .eq("status", "pending")
          .order("created_at", { ascending: false }),
      ]);

      const normalizedReports = (reportsRes.data ?? []).map((r) =>
        normalizeMapReport(r as Record<string, unknown>)
      );

      const mapPending = normalizedReports.filter(
        (r) => r.status === "pending_review"
      );
      const collectionPending = normalizedReports.filter(
        (r) =>
          r.status === "approved" &&
          Boolean(r.resolved_image_url) &&
          r.collection_status !== "rejected"
      );
      const newsPending = (newsRes.data ?? []) as NewsPost[];

      setPendingMapReports(mapPending);
      setPendingCollections(collectionPending);
      setPendingNews(newsPending);

      const totalCount =
        mapPending.length + collectionPending.length + newsPending.length;
      onPendingCountChange?.(totalCount);

      // Load author display names in a single query
      const authorIds = Array.from(
        new Set(
          [
            ...mapPending.map((r) => r.author_id),
            ...collectionPending.map((r) => r.collected_by_user_id),
            ...collectionPending.map((r) => r.author_id),
            ...newsPending.map((n) => n.author_id),
          ].filter((id): id is string => Boolean(id))
        )
      );

      if (authorIds.length > 0) {
        const { data: profilesData } = await supabase
          .from("profiles")
          .select("*")
          .in("id", authorIds);

        const nextProfiles: Record<
          string,
          { full_name: string; avatar_url: string | null; role: string }
        > = {};
        for (const row of (profilesData ?? []) as Record<string, unknown>[]) {
          const id = String(row.id ?? "");
          if (id) {
            nextProfiles[id] = {
              full_name:
                typeof row.full_name === "string" && row.full_name.trim()
                  ? row.full_name.trim()
                  : "Vecino",
              avatar_url:
                typeof row.avatar_url === "string" ? row.avatar_url : null,
              role: typeof row.role === "string" ? row.role : "neighbor",
            };
          }
        }
        setAuthorProfiles(nextProfiles);
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin, onPendingCountChange]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPendingItems();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPendingItems]);

  const totalPending =
    pendingMapReports.length + pendingCollections.length + pendingNews.length;

  const counts = useMemo(
    () => ({
      todas: totalPending,
      mapa: pendingMapReports.length,
      recolecciones: pendingCollections.length,
      noticias: pendingNews.length,
    }),
    [
      totalPending,
      pendingMapReports.length,
      pendingCollections.length,
      pendingNews.length,
    ]
  );

  // Approve pending map report (+50 pts to author)
  const handleApproveMapReport = async (report: MapReport) => {
    if (!isAdmin) return;
    setBusyKey(`map-${report.id}`);
    try {
      const { error } = await supabase
        .from("map_reports")
        .update({ status: "approved" })
        .eq("id", report.id);
      if (error) {
        showToast(`Error al aprobar reporte: ${error.message}`);
        return;
      }
      await awardReportPointsIfNeeded(
        report.id,
        report.author_id,
        report.points_awarded
      );
      const visual = resolveReportPinVisual(report);
      await sendApprovalInboxMessage({
        userId: report.author_id,
        itemType: "map_report",
        itemId: report.id,
        itemTitle: report.title,
        itemCategory: visual.label,
        message:
          "Tu reporte en el mapa fue aprobado por el administrador y ya está activo en Villa Carolina (+50 pts).",
        pointsAwarded: 50,
      });
      void refreshProfile();
      showToast("Reporte aprobado en el mapa (+50 pts al vecino).");
      await loadPendingItems();
    } finally {
      setBusyKey(null);
    }
  };

  // Approve pending collection evidence -> Resolved (+100 pts if collected_by_type === 'self')
  const handleApproveCollection = async (report: MapReport) => {
    if (!isAdmin) return;
    setBusyKey(`col-${report.id}`);
    try {
      const isWasteReport = report.report_type !== "light_outage";
      const { error, collectionPointsAwardedByTrigger } =
        await updateMapReportCollection({
          reportId: report.id,
          resolvedConfirmationsCount: Math.max(
            2,
            report.resolved_confirmations_count
          ),
          ...(isWasteReport ? { collectionStatus: "approved" } : {}),
          markResolved: true,
        });

      if (error) {
        showToast(`Error al aprobar recolección: ${error.message}`);
        return;
      }

      let pointsCredited = false;
      if (isWasteReport) {
        pointsCredited = await awardCollectionPointsIfNeeded({
          reportId: report.id,
          collectedByType: report.collected_by_type,
          collectorUserId: report.collected_by_user_id,
          alreadyAwardedByTrigger: collectionPointsAwardedByTrigger,
        });
        const isSelfCollection = report.collected_by_type === "self";
        await sendApprovalInboxMessage({
          userId: report.collected_by_user_id ?? report.author_id,
          itemType: "collection_evidence",
          itemId: report.id,
          itemTitle: report.title,
          itemCategory: "Recolección aprobada",
          message: isSelfCollection
            ? `¡Gracias por cuidar Villa Carolina! Tu recolección ("La recogí yo") fue aprobada y el punto pasó a estado Resuelto (+${COLLECTION_REWARD_POINTS} pts).`
            : 'Tu evidencia de recolección ("La recogió alguien más") fue aprobada y el punto pasó a estado Resuelto (sin puntos adicionales de recolección).',
          pointsAwarded: isSelfCollection ? COLLECTION_REWARD_POINTS : 0,
        });
        if (pointsCredited) {
          void refreshProfile();
        }
      }

      showToast(
        pointsCredited
          ? `¡Recolección aprobada! Pasó a Resuelto (+${COLLECTION_REWARD_POINTS} pts al vecino).`
          : "Evidencia aprobada. El punto pasó a estado Resuelto."
      );
      await loadPendingItems();
    } finally {
      setBusyKey(null);
    }
  };

  // Approve pending news post (+ trigger push notification)
  const handleApproveNews = async (post: NewsPost) => {
    if (!isAdmin) return;
    setBusyKey(`news-${post.id}`);
    try {
      const { error } = await supabase
        .from("news_posts")
        .update({ status: "approved" })
        .eq("id", post.id);

      if (error) {
        showToast(`Error al aprobar noticia: ${error.message}`);
        return;
      }

      if (session?.access_token) {
        void fetch("/api/notifications/new-event", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            id: post.id,
            title: post.title,
            description: post.description,
            location: post.location,
            startsAt: post.starts_at,
            isImportant: Boolean(post.is_important),
          }),
        }).catch(() => undefined);
      }

      await sendApprovalInboxMessage({
        userId: post.author_id ?? null,
        itemType: "news_post",
        itemId: post.id,
        itemTitle: post.title,
        itemCategory: `VillaNoticias · ${NEWS_CATEGORY_LABELS[post.category]}`,
        message:
          "Tu publicación fue aprobada y ya es visible para toda la comunidad en VillaNoticias.",
        pointsAwarded: 0,
      });

      showToast("Publicación aprobada y difundida en VillaNoticias.");
      await loadPendingItems();
    } finally {
      setBusyKey(null);
    }
  };

  // Confirm rejection with mandatory explanatory message -> store in author's inbox
  const handleConfirmReject = async (reason: string) => {
    if (!isAdmin || !rejectTarget) return;
    setRejectBusy(true);
    try {
      if (rejectTarget.itemType === "map_report" && rejectTarget.report) {
        const { error } = await supabase
          .from("map_reports")
          .update({ status: "rejected" })
          .eq("id", rejectTarget.report.id);
        if (error) {
          showToast(`No se pudo rechazar el reporte: ${error.message}`);
          return;
        }
      } else if (
        rejectTarget.itemType === "collection_evidence" &&
        rejectTarget.report
      ) {
        const oldEvidencePath = extractStoragePathFromUrl(
          rejectTarget.report.resolved_image_url
        );
        const { error } = await updateMapReportCollection({
          reportId: rejectTarget.report.id,
          resolvedImageUrl: null,
          resolvedConfirmationsCount: 0,
          collectedByType: null,
          collectedByUserId: null,
          collectionStatus: "rejected",
          markResolved: false,
        });
        if (error) {
          showToast(`No se pudo rechazar la evidencia: ${error.message}`);
          return;
        }
        await supabase
          .from("map_report_votes")
          .delete()
          .eq("report_id", rejectTarget.report.id)
          .eq("vote_type", "confirm_resolved");
        if (oldEvidencePath) {
          await supabase.storage
            .from(STORAGE_BUCKET)
            .remove([oldEvidencePath])
            .catch(() => undefined);
        }
      } else if (
        rejectTarget.itemType === "news_post" &&
        rejectTarget.newsPost
      ) {
        const { error } = await supabase
          .from("news_posts")
          .update({ status: "rejected" })
          .eq("id", rejectTarget.newsPost.id);
        if (error) {
          showToast(`No se pudo rechazar la noticia: ${error.message}`);
          return;
        }
      }

      const inboxRes = await sendRejectionInboxMessage({
        userId: rejectTarget.authorId,
        itemType: rejectTarget.itemType,
        itemId: rejectTarget.itemId,
        itemTitle: rejectTarget.itemTitle,
        itemCategory: rejectTarget.itemCategory,
        reason,
        rejectedBy: user?.id ?? null,
      });

      setRejectTarget(null);
      showToast(
        inboxRes.ok
          ? "Solicitud rechazada y motivo enviado al buzón del vecino."
          : "Solicitud rechazada (recuerda ejecutar la migración de buzón en Supabase)."
      );
      await loadPendingItems();
    } finally {
      setRejectBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <section className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-2">
        <p className="text-sm font-extrabold text-[#0B1C38]">
          Acceso exclusivo para administradores
        </p>
        <p className="text-xs text-slate-500">
          Esta sección solo está disponible para cuentas con rol [Admin].
        </p>
      </section>
    );
  }

  const showMap = filter === "todas" || filter === "mapa";
  const showCollections = filter === "todas" || filter === "recolecciones";
  const showNews = filter === "todas" || filter === "noticias";

  const visibleCount =
    (showMap ? pendingMapReports.length : 0) +
    (showCollections ? pendingCollections.length : 0) +
    (showNews ? pendingNews.length : 0);

  return (
    <section className="space-y-3 pb-4">
      {toast && (
        <div
          role="status"
          className="rounded-2xl bg-[#0B1C38] text-white px-4 py-2.5 text-xs font-semibold shadow-md"
        >
          ✓ {toast}
        </div>
      )}

      {/* Admin Header Card */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0B1C38] via-[#132d57] to-[#12855F] text-white p-4 shadow-md space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 border border-white/25 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider">
              <ShieldRankSvgIcon className="w-3 h-3 shrink-0" />
              <span>Panel [Admin] · Moderación</span>
            </span>
            <h1 className="text-base font-extrabold mt-1.5 leading-snug">
              Solicitudes pendientes de revisión
            </h1>
            <p className="text-[11px] text-slate-200 mt-0.5">
              Aprueba o rechaza reportes de mapa, recolecciones y noticias con
              aviso directo al buzón del vecino.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPendingItems()}
            className="shrink-0 rounded-full bg-white/15 hover:bg-white/25 text-white px-3 py-1.5 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
          >
            {loading ? "..." : "↻ Actualizar"}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-white/10 border border-white/15 px-3 py-2 text-center">
            <div className="text-base font-black leading-none">
              {pendingMapReports.length}
            </div>
            <div className="text-[10px] text-slate-200 font-semibold mt-1">
              Pines mapa
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/15 px-3 py-2 text-center">
            <div className="text-base font-black leading-none">
              {pendingCollections.length}
            </div>
            <div className="text-[10px] text-slate-200 font-semibold mt-1">
              Recolecciones
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/15 px-3 py-2 text-center">
            <div className="text-base font-black leading-none">
              {pendingNews.length}
            </div>
            <div className="text-[10px] text-slate-200 font-semibold mt-1">
              Noticias
            </div>
          </div>
        </div>
      </div>

      {/* Filter pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: "todas", label: `Todas (${counts.todas})` },
            { id: "mapa", label: `Mapa (${counts.mapa})` },
            {
              id: "recolecciones",
              label: `Recolecciones (${counts.recolecciones})`,
            },
            { id: "noticias", label: `Noticias (${counts.noticias})` },
          ] as { id: AdminFilter; label: string }[]
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-bold border whitespace-nowrap shrink-0 transition cursor-pointer ${
                active
                  ? "bg-[#0B1C38] text-white border-[#0B1C38]"
                  : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Loading */}
      {loading && (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
          <span className="w-6 h-6 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
          <span>Cargando solicitudes pendientes...</span>
        </div>
      )}

      {/* Empty state */}
      {!loading && visibleCount === 0 && (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#12855F] mx-auto flex items-center justify-center">
            <CheckCircleSvgIcon className="w-5 h-5" />
          </div>
          <p className="text-xs font-extrabold text-[#0B1C38]">
            No hay solicitudes pendientes en esta vista
          </p>
          <p className="text-[11px] text-slate-500">
            Todo el barrio está revisado y al día.
          </p>
        </div>
      )}

      {/* 1. PENDING MAP REPORTS */}
      {!loading && showMap && pendingMapReports.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 px-1">
            Reportes de mapa en revisión ({pendingMapReports.length})
          </h2>
          {pendingMapReports.map((rep) => {
            const visual = resolveReportPinVisual(rep);
            const busy = busyKey === `map-${rep.id}`;
            const authorProf = rep.author_id
              ? authorProfiles[rep.author_id]
              : undefined;
            const authorLabel = authorProf?.full_name ?? "Vecino";

            return (
              <article
                key={rep.id}
                className="rounded-3xl bg-white border border-amber-200 shadow-xs p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${visual.chipBgClass} ${visual.chipBorderClass} ${visual.chipTextClass}`}
                    >
                      {visual.variant === "light_outage" ? (
                        <StreetLampIcon className="w-4 h-4" />
                      ) : visual.variant === "debris_alert" ? (
                        <DebrisBricksIcon className="w-4 h-4" />
                      ) : visual.variant === "bin_recyclable" ? (
                        <TrashBinRecycleIcon className="w-4 h-4" />
                      ) : (
                        <TrashBinLidIcon className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${visual.badgeClass}`}
                        >
                          {visual.label}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {formatDateTimeEs(rep.created_at)}
                        </span>
                      </div>
                      <h3 className="text-sm font-extrabold text-[#0B1C38] mt-1 leading-snug">
                        {rep.title}
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 mt-1">
                        <UserAvatar
                          avatarUrl={authorProf?.avatar_url}
                          name={authorLabel}
                          size="xs"
                          isAdmin={authorProf?.role === "admin"}
                        />
                        <span>
                          Por <strong className="text-[#0B1C38]">{authorLabel}</strong>{" "}
                          ·{" "}
                          <span className="font-mono text-[10px]">
                            {rep.lat.toFixed(5)}, {rep.lng.toFixed(5)}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {rep.description && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {rep.description}
                  </p>
                )}

                {rep.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={rep.image_url}
                    alt={rep.title}
                    className="w-full max-h-48 object-cover rounded-2xl border border-slate-200 bg-slate-50"
                  />
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveMapReport(rep)}
                    className="rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                  >
                    {busy ? "Guardando..." : "✓ Aprobar (+50 pts)"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setRejectTarget({
                        itemType: "map_report",
                        itemId: rep.id,
                        itemTitle: rep.title,
                        itemCategory: visual.label,
                        authorId: rep.author_id,
                        report: rep,
                      })
                    }
                    className="rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                  >
                    ✕ Rechazar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 2. PENDING COLLECTION EVIDENCES ("Ya está recogida") */}
      {!loading && showCollections && pendingCollections.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 px-1">
            Evidencias de recolección / solución ({pendingCollections.length})
          </h2>
          {pendingCollections.map((rep) => {
            const visual = resolveReportPinVisual(rep);
            const busy = busyKey === `col-${rep.id}`;
            const collectorId = rep.collected_by_user_id ?? rep.author_id;
            const collectorProf = collectorId
              ? authorProfiles[collectorId]
              : undefined;
            const collectorLabel = collectorProf?.full_name ?? "Vecino";

            return (
              <article
                key={`col-${rep.id}`}
                className="rounded-3xl bg-white border border-emerald-200 shadow-xs p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-300 text-[#12855F] px-2.5 py-0.5 text-[10px] font-extrabold">
                        <CheckCircleSvgIcon className="w-3 h-3 shrink-0" />
                        <span>
                          {rep.report_type === "light_outage"
                            ? "Solución alumbrado"
                            : "Ya está recogida"}
                        </span>
                      </span>
                      {rep.collected_by_type === "self" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878]/15 text-[#12855F] px-2 py-0.5 text-[10px] font-extrabold">
                          <StarSvgIcon className="w-3 h-3 shrink-0" />
                          <span>
                            La recogí yo (+{COLLECTION_REWARD_POINTS} pts)
                          </span>
                        </span>
                      )}
                      {rep.collected_by_type === "other" && (
                        <span className="rounded-full bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 text-[10px] font-bold">
                          La recogió alguien más
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-extrabold text-[#0B1C38] mt-1 leading-snug">
                      {rep.title}
                    </h3>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                      <UserAvatar
                        avatarUrl={collectorProf?.avatar_url}
                        name={collectorLabel}
                        size="xs"
                        isAdmin={collectorProf?.role === "admin"}
                      />
                      <MapPinSvgIcon className="w-3 h-3 shrink-0 text-[#12855F]" />
                      <span>
                        Evidencia por <strong className="text-[#0B1C38]">{collectorLabel}</strong>{" "}
                        · {visual.label}
                      </span>
                    </div>
                  </div>
                </div>

                {rep.resolved_image_url &&
                  (isVideoEvidenceUrl(rep.resolved_image_url) ? (
                    <video
                      src={rep.resolved_image_url}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-56 object-contain rounded-2xl border border-emerald-200 bg-black"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={rep.resolved_image_url}
                      alt={`Evidencia de ${rep.title}`}
                      className="w-full max-h-48 object-cover rounded-2xl border border-emerald-200 bg-emerald-50/40"
                    />
                  ))}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveCollection(rep)}
                    className="rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                  >
                    {busy ? "Guardando..." : "✓ Aprobar y resolver"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setRejectTarget({
                        itemType: "collection_evidence",
                        itemId: rep.id,
                        itemTitle: rep.title,
                        itemCategory: "Evidencia de recolección",
                        authorId: rep.collected_by_user_id ?? rep.author_id,
                        report: rep,
                      })
                    }
                    className="rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                  >
                    ✕ Rechazar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 3. PENDING VILLANOTICIAS */}
      {!loading && showNews && pendingNews.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 px-1">
            Noticias y eventos pendientes ({pendingNews.length})
          </h2>
          {pendingNews.map((post) => {
            const busy = busyKey === `news-${post.id}`;
            const authorProf = post.author_id
              ? authorProfiles[post.author_id]
              : undefined;
            const authorLabel = authorProf?.full_name ?? "Vecino";

            return (
              <article
                key={post.id}
                className="rounded-3xl bg-white border border-sky-200 shadow-xs p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 text-[#0B1C38] flex items-center justify-center shrink-0">
                    <NewspaperSvgIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="rounded-full bg-sky-50 border border-sky-200 text-sky-900 px-2 py-0.5 text-[10px] font-bold">
                        VillaNoticias · {NEWS_CATEGORY_LABELS[post.category]}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {formatDateTimeEs(post.created_at)}
                      </span>
                    </div>
                    <h3 className="text-sm font-extrabold text-[#0B1C38] mt-1 leading-snug">
                      {post.title}
                    </h3>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                      <UserAvatar
                        avatarUrl={authorProf?.avatar_url}
                        name={authorLabel}
                        size="xs"
                        isAdmin={authorProf?.role === "admin"}
                      />
                      <span>
                        Enviado por{" "}
                        <strong className="text-[#0B1C38]">{authorLabel}</strong>
                        {post.location ? ` · ${post.location}` : ""}
                      </span>
                    </div>
                  </div>
                </div>

                {post.description && (
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                    {post.description}
                  </p>
                )}

                {post.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={post.image_url}
                    alt={post.title}
                    className="w-full max-h-48 object-cover rounded-2xl border border-slate-200 bg-slate-50"
                  />
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveNews(post)}
                    className="rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                  >
                    {busy ? "Guardando..." : "✓ Aprobar y publicar"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setRejectTarget({
                        itemType: "news_post",
                        itemId: post.id,
                        itemTitle: post.title,
                        itemCategory: `VillaNoticias · ${NEWS_CATEGORY_LABELS[post.category]}`,
                        authorId: post.author_id ?? null,
                        newsPost: post,
                      })
                    }
                    className="rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                  >
                    ✕ Rechazar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Mandatory rejection reason modal */}
      <RejectReasonModal
        open={Boolean(rejectTarget)}
        itemType={rejectTarget?.itemType ?? "map_report"}
        itemTitle={rejectTarget?.itemTitle ?? ""}
        itemCategory={rejectTarget?.itemCategory}
        busy={rejectBusy}
        onCancel={() => setRejectTarget(null)}
        onConfirm={handleConfirmReject}
      />
    </section>
  );
}
