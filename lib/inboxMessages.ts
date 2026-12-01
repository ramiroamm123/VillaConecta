import { supabase } from "@/lib/supabase";

export type InboxNotificationType = "approved" | "rejected";

export type InboxItemType =
  | "map_report"
  | "collection_evidence"
  | "news_post";

export interface UserInboxMessage {
  id: string;
  user_id: string;
  notification_type: InboxNotificationType;
  item_type: InboxItemType;
  item_id: string | null;
  item_title: string;
  item_category: string | null;
  reason: string;
  points_awarded: number;
  dedupe_key: string | null;
  rejected_by: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface RejectionTemplate {
  label: string;
  text: string;
}

export const REJECTION_TEMPLATES: Record<InboxItemType, RejectionTemplate[]> = {
  map_report: [
    {
      label: "Foto borrosa o poco clara",
      text: "La foto adjunta está borrosa, oscura o no permite verificar claramente el punto. Por favor vuelve a subir el reporte con una foto nítida.",
    },
    {
      label: "Ubicación fuera del punto/sector",
      text: "La ubicación marcada en el mapa no coincide con el punto o está fuera del sector permitido de Villa Carolina.",
    },
    {
      label: "Reporte duplicado",
      text: "Este reporte ya se encuentra registrado en el mapa. Gracias por tu interés en ayudar al barrio.",
    },
    {
      label: "Falta información",
      text: "Falta información o referencia clara en el título/descripción para poder validar el punto.",
    },
  ],
  collection_evidence: [
    {
      label: "Foto poco clara",
      text: "La foto de evidencia no muestra con claridad que la basura o los escombros hayan sido recogidos.",
    },
    {
      label: "No corresponde al punto",
      text: "La fotografía enviada no parece corresponder al mismo lugar del reporte original.",
    },
    {
      label: "Aún quedan residuos",
      text: "En la evidencia se observa que aún quedan residuos pendientes por recoger en el sector.",
    },
  ],
  news_post: [
    {
      label: "Información incompleta",
      text: "La publicación requiere más detalle (fecha, lugar o descripción clara) antes de poder difundirse en VillaNoticias.",
    },
    {
      label: "No corresponde al barrio",
      text: "Esta noticia o evento no corresponde al ámbito comunitario de Villa Carolina.",
    },
    {
      label: "Publicación duplicada",
      text: "Este evento o noticia ya fue publicado previamente en VillaNoticias.",
    },
  ],
};

export function normalizeInboxMessage(
  row: Record<string, unknown>
): UserInboxMessage {
  const rawType = String(row.item_type ?? "");
  const itemType: InboxItemType =
    rawType === "collection_evidence" || rawType === "news_post"
      ? rawType
      : "map_report";

  const rawNotifType = String(row.notification_type ?? "rejected");
  const notificationType: InboxNotificationType =
    rawNotifType === "approved" ? "approved" : "rejected";

  return {
    id: String(row.id ?? ""),
    user_id: String(row.user_id ?? ""),
    notification_type: notificationType,
    item_type: itemType,
    item_id: typeof row.item_id === "string" ? row.item_id : null,
    item_title: String(
      row.item_title ??
        (notificationType === "approved"
          ? "Solicitud aprobada"
          : "Solicitud rechazada")
    ),
    item_category:
      typeof row.item_category === "string" ? row.item_category : null,
    reason: String(row.reason ?? ""),
    points_awarded: Math.max(0, Number(row.points_awarded ?? 0) || 0),
    dedupe_key: typeof row.dedupe_key === "string" ? row.dedupe_key : null,
    rejected_by: typeof row.rejected_by === "string" ? row.rejected_by : null,
    is_read: Boolean(row.is_read),
    read_at: typeof row.read_at === "string" ? row.read_at : null,
    created_at:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
  };
}

export async function fetchUserInboxMessages(userId: string): Promise<{
  messages: UserInboxMessage[];
  tableMissing: boolean;
}> {
  const { data, error } = await supabase
    .from("user_inbox_messages")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    const msg = (error.message ?? "").toLowerCase();
    const tableMissing =
      error.code === "42P01" ||
      error.code === "PGRST205" ||
      msg.includes("user_inbox_messages");
    return { messages: [], tableMissing };
  }

  return {
    messages: (data ?? []).map((r) =>
      normalizeInboxMessage(r as Record<string, unknown>)
    ),
    tableMissing: false,
  };
}

function dispatchInboxRefreshEvent(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("villaconecta:inbox-refresh"));
  }
}

const SENT_APPROVAL_PREFIX = "villaconecta_inbox_approved_sent_";

function hasSentApprovalLocally(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SENT_APPROVAL_PREFIX + key) === "true";
  } catch {
    return false;
  }
}

function markSentApprovalLocally(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SENT_APPROVAL_PREFIX + key, "true");
  } catch {
    // Ignore storage quota errors
  }
}

export async function sendApprovalInboxMessage(input: {
  userId: string | null | undefined;
  itemType: InboxItemType;
  itemId: string | null;
  itemTitle: string;
  itemCategory?: string | null;
  message: string;
  pointsAwarded: number;
}): Promise<{ ok: boolean; errorMessage: string | null }> {
  if (!input.userId) {
    return { ok: true, errorMessage: null };
  }

  const dedupeKey = input.itemId
    ? `approved:${input.itemType}:${input.itemId}`
    : null;

  if (dedupeKey && hasSentApprovalLocally(`${input.userId}:${dedupeKey}`)) {
    return { ok: true, errorMessage: null };
  }

  const points = Math.max(0, Math.round(input.pointsAwarded));

  // 1. Primary path: idempotent SECURITY DEFINER RPC (works for both Admin and community approvals)
  const { error: rpcError } = await supabase.rpc(
    "create_approval_inbox_message",
    {
      p_user_id: input.userId,
      p_item_type: input.itemType,
      p_item_id: input.itemId,
      p_item_title: input.itemTitle,
      p_item_category: input.itemCategory ?? null,
      p_message: input.message.trim(),
      p_points: points,
      p_dedupe_key: dedupeKey,
    }
  );

  if (!rpcError) {
    if (dedupeKey) markSentApprovalLocally(`${input.userId}:${dedupeKey}`);
    dispatchInboxRefreshEvent();
    return { ok: true, errorMessage: null };
  }

  // 2. Fallback: direct insert (succeeds for Admins if RPC hasn't been created yet)
  const { error: insertErr } = await supabase
    .from("user_inbox_messages")
    .insert({
      user_id: input.userId,
      notification_type: "approved",
      item_type: input.itemType,
      item_id: input.itemId,
      item_title: input.itemTitle,
      item_category: input.itemCategory ?? null,
      reason: input.message.trim(),
      points_awarded: points,
      dedupe_key: dedupeKey,
      is_read: false,
    });

  if (!insertErr || insertErr.code === "23505") {
    if (dedupeKey) markSentApprovalLocally(`${input.userId}:${dedupeKey}`);
    dispatchInboxRefreshEvent();
    return { ok: true, errorMessage: null };
  }

  return { ok: false, errorMessage: insertErr.message };
}

export async function sendRejectionInboxMessage(input: {
  userId: string | null | undefined;
  itemType: InboxItemType;
  itemId: string | null;
  itemTitle: string;
  itemCategory?: string | null;
  reason: string;
  rejectedBy: string | null;
}): Promise<{ ok: boolean; errorMessage: string | null }> {
  if (!input.userId) {
    return { ok: true, errorMessage: null };
  }
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    return { ok: false, errorMessage: "Debes escribir un motivo de rechazo." };
  }

  const { error } = await supabase.from("user_inbox_messages").insert({
    user_id: input.userId,
    notification_type: "rejected",
    item_type: input.itemType,
    item_id: input.itemId,
    item_title: input.itemTitle,
    item_category: input.itemCategory ?? null,
    reason: cleanReason,
    points_awarded: 0,
    rejected_by: input.rejectedBy,
    is_read: false,
  });

  if (error) {
    return { ok: false, errorMessage: error.message };
  }
  dispatchInboxRefreshEvent();
  return { ok: true, errorMessage: null };
}

export async function markInboxMessageRead(
  messageId: string
): Promise<boolean> {
  const { error } = await supabase
    .from("user_inbox_messages")
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq("id", messageId);

  return !error;
}

export async function markAllInboxMessagesRead(
  userId: string
): Promise<boolean> {
  const { error } = await supabase
    .from("user_inbox_messages")
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("is_read", false);

  return !error;
}
