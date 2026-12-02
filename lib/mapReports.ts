import { supabase } from "@/lib/supabase";
import { getNeighborRank } from "@/lib/gamification";

export type MapMode = "alumbrado" | "residuos";
export type MapReportType = "light_outage" | "trash_can" | "debris_trash";
export type MapReportStatus =
  | "pending_review"
  | "approved"
  | "resolved"
  | "rejected";
export type MapVoteType = "like" | "dislike" | "affect" | "confirm_resolved";
export type CollectedByType = "self" | "other";
export type CollectionValidationStatus =
  | "none"
  | "pending_approval"
  | "approved"
  | "rejected";

export const COLLECTION_REWARD_POINTS = 100;
export const MAX_COLLECTION_VIDEO_MB = 20;

export function isVideoEvidenceUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const clean = url.split(/[?#]/)[0].toLowerCase();
  return (
    /\.(mp4|webm|mov|m4v|3gp|ogv|ogg)$/i.test(clean) ||
    clean.includes("collection-video")
  );
}

export interface MapReport {
  id: string;
  map_type: string;
  report_kind: MapReportType;
  /** Alias kept for UI compatibility across components */
  report_type: MapReportType;
  title: string;
  description: string | null;
  waste_type: string | null;
  lat: number;
  lng: number;
  image_url: string | null;
  status: MapReportStatus;
  author_id: string | null;
  affects_count: number;
  support_count: number;
  likes_count: number;
  dislikes_count: number;
  points_awarded?: boolean;
  resolved_image_url: string | null;
  resolved_confirmations_count: number;
  resolved_at: string | null;
  collected_by_type: CollectedByType | null;
  collected_by_user_id: string | null;
  collection_status: CollectionValidationStatus;
  collection_points_awarded: boolean;
  created_at: string;
}

export interface MapReportVote {
  id: string;
  report_id: string;
  user_id: string;
  vote_type: MapVoteType;
  created_at?: string;
}

export interface ReportAggregates {
  likes: number;
  dislikes: number;
  affects: number;
  confirmResolved: number;
  userReviewVote: "like" | "dislike" | null;
  userAffected: boolean;
  userConfirmedResolved: boolean;
}

export const VILLA_CAROLINA_CENTER: [number, number] = [11.0218, -74.8143];

export const LIKES_TO_APPROVE = 3;
export const CONFIRMATIONS_TO_RESOLVE = 2;

export const WASTE_TYPES = [
  "Reciclable",
  "Orgánico / Desechos",
  "Ordinario",
  "Escombros / Voluminosos",
  "Mixto",
] as const;

export function normalizeReportType(
  rawKind: unknown,
  rawMapType?: unknown
): MapReportType {
  const kind = String(rawKind ?? "").toLowerCase();
  if (
    kind === "light_outage" ||
    kind === "no_light" ||
    kind === "sin_luz" ||
    kind === "falta_luz" ||
    kind === "lighting" ||
    kind === "alumbrado" ||
    kind === "dark"
  ) {
    return "light_outage";
  }
  if (
    kind === "trash_can" ||
    kind === "trash_bin" ||
    kind === "bin" ||
    kind === "caneca" ||
    kind === "bote" ||
    kind === "nuevo_bote"
  ) {
    return "trash_can";
  }
  if (
    kind === "debris_trash" ||
    kind === "debris" ||
    kind === "escombros" ||
    kind === "basura" ||
    kind === "trash" ||
    kind === "waste"
  ) {
    return "debris_trash";
  }

  const mapType = String(rawMapType ?? "").toLowerCase();
  if (mapType === "lighting" || mapType === "alumbrado") {
    return "light_outage";
  }
  return "debris_trash";
}

export function normalizeReportStatus(raw: unknown): MapReportStatus {
  const val = String(raw ?? "").toLowerCase();
  if (val === "approved") return "approved";
  if (val === "resolved") return "resolved";
  if (val === "rejected") return "rejected";
  return "pending_review";
}

export function normalizeMapReport(row: Record<string, unknown>): MapReport {
  const latRaw = row.lat ?? row.latitude ?? VILLA_CAROLINA_CENTER[0];
  const lngRaw = row.lng ?? row.longitude ?? VILLA_CAROLINA_CENTER[1];

  const reportKind = normalizeReportType(
    row.report_kind ?? row.report_type ?? row.type ?? row.category,
    row.map_type
  );

  const affectsCount = Number(row.affects_count ?? 0) || 0;
  const supportCount = Number(row.support_count ?? 0) || 0;
  const syncedSupport = Math.max(affectsCount, supportCount);

  return {
    id: String(row.id ?? ""),
    map_type:
      typeof row.map_type === "string"
        ? row.map_type
        : reportKind === "light_outage"
          ? "lighting"
          : "waste",
    report_kind: reportKind,
    report_type: reportKind,
    title: String(row.title ?? "Reporte vecinal"),
    description:
      typeof row.description === "string"
        ? row.description
        : typeof row.details === "string"
          ? row.details
          : null,
    waste_type: typeof row.waste_type === "string" ? row.waste_type : null,
    lat: Number(latRaw),
    lng: Number(lngRaw),
    image_url:
      typeof row.image_url === "string"
        ? row.image_url
        : typeof row.photo_url === "string"
          ? row.photo_url
          : null,
    status: normalizeReportStatus(row.status),
    author_id:
      typeof row.author_id === "string"
        ? row.author_id
        : typeof row.user_id === "string"
          ? row.user_id
          : null,
    affects_count: syncedSupport,
    support_count: syncedSupport,
    likes_count: Number(row.likes_count ?? 0) || 0,
    dislikes_count: Number(row.dislikes_count ?? 0) || 0,
    points_awarded: Boolean(row.points_awarded),
    resolved_image_url:
      typeof row.resolved_image_url === "string"
        ? row.resolved_image_url
        : typeof row.resolution_image_url === "string"
          ? row.resolution_image_url
          : null,
    resolved_confirmations_count:
      Number(
        row.resolved_confirmations_count ?? row.resolution_confirmations ?? 0
      ) || 0,
    resolved_at: typeof row.resolved_at === "string" ? row.resolved_at : null,
    collected_by_type:
      row.collected_by_type === "self" || row.collected_by_type === "other"
        ? row.collected_by_type
        : null,
    collected_by_user_id:
      typeof row.collected_by_user_id === "string"
        ? row.collected_by_user_id
        : null,
    collection_status:
      row.collection_status === "pending_approval" ||
      row.collection_status === "approved" ||
      row.collection_status === "rejected"
        ? row.collection_status
        : "none",
    collection_points_awarded: Boolean(row.collection_points_awarded),
    created_at:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
  };
}

export function normalizeVote(
  row: Record<string, unknown>
): MapReportVote | null {
  const reportId = String(row.report_id ?? "");
  const userId = String(row.user_id ?? "");
  const rawType = String(row.vote_type ?? row.type ?? "").toLowerCase();

  let voteType: MapVoteType | null = null;
  if (rawType === "like") voteType = "like";
  else if (rawType === "dislike") voteType = "dislike";
  else if (rawType === "affect" || rawType === "support") voteType = "affect";
  else if (
    rawType === "confirm_resolved" ||
    rawType === "resolved" ||
    rawType === "resolve"
  ) {
    voteType = "confirm_resolved";
  }

  if (!reportId || !userId || !voteType) return null;

  return {
    id: String(row.id ?? `${reportId}-${userId}-${voteType}`),
    report_id: reportId,
    user_id: userId,
    vote_type: voteType,
    created_at: typeof row.created_at === "string" ? row.created_at : undefined,
  };
}

export function computeAggregates(
  report: MapReport,
  votes: MapReportVote[],
  currentUserId: string | null
): ReportAggregates {
  const rel = votes.filter((v) => v.report_id === report.id);
  let likes = 0;
  let dislikes = 0;
  let affectVotes = 0;
  let confirmVotes = 0;
  let userReviewVote: "like" | "dislike" | null = null;
  let userAffected = false;
  let userConfirmedResolved = false;

  for (const v of rel) {
    if (v.vote_type === "like") {
      likes += 1;
      if (currentUserId && v.user_id === currentUserId) userReviewVote = "like";
    } else if (v.vote_type === "dislike") {
      dislikes += 1;
      if (currentUserId && v.user_id === currentUserId)
        userReviewVote = "dislike";
    } else if (v.vote_type === "affect") {
      affectVotes += 1;
      if (currentUserId && v.user_id === currentUserId) userAffected = true;
    } else if (v.vote_type === "confirm_resolved") {
      confirmVotes += 1;
      if (currentUserId && v.user_id === currentUserId)
        userConfirmedResolved = true;
    }
  }

  const dbSupports = Math.max(report.affects_count, report.support_count);

  return {
    likes: Math.max(report.likes_count, likes),
    dislikes: Math.max(report.dislikes_count, dislikes),
    affects: Math.max(dbSupports, affectVotes),
    confirmResolved: Math.max(
      report.resolved_confirmations_count,
      confirmVotes
    ),
    userReviewVote,
    userAffected,
    userConfirmedResolved,
  };
}

export function belongsToMode(type: MapReportType, mode: MapMode): boolean {
  if (mode === "alumbrado") return type === "light_outage";
  return type === "trash_can" || type === "debris_trash";
}

interface InsertMapReportInput {
  reportKind: MapReportType;
  title: string;
  description: string | null;
  wasteType: string | null;
  lat: number;
  lng: number;
  imageUrl: string;
  status: "pending_review" | "approved";
  authorId: string;
}

/**
 * Inserts into public.map_reports using the canonical report_kind values:
 * 'light_outage' | 'trash_can' | 'debris_trash'.
 */
export async function insertMapReportRecord(input: InsertMapReportInput) {
  const mapTypeCandidates =
    input.reportKind === "light_outage"
      ? ["lighting", "alumbrado"]
      : ["waste", "residuos", "basuras"];

  let lastError: { message: string; code?: string } | null = null;

  for (const mapType of mapTypeCandidates) {
    const { data, error } = await supabase
      .from("map_reports")
      .insert({
        map_type: mapType,
        report_kind: input.reportKind,
        title: input.title,
        description: input.description,
        waste_type: input.wasteType,
        lat: input.lat,
        lng: input.lng,
        image_url: input.imageUrl,
        status: input.status,
        author_id: input.authorId,
        affects_count: 1,
        support_count: 1,
        likes_count: 0,
        dislikes_count: 0,
        resolved_confirmations_count: 0,
      })
      .select("*")
      .maybeSingle();

    if (!error) {
      const row = (data ?? null) as Record<string, unknown> | null;
      return {
        error: null,
        id: typeof row?.id === "string" ? row.id : null,
        pointsAwarded: Boolean(row?.points_awarded),
      };
    }

    lastError = error;

    // Only retry alternate map_type literal if Postgres rejected map_type CHECK constraint (23514)
    if (error.code !== "23514" || !error.message.includes("map_type")) {
      return { error, id: null, pointsAwarded: false };
    }
  }

  return { error: lastError, id: null, pointsAwarded: false };
}

/**
 * Fallback helper: if the DB trigger didn't run (e.g. migration not applied yet),
 * awards +50 points to the report's author only when `points_awarded` is still false.
 */
export async function awardReportPointsIfNeeded(
  reportId: string | null,
  authorId: string | null,
  alreadyAwardedByTrigger?: boolean
): Promise<boolean> {
  if (!authorId || alreadyAwardedByTrigger) return Boolean(alreadyAwardedByTrigger);

  try {
    if (reportId) {
      const { data: rep } = await supabase
        .from("map_reports")
        .select("*")
        .eq("id", reportId)
        .maybeSingle();

      const repRow = (rep ?? null) as Record<string, unknown> | null;
      if (repRow?.points_awarded) {
        return true;
      }
      if (repRow && repRow.status !== "approved") {
        return false;
      }
    }

    const { data: prof } = await supabase
      .from("profiles")
      .select("points")
      .eq("id", authorId)
      .maybeSingle();

    if (!prof) return false;

    const nextPoints = (Number(prof.points ?? 0) || 0) + 50;
    const nextRole = getNeighborRank(nextPoints).label;

    let { error: profErr } = await supabase
      .from("profiles")
      .update({ points: nextPoints, neighborhood_role: nextRole })
      .eq("id", authorId);

    // Fallback if `neighborhood_role` column hasn't been added yet
    if (
      profErr &&
      profErr.message.toLowerCase().includes("neighborhood_role")
    ) {
      const retry = await supabase
        .from("profiles")
        .update({ points: nextPoints })
        .eq("id", authorId);
      profErr = retry.error;
    }

    if (profErr) return false;

    if (reportId) {
      await supabase
        .from("map_reports")
        .update({ points_awarded: true })
        .eq("id", reportId);
    }

    return true;
  } catch {
    return false;
  }
}

export interface UpdateCollectionPayload {
  reportId: string;
  resolvedImageUrl?: string | null;
  resolvedConfirmationsCount?: number;
  collectedByType?: CollectedByType | null;
  collectedByUserId?: string | null;
  collectionStatus?: CollectionValidationStatus;
  markResolved?: boolean;
}

/**
 * Updates collection/resolution columns on public.map_reports with graceful fallback
 * if optional collection columns haven't been migrated in Supabase yet.
 */
export async function updateMapReportCollection(
  input: UpdateCollectionPayload
): Promise<{
  error: { message: string; code?: string } | null;
  collectionPointsAwardedByTrigger: boolean;
}> {
  const basePatch: Record<string, unknown> = {};
  if (input.resolvedImageUrl !== undefined) {
    basePatch.resolved_image_url = input.resolvedImageUrl;
  }
  if (input.resolvedConfirmationsCount !== undefined) {
    basePatch.resolved_confirmations_count = input.resolvedConfirmationsCount;
  }
  if (input.markResolved) {
    basePatch.status = "resolved";
    basePatch.resolved_at = new Date().toISOString();
  }

  const extendedPatch: Record<string, unknown> = { ...basePatch };
  if (input.collectedByType !== undefined) {
    extendedPatch.collected_by_type = input.collectedByType;
  }
  if (input.collectedByUserId !== undefined) {
    extendedPatch.collected_by_user_id = input.collectedByUserId;
  }
  if (input.collectionStatus !== undefined) {
    extendedPatch.collection_status = input.collectionStatus;
  }

  const { data, error } = await supabase
    .from("map_reports")
    .update(extendedPatch)
    .eq("id", input.reportId)
    .select("*")
    .maybeSingle();

  if (!error) {
    const row = (data ?? null) as Record<string, unknown> | null;
    return {
      error: null,
      collectionPointsAwardedByTrigger: Boolean(
        row?.collection_points_awarded
      ),
    };
  }

  // Fallback if the new collection columns are not yet present in Supabase
  const msg = (error.message ?? "").toLowerCase();
  if (
    error.code === "PGRST204" ||
    error.code === "42703" ||
    msg.includes("collected_by") ||
    msg.includes("collection_status") ||
    msg.includes("collection_points_awarded")
  ) {
    const { error: fallbackErr } = await supabase
      .from("map_reports")
      .update(basePatch)
      .eq("id", input.reportId);

    return {
      error: fallbackErr,
      collectionPointsAwardedByTrigger: false,
    };
  }

  return { error, collectionPointsAwardedByTrigger: false };
}

const COLLECTION_AWARD_LOCAL_PREFIX = "villaconecta_collection_pts_awarded_";

function hasLocalCollectionAward(reportId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      window.localStorage.getItem(COLLECTION_AWARD_LOCAL_PREFIX + reportId) ===
      "true"
    );
  } catch {
    return false;
  }
}

function markLocalCollectionAward(reportId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      COLLECTION_AWARD_LOCAL_PREFIX + reportId,
      "true"
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Awards +100 pts ONCE to the neighbor who selected "La recogí yo" ('self')
 * when a waste/debris/bin collection is approved and the report moves to 'resolved'.
 * Idempotent against refreshes, re-opens, and DB trigger execution.
 */
export async function awardCollectionPointsIfNeeded(params: {
  reportId: string;
  collectedByType: CollectedByType | null;
  collectorUserId: string | null;
  alreadyAwardedByTrigger?: boolean;
}): Promise<boolean> {
  const {
    reportId,
    collectedByType,
    collectorUserId,
    alreadyAwardedByTrigger,
  } = params;

  if (collectedByType !== "self" || !collectorUserId) {
    return false;
  }
  if (alreadyAwardedByTrigger) {
    markLocalCollectionAward(reportId);
    return true;
  }
  if (hasLocalCollectionAward(reportId)) {
    return false;
  }

  try {
    const { data: rep } = await supabase
      .from("map_reports")
      .select("*")
      .eq("id", reportId)
      .maybeSingle();

    const repRow = (rep ?? null) as Record<string, unknown> | null;
    if (repRow?.collection_points_awarded) {
      markLocalCollectionAward(reportId);
      return false;
    }
    if (repRow && repRow.status !== "resolved") {
      return false;
    }
    if (repRow && repRow.collection_status === "rejected") {
      return false;
    }

    const { data: prof } = await supabase
      .from("profiles")
      .select("points")
      .eq("id", collectorUserId)
      .maybeSingle();

    if (!prof) return false;

    const nextPoints = (Number(prof.points ?? 0) || 0) + COLLECTION_REWARD_POINTS;
    const nextRole = getNeighborRank(nextPoints).label;

    let { error: profErr } = await supabase
      .from("profiles")
      .update({ points: nextPoints, neighborhood_role: nextRole })
      .eq("id", collectorUserId);

    if (
      profErr &&
      profErr.message.toLowerCase().includes("neighborhood_role")
    ) {
      const retry = await supabase
        .from("profiles")
        .update({ points: nextPoints })
        .eq("id", collectorUserId);
      profErr = retry.error;
    }

    if (profErr) return false;

    markLocalCollectionAward(reportId);

    // Best-effort mark idempotent flag in DB (ignore if column not yet migrated)
    await supabase
      .from("map_reports")
      .update({
        collection_points_awarded: true,
        collection_status: "approved",
      })
      .eq("id", reportId);

    return true;
  } catch {
    return false;
  }
}

export type ReportPinVisualVariant =
  | "light_outage"
  | "bin_recyclable"
  | "bin_organic"
  | "bin_ordinary"
  | "bin_special"
  | "bin_default"
  | "debris_alert";

export interface ReportPinVisualStyle {
  variant: ReportPinVisualVariant;
  iconColor: string;
  iconFill: string;
  approvedBorderColor: string;
  chipBgClass: string;
  chipBorderClass: string;
  chipTextClass: string;
  badgeClass: string;
  label: string;
}

function normalizeWasteKey(raw: string | null | undefined): string {
  return (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function formatWasteTypeLabel(
  raw: string | null | undefined,
  fallback = ""
): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return fallback;
  const key = normalizeWasteKey(trimmed);
  if (key === "organico" || key === "organico / desechos") {
    return "Orgánico / Desechos";
  }
  return trimmed;
}

/**
 * Resolves consistent vector icon variant, colors, and category label
 * for MapasConecta pins, detail cards, and list items.
 */
export function resolveReportPinVisual(
  report: Pick<MapReport, "report_type" | "waste_type">
): ReportPinVisualStyle {
  if (report.report_type === "light_outage") {
    return {
      variant: "light_outage",
      iconColor: "#0B1C38",
      iconFill: "none",
      approvedBorderColor: "#0B1C38",
      chipBgClass: "bg-slate-50",
      chipBorderClass: "border-slate-200",
      chipTextClass: "text-[#0B1C38]",
      badgeClass: "bg-slate-100 border-slate-200 text-[#0B1C38]",
      label: "Falta de luz",
    };
  }

  if (report.report_type === "debris_trash") {
    return {
      variant: "debris_alert",
      iconColor: "#EA580C",
      iconFill: "#FFEDD5",
      approvedBorderColor: "#EA580C",
      chipBgClass: "bg-orange-50",
      chipBorderClass: "border-orange-300",
      chipTextClass: "text-[#EA580C]",
      badgeClass: "bg-orange-50 border-orange-300 text-orange-900",
      label: formatWasteTypeLabel(report.waste_type, "Escombros / Basura"),
    };
  }

  // report_type === "trash_can" — style dynamically by selected waste_type
  const w = normalizeWasteKey(report.waste_type);

  if (
    w.includes("recicl") ||
    (w.includes("aprovech") && !w.includes("no aprovech"))
  ) {
    return {
      variant: "bin_recyclable",
      iconColor: "#0284C7",
      iconFill: "#F8FAFC",
      approvedBorderColor: "#0284C7",
      chipBgClass: "bg-sky-50",
      chipBorderClass: "border-sky-300",
      chipTextClass: "text-sky-700",
      badgeClass: "bg-sky-50 border-sky-300 text-sky-900",
      label: formatWasteTypeLabel(report.waste_type, "Reciclable"),
    };
  }

  if (w.includes("organ") || w.includes("biodeg") || w.includes("desecho")) {
    return {
      variant: "bin_organic",
      iconColor: "#16A34A",
      iconFill: "#DCFCE7",
      approvedBorderColor: "#16A34A",
      chipBgClass: "bg-emerald-50",
      chipBorderClass: "border-emerald-300",
      chipTextClass: "text-[#16A34A]",
      badgeClass: "bg-emerald-50 border-emerald-300 text-emerald-900",
      label: "Orgánico / Desechos",
    };
  }

  if (
    w.includes("ordinar") ||
    w.includes("no aprovech") ||
    w.includes("mixto") ||
    w.includes("comun")
  ) {
    return {
      variant: "bin_ordinary",
      iconColor: "#1E293B",
      iconFill: "#E2E8F0",
      approvedBorderColor: "#1E293B",
      chipBgClass: "bg-slate-100",
      chipBorderClass: "border-slate-300",
      chipTextClass: "text-[#1E293B]",
      badgeClass: "bg-slate-100 border-slate-300 text-slate-800",
      label: report.waste_type?.trim() || "Ordinario",
    };
  }

  if (
    w.includes("escombro") ||
    w.includes("volumin") ||
    w.includes("espec") ||
    w.includes("peligr")
  ) {
    return {
      variant: "bin_special",
      iconColor: "#D97706",
      iconFill: "#FEF3C7",
      approvedBorderColor: "#D97706",
      chipBgClass: "bg-amber-50",
      chipBorderClass: "border-amber-300",
      chipTextClass: "text-amber-700",
      badgeClass: "bg-amber-50 border-amber-300 text-amber-900",
      label: report.waste_type?.trim() || "Especiales",
    };
  }

  // Clean fallback for older trash_can records without waste_type
  return {
    variant: "bin_default",
    iconColor: "#12855F",
    iconFill: "#ECFDF5",
    approvedBorderColor: "#12855F",
    chipBgClass: "bg-emerald-50",
    chipBorderClass: "border-emerald-200",
    chipTextClass: "text-[#12855F]",
    badgeClass: "bg-emerald-50 border-emerald-200 text-emerald-800",
    label: report.waste_type?.trim() || "Caneca comunitaria",
  };
}
