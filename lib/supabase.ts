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
  content: string;
  image_url: string | null;
  created_at: string;
}
