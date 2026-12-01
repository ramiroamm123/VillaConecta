export const REPORT_APPROVED_POINTS = 50;

export type NeighborRankId =
  | "vecino_nuevo"
  | "vecino_colaborador"
  | "vigilante_barrio"
  | "lider_villa_carolina";

export interface NeighborRankInfo {
  id: NeighborRankId;
  emoji: string;
  label: string;
  minPoints: number;
  nextRankPoints: number | null;
  nextRankLabel: string | null;
  nextRankEmoji: string | null;
  pointsRemaining: number;
  progressPercent: number;
  badgeClass: string;
  darkBadgeClass: string;
  barClass: string;
}

interface RankDefinition {
  id: NeighborRankId;
  emoji: string;
  label: string;
  minPoints: number;
  badgeClass: string;
  darkBadgeClass: string;
  barClass: string;
}

export const NEIGHBOR_RANKS: RankDefinition[] = [
  {
    id: "vecino_nuevo",
    emoji: "🌱",
    label: "Vecino Nuevo",
    minPoints: 0,
    badgeClass: "bg-emerald-50/90 text-emerald-800 border-emerald-200",
    darkBadgeClass: "bg-emerald-400/20 text-emerald-100 border-emerald-300/40",
    barClass: "bg-[#18A878]",
  },
  {
    id: "vecino_colaborador",
    emoji: "🤝",
    label: "Vecino Colaborador",
    minPoints: 100,
    badgeClass: "bg-cyan-50 text-sky-900 border-cyan-300",
    darkBadgeClass: "bg-cyan-400/20 text-cyan-100 border-cyan-300/45",
    barClass: "bg-gradient-to-r from-sky-500 to-cyan-400",
  },
  {
    id: "vigilante_barrio",
    emoji: "🛡️",
    label: "Vigilante del Barrio",
    minPoints: 300,
    badgeClass: "bg-amber-50 text-orange-900 border-amber-300",
    darkBadgeClass: "bg-amber-400/25 text-amber-100 border-amber-300/50",
    barClass: "bg-gradient-to-r from-amber-500 to-orange-500",
  },
  {
    id: "lider_villa_carolina",
    emoji: "🏆",
    label: "Líder Villa Carolina",
    minPoints: 700,
    badgeClass:
      "bg-gradient-to-r from-amber-100 via-yellow-50 to-purple-100 text-purple-950 border-purple-300",
    darkBadgeClass:
      "bg-gradient-to-r from-amber-400/30 to-purple-500/35 text-amber-100 border-amber-300/60",
    barClass: "bg-gradient-to-r from-amber-500 via-yellow-400 to-purple-600",
  },
];

function matchRankByRoleName(rawRole?: string | null): RankDefinition | null {
  if (!rawRole) return null;
  const normalized = rawRole
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (normalized.includes("lider")) return NEIGHBOR_RANKS[3];
  if (normalized.includes("vigilante")) return NEIGHBOR_RANKS[2];
  if (normalized.includes("colaborador")) return NEIGHBOR_RANKS[1];
  if (normalized.includes("nuevo")) return NEIGHBOR_RANKS[0];
  return null;
}

export function getNeighborRank(rawPoints?: number | null): NeighborRankInfo {
  const points = Math.max(0, Math.floor(Number(rawPoints ?? 0) || 0));

  let currentIdx = 0;
  for (let i = NEIGHBOR_RANKS.length - 1; i >= 0; i -= 1) {
    if (points >= NEIGHBOR_RANKS[i].minPoints) {
      currentIdx = i;
      break;
    }
  }

  const current = NEIGHBOR_RANKS[currentIdx];
  const next = NEIGHBOR_RANKS[currentIdx + 1] ?? null;

  if (!next) {
    return {
      ...current,
      nextRankPoints: null,
      nextRankLabel: null,
      nextRankEmoji: null,
      pointsRemaining: 0,
      progressPercent: 100,
    };
  }

  const span = next.minPoints - current.minPoints;
  const gained = points - current.minPoints;
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round((gained / span) * 100))
  );

  return {
    ...current,
    nextRankPoints: next.minPoints,
    nextRankLabel: next.label,
    nextRankEmoji: next.emoji,
    pointsRemaining: Math.max(0, next.minPoints - points),
    progressPercent,
  };
}

/**
 * Resolves the neighbor rank using `neighborhood_role` from Supabase when present,
 * falling back cleanly to dynamic calculation from `points`.
 */
export function resolveNeighborRank(
  rawPoints?: number | null,
  storedRole?: string | null
): NeighborRankInfo {
  const byPoints = getNeighborRank(rawPoints);
  const byStored = matchRankByRoleName(storedRole);

  // If DB has an explicit stored role (and points are 0 or match/lower), honor its label/style
  if (byStored && byStored.minPoints >= byPoints.minPoints) {
    const idx = NEIGHBOR_RANKS.findIndex((r) => r.id === byStored.id);
    const next = idx >= 0 ? (NEIGHBOR_RANKS[idx + 1] ?? null) : null;
    if (!next) {
      return {
        ...byStored,
        nextRankPoints: null,
        nextRankLabel: null,
        nextRankEmoji: null,
        pointsRemaining: 0,
        progressPercent: 100,
      };
    }
    const points = Math.max(0, Math.floor(Number(rawPoints ?? 0) || 0));
    const span = next.minPoints - byStored.minPoints;
    const gained = Math.max(0, points - byStored.minPoints);
    return {
      ...byStored,
      nextRankPoints: next.minPoints,
      nextRankLabel: next.label,
      nextRankEmoji: next.emoji,
      pointsRemaining: Math.max(0, next.minPoints - points),
      progressPercent: Math.min(
        100,
        Math.max(0, Math.round((gained / span) * 100))
      ),
    };
  }

  return byPoints;
}

export function generateCouponCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i += 1) {
    const idx = Math.floor(Math.random() * chars.length);
    suffix += chars[idx];
  }
  return `VC-${suffix}`;
}

export interface RewardItem {
  id: string;
  business_name: string;
  title: string;
  description: string | null;
  points_cost: number;
  image_url: string | null;
  icon: string | null;
  is_active: boolean;
  created_by?: string | null;
  created_at: string;
}

export interface RewardRedemption {
  id: string;
  reward_id: string;
  user_id: string;
  code: string;
  points_spent: number;
  status: "active" | "used";
  used_at: string | null;
  created_at: string;
  reward?: RewardItem | null;
}

export const REWARD_ICON_OPTIONS = [
  "🥐",
  "☕",
  "🍕",
  "🍔",
  "🍦",
  "💊",
  "🛒",
  "💇",
  "🏋️",
  "🐾",
  "🎁",
  "⭐",
] as const;
