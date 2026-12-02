import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey
);

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!client) {
    client = createClient(
      supabaseUrl || "https://placeholder.supabase.co",
      supabasePublishableKey || "placeholder-key",
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      }
    );
  }
  return client;
}

export const supabase = getSupabaseClient();

export type UserRole = "neighbor" | "vecino" | "admin" | string;

export interface Profile {
  id: string;
  full_name: string | null;
  avatar_url?: string | null;
  role: UserRole;
  points?: number;
  neighborhood_role?: string | null;
  is_banned: boolean;
  is_muted?: boolean;
  muted_until?: string | null;
  created_at?: string;
}

export function resolveUserAvatarUrl(
  profile: { avatar_url?: string | null } | null | undefined,
  userMetadata?: Record<string, unknown> | null
): string | null {
  if (typeof profile?.avatar_url === "string" && profile.avatar_url.trim()) {
    return profile.avatar_url.trim();
  }
  const metaUrl = userMetadata?.avatar_url;
  if (typeof metaUrl === "string" && metaUrl.trim()) {
    return metaUrl.trim();
  }
  return null;
}

export function isProfileMuted(
  profile: Profile | null | undefined,
  nowMs: number
): boolean {
  if (!profile) return false;
  if (profile.muted_until) {
    const untilMs = new Date(profile.muted_until).getTime();
    if (!Number.isNaN(untilMs) && untilMs > nowMs) {
      return true;
    }
  }
  return Boolean(profile.is_muted);
}

export type NewsCategory = "apagon" | "movilidad" | "parque" | "general";
export type NewsStatus = "pending" | "approved" | "rejected";

export interface NewsPost {
  id: string;
  title: string;
  description: string | null;
  category: NewsCategory;
  location?: string | null;
  image_url: string | null;
  starts_at?: string | null;
  expires_at: string | null;
  status: NewsStatus;
  is_popup: boolean;
  is_important?: boolean;
  author_id?: string | null;
  created_at: string;
}

export type ChatChannelId = "general" | "parks_waste" | "civility_jac";

export interface ChatAuthorProfile {
  id: string;
  full_name: string | null;
  avatar_url?: string | null;
  role: UserRole;
  points?: number;
  neighborhood_role?: string | null;
  is_banned?: boolean;
  muted_until?: string | null;
}

export interface ChatMessage {
  id: string;
  channel: ChatChannelId;
  author_id: string;
  author_name?: string | null;
  content: string;
  image_url: string | null;
  created_at: string;
}

/**
 * Fetches public profile info (full_name, avatar_url, role, points, neighborhood_role)
 * for a list of user IDs. Falls back to the SECURITY DEFINER RPC `get_public_profiles`
 * if direct table RLS filters out other users' rows.
 */
export async function fetchPublicProfilesByIds(
  ids: string[]
): Promise<Record<string, ChatAuthorProfile>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const map: Record<string, ChatAuthorProfile> = {};

  const ingestRows = (rows: Record<string, unknown>[]) => {
    for (const row of rows) {
      const id = String(row.id ?? "");
      if (!id) continue;
      map[id] = {
        id,
        full_name:
          typeof row.full_name === "string" && row.full_name.trim()
            ? row.full_name.trim()
            : typeof row.username === "string" && row.username.trim()
              ? row.username.trim()
              : null,
        avatar_url:
          typeof row.avatar_url === "string" && row.avatar_url.trim()
            ? row.avatar_url.trim()
            : null,
        role: typeof row.role === "string" ? row.role : "neighbor",
        points: Number(row.points ?? 0) || 0,
        neighborhood_role:
          typeof row.neighborhood_role === "string"
            ? row.neighborhood_role
            : null,
        is_banned: Boolean(row.is_banned),
        muted_until:
          typeof row.muted_until === "string" ? row.muted_until : null,
      };
    }
  };

  const { data: directRows } = await supabase
    .from("profiles")
    .select("*")
    .in("id", uniqueIds);

  if (Array.isArray(directRows)) {
    ingestRows(directRows as Record<string, unknown>[]);
  }

  // Fallback to SECURITY DEFINER RPC if RLS hid other neighbors' profiles
  if (Object.keys(map).length < uniqueIds.length) {
    const missingIds = uniqueIds.filter((id) => !map[id]);
    const { data: rpcRows } = await supabase.rpc("get_public_profiles", {
      p_ids: missingIds,
    });
    if (Array.isArray(rpcRows)) {
      ingestRows(rpcRows as Record<string, unknown>[]);
    }
  }

  return map;
}
