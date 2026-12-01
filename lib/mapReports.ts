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
  "Orgánico",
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
