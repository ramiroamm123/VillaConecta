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
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    darkBadgeClass: "bg-emerald-400/20 text-emerald-200 border-emerald-400/35",
    barClass: "bg-[#18A878]",
  },
  {
    id: "vecino_colaborador",
    emoji: "🤝",
    label: "Vecino Colaborador",
    minPoints: 100,
    badgeClass: "bg-sky-50 text-sky-900 border-sky-200",
    darkBadgeClass: "bg-sky-400/20 text-sky-200 border-sky-400/35",
    barClass: "bg-sky-500",
  },
  {
    id: "vigilante_barrio",
    emoji: "🛡️",
    label: "Vigilante del Barrio",
    minPoints: 300,
    badgeClass: "bg-indigo-50 text-indigo-900 border-indigo-200",
    darkBadgeClass: "bg-indigo-400/25 text-indigo-200 border-indigo-300/40",
    barClass: "bg-indigo-600",
  },
  {
    id: "lider_villa_carolina",
    emoji: "🏆",
    label: "Líder Villa Carolina",
    minPoints: 700,
    badgeClass: "bg-amber-50 text-amber-950 border-amber-300",
    darkBadgeClass: "bg-amber-400/25 text-amber-200 border-amber-300/50",
    barClass: "bg-gradient-to-r from-amber-500 to-yellow-400",
  },
];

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
