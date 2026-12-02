"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchPublicProfilesByIds,
  isProfileMuted,
  resolveUserAvatarUrl,
  supabase,
  type ChatAuthorProfile,
  type ChatChannelId,
  type ChatMessage,
} from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { UserAvatar } from "@/components/UserAvatar";
import { compressImage, formatFileSize } from "@/lib/imageCompression";
import { resolveNeighborRank } from "@/lib/gamification";
import {
  BanSvgIcon,
  BuildingCivicSvgIcon,
  CameraSvgIcon,
  CommunityChatIcon,
  GalleryImageSvgIcon,
  LockSvgIcon,
  NeighborRankIcon,
  ShieldRankSvgIcon,
  TrashBinLidIcon,
  TreeParkSvgIcon,
  VolumeOffSvgIcon,
  VolumeOnSvgIcon,
} from "@/components/icons/VillaIcons";

const STORAGE_BUCKET = "villaconecta-media";

function ChannelIcon({
  channelId,
  className = "w-3.5 h-3.5 shrink-0",
}: {
  channelId: ChatChannelId;
  className?: string;
}) {
  if (channelId === "parks_waste") {
    return <TreeParkSvgIcon className={className} />;
  }
  if (channelId === "civility_jac") {
    return <BuildingCivicSvgIcon className={className} />;
  }
  return <CommunityChatIcon className={className} />;
}

interface ChannelMeta {
  id: ChatChannelId;
  name: string;
  icon: string;
  description: string;
}

const CHANNELS: ChannelMeta[] = [
  {
    id: "general",
    name: "General",
    icon: "💬",
    description:
      "Conversación abierta del barrio, avisos cotidianos y apoyo entre vecinos de Villa Carolina.",
  },
  {
    id: "parks_waste",
    name: "Parques y Basuras",
    icon: "🌳",
    description:
      "Jornadas de limpieza, estado del Parque Villa Carolina, canecas y reporte de escombros.",
  },
  {
    id: "civility_jac",
    name: "Civismo y JAC",
    icon: "🏛️",
    description:
      "Convocatorias de la Junta de Acción Comunal, cultura ciudadana, movilidad y solicitudes a la Alcaldía.",
  },
];

function normalizeMessage(
  row: Record<string, unknown>,
  fallbackChannel: ChatChannelId
): ChatMessage {
  const rawChannel = String(row.channel ?? fallbackChannel);
  const channel: ChatChannelId =
    rawChannel === "parks_waste" || rawChannel === "civility_jac"
      ? rawChannel
      : "general";

  return {
    id: String(row.id ?? ""),
    channel,
    author_id: String(row.author_id ?? row.user_id ?? ""),
    author_name:
      typeof row.author_name === "string" && row.author_name.trim()
        ? row.author_name.trim()
        : null,
    content: String(row.content ?? row.message ?? row.body ?? ""),
    image_url:
      typeof row.image_url === "string"
        ? row.image_url
        : typeof row.photo_url === "string"
          ? row.photo_url
          : null,
    created_at:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
  };
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  if (sameDay) {
    return d.toLocaleTimeString("es-CO", {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return d.toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatMutedUntil(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (d.getFullYear() >= 2090) return "de forma indefinida";
  return `hasta el ${d.toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

export function VeciConectaTab() {
  const { user, profile, loading, openAuthModal, refreshProfile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [activeChannelId, setActiveChannelId] =
    useState<ChatChannelId>("general");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [authorsMap, setAuthorsMap] = useState<
    Record<string, ChatAuthorProfile>
  >({});
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<
    "connecting" | "live" | "fallback"
  >("connecting");
  const [reloadTick, setReloadTick] = useState(0);
  const [nowMs, setNowMs] = useState<number>(0);

  // Composer state
  const [draftText, setDraftText] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const [compressingImage, setCompressingImage] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Admin moderation modal state
  const [moderatingMessage, setModeratingMessage] =
    useState<ChatMessage | null>(null);
  const [confirmBanStep, setConfirmBanStep] = useState(false);
  const [moderationBusy, setModerationBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Lightbox image preview
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const authorsMapRef = useRef(authorsMap);
  useEffect(() => {
    authorsMapRef.current = authorsMap;
  }, [authorsMap]);

  const scrollToBottom = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    window.requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, []);

  const activeChannel =
    CHANNELS.find((c) => c.id === activeChannelId) ?? CHANNELS[0];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  // Refresh current user's profile (muted_until / is_banned) on mount and keep clock ticking
  useEffect(() => {
    const initTimer = window.setTimeout(() => setNowMs(Date.now()), 0);
    const interval = window.setInterval(() => setNowMs(Date.now()), 30000);
    if (user?.id) {
      void refreshProfile();
    }
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, [user?.id, refreshProfile]);

  const fetchMissingAuthor = useCallback(
    async (authorId: string, forceRefresh = false) => {
      if (!authorId) return;
      if (!forceRefresh && authorsMapRef.current[authorId]) return;
      const fetched = await fetchPublicProfilesByIds([authorId]);
      if (fetched[authorId]) {
        setAuthorsMap((prev) => ({ ...prev, ...fetched }));
      }
    },
    []
  );

  const triggerReload = useCallback(() => {
    setLoadingMessages(true);
    setReloadTick((t) => t + 1);
  }, []);

  // Load messages + author profiles for active channel
  useEffect(() => {
    if (!user) return;
    let active = true;

    const loadChannel = async () => {
      try {
        const { data: rows, error } = await supabase
          .from("chat_messages")
          .select("*")
          .eq("channel", activeChannelId)
          .order("created_at", { ascending: true })
          .limit(100);

        if (!active) return;

        if (error) {
          setFetchError(error.message);
          setMessages([]);
          return;
        }

        setFetchError(null);
        const normalized = ((rows ?? []) as Record<string, unknown>[]).map(
          (r) => normalizeMessage(r, activeChannelId)
        );
        setMessages(normalized);

        const uniqueAuthorIds = Array.from(
          new Set(normalized.map((m) => m.author_id).filter(Boolean))
        );

        if (uniqueAuthorIds.length > 0) {
          const nextMap = await fetchPublicProfilesByIds(uniqueAuthorIds);

          if (!active) return;

          if (Object.keys(nextMap).length > 0) {
            setAuthorsMap((prev) => ({ ...prev, ...nextMap }));
          }
        }
      } finally {
        if (active) setLoadingMessages(false);
      }
    };

    void loadChannel();
    return () => {
      active = false;
    };
  }, [user, activeChannelId, reloadTick]);

  // Subscribe to Supabase Realtime postgres_changes on public.chat_messages
  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel(`veciconecta-${activeChannelId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
          filter: `channel=eq.${activeChannelId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row) return;
          const incoming = normalizeMessage(row, activeChannelId);
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
          // Refresh author's latest points & neighborhood_role so badge shows instantly
          void fetchMissingAuthor(incoming.author_id, true);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
        },
        (payload) => {
          const updated = payload.new as ChatAuthorProfile | undefined;
          if (!updated?.id) return;
          setAuthorsMap((prev) => {
            if (!prev[updated.id]) return prev;
            return {
              ...prev,
              [updated.id]: {
                ...prev[updated.id],
                ...updated,
              },
            };
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "chat_messages",
          filter: `channel=eq.${activeChannelId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row) return;
          const updated = normalizeMessage(row, activeChannelId);
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m))
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "chat_messages",
        },
        (payload) => {
          const oldRow = payload.old as Record<string, unknown> | undefined;
          const deletedId = oldRow?.id ? String(oldRow.id) : null;
          if (!deletedId) return;
          setMessages((prev) => prev.filter((m) => m.id !== deletedId));
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("live");
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeStatus("fallback");
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user, activeChannelId, fetchMissingAuthor]);

  // Scroll chat container cleanly to bottom when messages load, arrive, or channel changes
  useEffect(() => {
    if (loadingMessages) return;
    scrollToBottom();
  }, [messages.length, loadingMessages, activeChannelId, scrollToBottom]);

  const userIsMuted = useMemo(
    () => (nowMs > 0 ? isProfileMuted(profile, nowMs) : false),
    [profile, nowMs]
  );

  const handleSelectChannel = (nextId: ChatChannelId) => {
    if (nextId === activeChannelId) return;
    setLoadingMessages(true);
    setRealtimeStatus("connecting");
    setActiveChannelId(nextId);
    setSendError(null);
  };

  const clearFileInputs = () => {
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null;
    clearFileInputs();
    if (!selected) return;

    const isImage = selected.type
      ? selected.type.startsWith("image/")
      : /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/i.test(selected.name);

    if (!isImage) {
      setSendError("Selecciona un archivo de imagen válido.");
      return;
    }

    if (selected.size > 25 * 1024 * 1024) {
      setSendError("La imagen seleccionada supera 25 MB.");
      return;
    }

    setSendError(null);
    setCompressingImage(true);
    try {
      const compressed = await compressImage(selected, 1280, 0.78);
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setImageFile(compressed);
      setImagePreviewUrl(URL.createObjectURL(compressed));
    } catch {
      setSendError("No se pudo procesar la imagen. Intenta con otra foto.");
    } finally {
      setCompressingImage(false);
    }
  };

  const clearAttachedImage = () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImageFile(null);
    setImagePreviewUrl("");
    clearFileInputs();
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || userIsMuted) return;

    const cleanText = draftText.trim();
    if (!cleanText && !imageFile) return;

    setSending(true);
    setSendError(null);

    try {
      let uploadedUrl: string | null = null;

      if (imageFile) {
        const ext = imageFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeName = imageFile.name
          .replace(/[^a-zA-Z0-9._-]/g, "_")
          .slice(0, 48);
        const filePath = `chat/${user.id}/${Date.now()}-${safeName || `img.${ext}`}`;

        const { error: uploadErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(filePath, imageFile, {
            cacheControl: "3600",
            contentType: imageFile.type || "image/jpeg",
            upsert: false,
          });

        if (uploadErr) {
          setSendError(
            `Error al subir imagen a ${STORAGE_BUCKET}: ${uploadErr.message}`
          );
          return;
        }

        const { data: pubData } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(filePath);
        uploadedUrl = pubData.publicUrl;
      }

      const { data: inserted, error: insertErr } = await supabase
        .from("chat_messages")
        .insert({
          channel: activeChannelId,
          author_id: user.id,
          content: cleanText,
          image_url: uploadedUrl,
        })
        .select("*")
        .single();

      if (insertErr) {
        setSendError(`No se pudo enviar el mensaje: ${insertErr.message}`);
        // Refresh profile in case user was muted/banned moments ago
        void refreshProfile();
        return;
      }

      if (inserted) {
        const msg = normalizeMessage(
          inserted as Record<string, unknown>,
          activeChannelId
        );
        setMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
        );
        if (profile) {
          setAuthorsMap((prev) => ({
            ...prev,
            [user.id]: {
              id: user.id,
              full_name: profile.full_name,
              avatar_url: profile.avatar_url ?? null,
              role: profile.role,
              points: profile.points ?? 0,
              neighborhood_role: profile.neighborhood_role ?? null,
              is_banned: profile.is_banned,
              muted_until: profile.muted_until,
            },
          }));
        }
      }

      setDraftText("");
      clearAttachedImage();
    } finally {
      setSending(false);
    }
  };

  // Admin moderation handlers
  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!isAdmin) return;
    setModerationBusy(true);
    try {
      const { error } = await supabase
        .from("chat_messages")
        .delete()
        .eq("id", msg.id);

      if (error) {
        showToast(`Error al eliminar mensaje: ${error.message}`);
        return;
      }

      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setModeratingMessage(null);
      showToast("Mensaje eliminado.");
    } finally {
      setModerationBusy(false);
    }
  };

  const handleMuteAuthor = async (
    authorId: string,
    hours: number | "indefinite" | "unmute"
  ) => {
    if (!isAdmin || authorId === user?.id) return;
    setModerationBusy(true);

    try {
      const mutedUntilIso =
        hours === "unmute"
          ? null
          : hours === "indefinite"
            ? "2099-12-31T23:59:59.000Z"
            : new Date(Date.now() + hours * 3600 * 1000).toISOString();

      const { error } = await supabase
        .from("profiles")
        .update({ muted_until: mutedUntilIso })
        .eq("id", authorId);

      if (error) {
        showToast(`Error al actualizar silencio: ${error.message}`);
        return;
      }

      setAuthorsMap((prev) => {
        const existing = prev[authorId];
        if (!existing) return prev;
        return {
          ...prev,
          [authorId]: { ...existing, muted_until: mutedUntilIso },
        };
      });

      setModeratingMessage(null);
      showToast(
        hours === "unmute"
          ? "Silencio removido para este vecino."
          : hours === "indefinite"
            ? "Vecino silenciado indefinidamente en VeciConecta."
            : `Vecino silenciado por ${hours >= 24 ? `${hours / 24} día(s)` : `${hours} hora`}.`
      );
    } finally {
      setModerationBusy(false);
    }
  };

  const handleBanAuthor = async (authorId: string) => {
    if (!isAdmin || authorId === user?.id) return;
    setModerationBusy(true);

    try {
      const { error } = await supabase
        .from("profiles")
        .update({ is_banned: true })
        .eq("id", authorId);

      if (error) {
        showToast(`Error al banear cuenta: ${error.message}`);
        return;
      }

      setAuthorsMap((prev) => {
        const existing = prev[authorId];
        if (!existing) return prev;
        return {
          ...prev,
          [authorId]: { ...existing, is_banned: true },
        };
      });

      setModeratingMessage(null);
      setConfirmBanStep(false);
      showToast("Cuenta baneada indefinidamente.");
    } finally {
      setModerationBusy(false);
    }
  };

  if (loading) {
    return (
      <section className="rounded-3xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
        <span className="w-5 h-5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
        <span>Verificando sesión...</span>
      </section>
    );
  }

  /* Visitor gate (no account): cannot view VeciConecta */
  if (!user) {
    return (
      <section className="space-y-3 pb-4">
        <div className="rounded-3xl bg-white border border-slate-200 shadow-xs p-6 text-center space-y-4">
          <div className="w-24 h-14 mx-auto flex items-center justify-center">
            <Image
              src="/logo.png"
              alt="VillaConecta"
              width={120}
              height={74}
              unoptimized
              className="h-14 w-auto object-contain"
            />
          </div>

          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 px-3 py-1 text-[11px] font-bold">
              <LockSvgIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Acceso restringido a vecinos registrados</span>
            </span>
            <h2 className="text-base font-extrabold text-[#0B1C38]">
              Inicia sesión para participar en VeciConecta
            </h2>
            <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
              Como visitante sin cuenta puedes consultar{" "}
              <strong>MapasConecta</strong>, <strong>VillaNoticias</strong>,{" "}
              <strong>Sin señal</strong> y <strong>Cuadrante</strong>. Para
              leer y escribir en el chat comunitario debes iniciar sesión o
              registrarte.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold text-slate-600">
            {CHANNELS.map((c) => (
              <div
                key={c.id}
                className="rounded-xl bg-slate-50 border border-slate-200 px-2 py-2 flex flex-col items-center gap-1"
              >
                <ChannelIcon
                  channelId={c.id}
                  className="w-4 h-4 text-[#0B1C38]"
                />
                <div className="truncate max-w-full">{c.name}</div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={openAuthModal}
            className="w-full rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-3 px-4 text-xs font-extrabold shadow-xs transition cursor-pointer"
          >
            Ingresar o crear cuenta
          </button>
        </div>
      </section>
    );
  }

  const moderatingAuthor = moderatingMessage
    ? authorsMap[moderatingMessage.author_id]
    : null;
  const moderatingAuthorMuted =
    moderatingAuthor && nowMs > 0
      ? Boolean(
          moderatingAuthor.muted_until &&
            new Date(moderatingAuthor.muted_until).getTime() > nowMs
        )
      : false;

  return (
    <section className="flex flex-col gap-2.5 pb-2">
      {/* Feedback toast */}
      {toast && (
        <div
          role="status"
          className="rounded-2xl bg-[#0B1C38] text-white px-4 py-2.5 text-xs font-semibold shadow-md"
        >
          ✓ {toast}
        </div>
      )}

      {/* 3 Community Channels selector */}
      <div
        role="tablist"
        aria-label="Canales de VeciConecta"
        className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
      >
        {CHANNELS.map((channel) => {
          const active = channel.id === activeChannelId;
          return (
            <button
              key={channel.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectChannel(channel.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold border transition cursor-pointer ${
                active
                  ? "bg-[#0B1C38] text-white border-[#0B1C38] shadow-xs"
                  : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
              }`}
            >
              <ChannelIcon channelId={channel.id} className="w-3.5 h-3.5 shrink-0" />
              <span>{channel.name}</span>
            </button>
          );
        })}
      </div>

      {/* Selected channel header */}
      <div className="rounded-2xl bg-white border border-slate-200/90 px-3.5 py-2.5 shadow-xs space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-[#0B1C38] flex items-center gap-1.5 truncate">
            <ChannelIcon
              channelId={activeChannel.id}
              className="w-4 h-4 text-[#12855F] shrink-0"
            />
            <span className="truncate"># {activeChannel.name}</span>
          </h2>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                realtimeStatus === "live"
                  ? "bg-emerald-50 text-[#12855F] border border-emerald-200"
                  : "bg-slate-100 text-slate-500 border border-slate-200"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  realtimeStatus === "live"
                    ? "bg-[#18A878] animate-pulse"
                    : "bg-slate-400"
                }`}
              />
              {realtimeStatus === "live" ? "En vivo" : "Sincronizando"}
            </span>

            <button
              type="button"
              onClick={triggerReload}
              disabled={loadingMessages}
              aria-label="Actualizar mensajes"
              title="Actualizar mensajes"
              className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-[#0B1C38] text-xs font-bold flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              ↻
            </button>
          </div>
        </div>
        <p className="text-[11px] text-slate-500 leading-snug">
          {activeChannel.description}
        </p>
      </div>

      {/* Messages feed container */}
      <div className="rounded-3xl bg-white border border-slate-200/90 shadow-xs flex flex-col overflow-hidden">
        <div
          ref={messagesContainerRef}
          className="h-[380px] sm:h-[420px] overflow-y-auto overscroll-contain px-3.5 pt-3.5 pb-6 space-y-3 bg-[#f7fafb]"
        >
          {loadingMessages && (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <span className="w-5 h-5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
              <span>Cargando conversación de #{activeChannel.name}...</span>
            </div>
          )}

          {!loadingMessages && fetchError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs text-red-900 space-y-1.5">
              <p className="font-bold">
                No se pudieron cargar los mensajes de VeciConecta.
              </p>
              <p className="text-[11px] font-mono break-words">{fetchError}</p>
            </div>
          )}

          {!loadingMessages && !fetchError && messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-1.5">
              <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200 text-[#0B1C38] flex items-center justify-center shadow-xs">
                <ChannelIcon channelId={activeChannel.id} className="w-5 h-5" />
              </div>
              <p className="text-xs font-extrabold text-[#0B1C38]">
                Aún no hay mensajes en #{activeChannel.name}
              </p>
              <p className="text-[11px] text-slate-500">
                Sé el primero en saludar o compartir una novedad con tus vecinos
                de Villa Carolina.
              </p>
            </div>
          )}

          {!loadingMessages &&
            !fetchError &&
            messages.map((msg) => {
              const isOwn = msg.author_id === user.id;
              const author = authorsMap[msg.author_id];
              const authorName =
                author?.full_name ||
                msg.author_name ||
                (isOwn
                  ? profile?.full_name ||
                    (user.user_metadata?.full_name as string | undefined) ||
                    "Tú"
                  : "Vecino");
              const authorIsAdmin =
                author?.role === "admin" || (isOwn && isAdmin);
              // Always prefer live `profile` for own messages so old rank state is immediately replaced
              const authorPoints = isOwn
                ? (profile?.points ?? author?.points ?? 0)
                : (author?.points ?? 0);
              const authorStoredRole = isOwn
                ? (profile?.neighborhood_role ?? author?.neighborhood_role ?? null)
                : (author?.neighborhood_role ?? null);
              const authorRank = resolveNeighborRank(
                authorPoints,
                authorStoredRole
              );

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isOwn ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 shadow-xs border space-y-1.5 ${
                      isOwn
                        ? "bg-[#0B1C38] text-white border-[#0B1C38] rounded-br-md"
                        : "bg-white text-[#0B1C38] border-slate-200 rounded-bl-md"
                    }`}
                  >
                    {/* Author header + Avatar + Neighbor Role badge + [Admin] badge + Moderation button */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <UserAvatar
                          avatarUrl={
                            isOwn
                              ? resolveUserAvatarUrl(
                                  profile,
                                  user?.user_metadata as
                                    | Record<string, unknown>
                                    | undefined
                                ) ?? author?.avatar_url
                              : author?.avatar_url
                          }
                          name={authorName}
                          size="xs"
                          isAdmin={authorIsAdmin}
                          darkSurface={isOwn}
                        />
                        <span
                          className={`text-[11px] font-extrabold truncate ${
                            isOwn ? "text-emerald-300" : "text-[#0B1C38]"
                          }`}
                        >
                          {authorName}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-bold leading-none ${
                            isOwn
                              ? authorRank.darkBadgeClass
                              : authorRank.badgeClass
                          }`}
                        >
                          <NeighborRankIcon
                            rankId={authorRank.id}
                            className="w-2.5 h-2.5 shrink-0"
                          />
                          <span>{authorRank.label}</span>
                        </span>
                        {authorIsAdmin && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold tracking-tight ${
                              isOwn
                                ? "bg-[#18A878] text-white"
                                : "bg-[#0B1C38] text-white"
                            }`}
                          >
                            [Admin]
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[9px] ${
                            isOwn ? "text-slate-300" : "text-slate-400"
                          }`}
                        >
                          {formatMessageTime(msg.created_at)}
                        </span>

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setModeratingMessage(msg);
                              setConfirmBanStep(false);
                            }}
                            aria-label="Moderar mensaje o vecino"
                            title="Moderar"
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] transition cursor-pointer ${
                              isOwn
                                ? "bg-white/15 hover:bg-white/25 text-white"
                                : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                            }`}
                          >
                            ⋮
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Text content */}
                    {msg.content && (
                      <p
                        className={`text-xs leading-relaxed whitespace-pre-wrap break-words ${
                          isOwn ? "text-white" : "text-slate-800"
                        }`}
                      >
                        {msg.content}
                      </p>
                    )}

                    {/* Attached photo */}
                    {msg.image_url && (
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(msg.image_url)}
                        className="block w-full overflow-hidden rounded-xl border border-black/10 cursor-pointer"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={msg.image_url}
                          alt="Imagen compartida en VeciConecta"
                          loading="lazy"
                          onLoad={scrollToBottom}
                          className="w-full max-h-52 object-cover bg-slate-100"
                        />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

          <div ref={messagesEndRef} className="h-2 shrink-0" />
        </div>

        {/* Muted alert OR Active Composer */}
        <div className="border-t border-slate-200 bg-white p-3 space-y-2">
          {userIsMuted ? (
            <div
              role="alert"
              className="rounded-2xl bg-amber-50 border border-amber-300 px-3.5 py-3 text-xs text-amber-950 font-semibold leading-relaxed flex items-start gap-2"
            >
              <VolumeOffSvgIcon className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <span>
                Estás silenciado en VeciConecta{" "}
                {profile?.muted_until ? (
                  <strong>{formatMutedUntil(profile.muted_until)}</strong>
                ) : (
                  <strong>por un administrador</strong>
                )}
                . Puedes leer los canales, pero el envío de mensajes e imágenes
                está deshabilitado.
              </span>
            </div>
          ) : (
            <form onSubmit={handleSendMessage} className="space-y-2">
              {sendError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-800 font-semibold break-words"
                >
                  ⚠️ {sendError}
                </div>
              )}

              {compressingImage && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin shrink-0" />
                  <span>Optimizando imagen...</span>
                </div>
              )}

              {imagePreviewUrl && !compressingImage && (
                <div className="flex items-center gap-3 rounded-2xl bg-slate-50 border border-slate-200 p-2">
                  <div className="relative shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imagePreviewUrl}
                      alt="Imagen por enviar"
                      className="h-16 w-16 object-cover rounded-xl border border-slate-200"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[11px] font-bold text-[#0B1C38] truncate">
                      Imagen lista para enviar
                    </div>
                    {imageFile && (
                      <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 text-[#12855F] px-2 py-0.5 text-[10px] font-bold">
                        ✓ {formatFileSize(imageFile.size)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={clearAttachedImage}
                    disabled={sending}
                    aria-label="Quitar imagen"
                    className="rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 px-2.5 py-1.5 text-[11px] font-extrabold shrink-0 transition cursor-pointer disabled:opacity-50"
                  >
                    ✕ Quitar
                  </button>
                </div>
              )}

              {/* Hidden file inputs: camera vs gallery */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handlePickImage(e)}
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handlePickImage(e)}
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
              />

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  maxLength={600}
                  disabled={sending}
                  placeholder={`Escribe en #${activeChannel.name}...`}
                  className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878] disabled:bg-slate-50"
                />

                <button
                  type="submit"
                  disabled={
                    sending ||
                    compressingImage ||
                    (!draftText.trim() && !imageFile)
                  }
                  className="rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:bg-slate-200 disabled:text-slate-400 text-white px-3.5 py-2.5 text-xs font-extrabold transition shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  {sending ? "..." : "Enviar"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={sending || compressingImage}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1C38]/6 hover:bg-[#0B1C38]/12 border border-[#0B1C38]/15 text-[#0B1C38] py-2 px-3 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                >
                  <CameraSvgIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{imageFile ? "Tomar otra" : "Tomar foto"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={sending || compressingImage}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[#0B1C38] py-2 px-3 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                >
                  <GalleryImageSvgIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{imageFile ? "Cambiar imagen" : "Subir imagen"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* ADMIN MODERATION SHEET */}
      {isAdmin && moderatingMessage && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mod-sheet-title"
          onClick={() => {
            setModeratingMessage(null);
            setConfirmBanStep(false);
          }}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#0B1C38] text-white px-2.5 py-0.5 text-[10px] font-extrabold mb-1">
                  <ShieldRankSvgIcon className="w-3 h-3 shrink-0" />
                  <span>Moderación [Admin]</span>
                </span>
                <h3
                  id="mod-sheet-title"
                  className="text-base font-extrabold text-[#0B1C38]"
                >
                  {moderatingAuthor?.full_name || "Vecino"}
                </h3>
                {moderatingAuthorMuted && (
                  <p className="text-[11px] font-semibold text-amber-800 mt-0.5 inline-flex items-center gap-1">
                    <VolumeOffSvgIcon className="w-3 h-3 shrink-0" />
                    <span>
                      Silenciado{" "}
                      {formatMutedUntil(moderatingAuthor?.muted_until)}
                    </span>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setModeratingMessage(null);
                  setConfirmBanStep(false);
                }}
                aria-label="Cerrar moderación"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Delete message */}
            <button
              type="button"
              disabled={moderationBusy}
              onClick={() => void handleDeleteMessage(moderatingMessage)}
              className="w-full rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 px-3.5 text-xs font-extrabold transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              <TrashBinLidIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Eliminar este mensaje</span>
            </button>

            {/* User moderation (only for other accounts) */}
            {moderatingMessage.author_id !== user.id && (
              <>
                <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-3.5 space-y-2.5">
                  <div className="text-xs font-extrabold text-amber-950 inline-flex items-center gap-1.5">
                    <VolumeOffSvgIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Silenciar en VeciConecta (`muted_until`)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={moderationBusy}
                      onClick={() =>
                        void handleMuteAuthor(moderatingMessage.author_id, 1)
                      }
                      className="rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      +1 hora
                    </button>
                    <button
                      type="button"
                      disabled={moderationBusy}
                      onClick={() =>
                        void handleMuteAuthor(moderatingMessage.author_id, 24)
                      }
                      className="rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      +24 horas
                    </button>
                    <button
                      type="button"
                      disabled={moderationBusy}
                      onClick={() =>
                        void handleMuteAuthor(
                          moderatingMessage.author_id,
                          24 * 7
                        )
                      }
                      className="rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      +7 días
                    </button>
                    <button
                      type="button"
                      disabled={moderationBusy}
                      onClick={() =>
                        void handleMuteAuthor(
                          moderatingMessage.author_id,
                          "indefinite"
                        )
                      }
                      className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Indefinido
                    </button>
                  </div>

                  {moderatingAuthorMuted && (
                    <button
                      type="button"
                      disabled={moderationBusy}
                      onClick={() =>
                        void handleMuteAuthor(
                          moderatingMessage.author_id,
                          "unmute"
                        )
                      }
                      className="w-full rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 py-2 text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      <VolumeOnSvgIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Quitar silencio</span>
                    </button>
                  )}
                </div>

                {/* Ban indefinitely */}
                <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 space-y-2">
                  <div className="text-xs font-extrabold text-red-900 inline-flex items-center gap-1.5">
                    <BanSvgIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Banear cuenta indefinidamente (`is_banned = true`)</span>
                  </div>
                  {!confirmBanStep ? (
                    <button
                      type="button"
                      disabled={moderationBusy}
                      onClick={() => setConfirmBanStep(true)}
                      className="w-full rounded-xl bg-red-600 hover:bg-red-700 text-white py-2.5 text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
                    >
                      Banear vecino
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[11px] text-red-800 font-semibold">
                        ¿Confirmas banear indefinidamente a{" "}
                        <strong>
                          {moderatingAuthor?.full_name || "este vecino"}
                        </strong>
                        ? Su sesión se cerrará y no podrá volver a ingresar.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmBanStep(false)}
                          className="rounded-xl bg-white border border-red-200 text-red-900 py-2 text-xs font-bold cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={moderationBusy}
                          onClick={() =>
                            void handleBanAuthor(moderatingMessage.author_id)
                          }
                          className="rounded-xl bg-red-700 hover:bg-red-800 text-white py-2 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                        >
                          {moderationBusy ? "Baneando..." : "Sí, banear"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Full-size image lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Cerrar imagen"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white font-bold text-base flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Vista ampliada"
            className="max-w-full max-h-[85dvh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
}
