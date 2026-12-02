"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  resolveUserAvatarUrl,
  supabase,
  type NewsCategory,
  type NewsPost,
} from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { UserAvatar } from "@/components/UserAvatar";
import { ImagePickerField } from "@/components/ImagePickerField";
import { PushNotificationButton } from "@/components/PushNotificationButton";
import { RejectReasonModal } from "@/components/modals/RejectReasonModal";
import {
  sendApprovalInboxMessage,
  sendRejectionInboxMessage,
} from "@/lib/inboxMessages";
import {
  BellSvgIcon,
  CalendarSvgIcon,
  CheckCircleSvgIcon,
  MapPinSvgIcon,
  MegaphoneSvgIcon,
  NewspaperSvgIcon,
  PencilEditSvgIcon,
  SirenBeaconIcon,
  TrashBinLidIcon,
} from "@/components/icons/VillaIcons";

type FilterCategory = "todas" | NewsCategory;
type NewsSubView = "approved" | "pending" | "mine";
type TemporalStatus = "en_curso" | "programado" | "finalizado";

const STORAGE_BUCKET = "villaconecta-media";
const DISMISSED_POPUPS_KEY = "villaconecta_dismissed_popups";

const CATEGORY_OPTIONS: { value: NewsCategory; label: string }[] = [
  { value: "apagon", label: "Apagón" },
  { value: "movilidad", label: "Movilidad" },
  { value: "parque", label: "Campaña Parque" },
  { value: "general", label: "General" },
];

const CATEGORY_LABELS: Record<NewsCategory, string> = {
  apagon: "Apagón",
  movilidad: "Movilidad",
  parque: "Campaña Parque",
  general: "General",
};

const CATEGORY_STYLES: Record<NewsCategory, string> = {
  apagon: "bg-amber-100 text-amber-900 border-amber-200",
  movilidad: "bg-sky-100 text-sky-900 border-sky-200",
  parque: "bg-emerald-100 text-emerald-900 border-emerald-200",
  general: "bg-slate-100 text-slate-800 border-slate-200",
};

function toLocalDateTimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getLocalNowInput(): string {
  return toLocalDateTimeValue(new Date());
}

function addHoursToInput(baseInput: string, hours: number): string {
  const baseDate = baseInput ? new Date(baseInput) : new Date();
  const safeBase = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;
  return toLocalDateTimeValue(new Date(safeBase.getTime() + hours * 3600 * 1000));
}

function formatDateTimeEs(iso: string | null | undefined): string {
  if (!iso) return "Sin fecha";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Sin fecha";
  return d.toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function parseTimestamp(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function getTemporalStatus(post: NewsPost, nowMs: number): TemporalStatus {
  const startMs =
    parseTimestamp(post.starts_at) ?? parseTimestamp(post.created_at) ?? 0;
  const endMs = parseTimestamp(post.expires_at);

  if (endMs !== null && nowMs > endMs) {
    return "finalizado";
  }
  if (nowMs < startMs) {
    return "programado";
  }
  return "en_curso";
}

function sortByTemporalPriority(posts: NewsPost[], nowMs: number): NewsPost[] {
  const rank: Record<TemporalStatus, number> = {
    en_curso: 0,
    programado: 1,
    finalizado: 2,
  };

  return [...posts].sort((a, b) => {
    const statusA = getTemporalStatus(a, nowMs);
    const statusB = getTemporalStatus(b, nowMs);
    if (rank[statusA] !== rank[statusB]) {
      return rank[statusA] - rank[statusB];
    }

    const startA = parseTimestamp(a.starts_at) ?? parseTimestamp(a.created_at) ?? 0;
    const startB = parseTimestamp(b.starts_at) ?? parseTimestamp(b.created_at) ?? 0;
    const createdA = parseTimestamp(a.created_at) ?? 0;
    const createdB = parseTimestamp(b.created_at) ?? 0;

    // For upcoming events, show the soonest-starting first
    if (statusA === "programado") {
      return startA - startB;
    }

    // For active ("en_curso") and finished ("finalizado"), show newest first
    return createdB - createdA;
  });
}

function readDismissedPopupIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_POPUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function saveDismissedPopupId(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const existing = readDismissedPopupIds();
    if (!existing.includes(id)) {
      window.sessionStorage.setItem(
        DISMISSED_POPUPS_KEY,
        JSON.stringify([...existing, id])
      );
    }
  } catch {
    // Ignore sessionStorage errors in restricted browser modes
  }
}

function normalizeCategory(value: string | null | undefined): NewsCategory {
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

export function VillaNoticiasTab() {
  const { session, user, profile, openAuthModal } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [selectedCategory, setSelectedCategory] =
    useState<FilterCategory>("todas");
  const [subView, setSubView] = useState<NewsSubView>("approved");

  const [approvedPosts, setApprovedPosts] = useState<NewsPost[]>([]);
  const [pendingPosts, setPendingPosts] = useState<NewsPost[]>([]);
  const [mySubmissions, setMySubmissions] = useState<NewsPost[]>([]);
  const [newsAuthors, setNewsAuthors] = useState<
    Record<string, { full_name: string | null; avatar_url: string | null; role: string }>
  >({});
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [mySubmissionsError, setMySubmissionsError] = useState<string | null>(
    null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [reloadTick, setReloadTick] = useState(0);

  // Priority popup state
  const [activePopupPost, setActivePopupPost] = useState<NewsPost | null>(null);
  const [popupVisible, setPopupVisible] = useState(false);

  // Admin moderation state
  const [pendingPopupChoices, setPendingPopupChoices] = useState<
    Record<string, boolean>
  >({});
  const [pendingImportantChoices, setPendingImportantChoices] = useState<
    Record<string, boolean>
  >({});
  const [moderatingId, setModeratingId] = useState<string | null>(null);
  const [confirmDeletePost, setConfirmDeletePost] = useState<NewsPost | null>(
    null
  );
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [rejectingNewsPost, setRejectingNewsPost] = useState<NewsPost | null>(
    null
  );

  // Submit / Edit form modal state
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [editingPost, setEditingPost] = useState<NewsPost | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formLocation, setFormLocation] = useState("");
  const [formCategory, setFormCategory] = useState<NewsCategory>("general");
  const [formStartsAt, setFormStartsAt] = useState<string>(() =>
    getLocalNowInput()
  );
  const [formExpiresAt, setFormExpiresAt] = useState<string>(() =>
    addHoursToInput(getLocalNowInput(), 24)
  );
  const [formFile, setFormFile] = useState<File | null>(null);
  const [formPreviewUrl, setFormPreviewUrl] = useState<string>("");
  const [adminApproveNow, setAdminApproveNow] = useState(true);
  const [adminMakePopup, setAdminMakePopup] = useState(false);
  const [adminMakeImportant, setAdminMakeImportant] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastIsError, setToastIsError] = useState(false);

  const showToast = useCallback((msg: string, isError = false) => {
    setToastIsError(isError);
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 7000);
  }, []);

  const triggerReload = useCallback(() => {
    setLoadingPosts(true);
    setReloadTick((t) => t + 1);
  }, []);

  const notifySubscribersNewEvent = useCallback(
    async (payload: {
      eventId?: string;
      title: string;
      startsAt?: string | null;
      location?: string | null;
      isImportant?: boolean;
    }) => {
      if (!isAdmin || !session?.access_token) return;
      try {
        await fetch("/api/notifications/new-event", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify(payload),
        });
      } catch {
        // Non-blocking: event creation/approval already succeeded
      }
    },
    [isAdmin, session]
  );

  useEffect(() => {
    let active = true;

    const load = async () => {
      const currentNow = Date.now();

      try {
        const { data: approvedData, error: approvedError } = await supabase
          .from("news_posts")
          .select("*")
          .eq("status", "approved")
          .order("created_at", { ascending: false });

        if (!active) return;

        setNowMs(currentNow);

        if (approvedError) {
          setFetchError(approvedError.message);
          setApprovedPosts([]);
        } else {
          setFetchError(null);
          const normalized = ((approvedData ?? []) as NewsPost[]).map((p) => ({
            ...p,
            category: normalizeCategory(p.category),
          }));
          setApprovedPosts(normalized);

          const authorIds = Array.from(
            new Set(
              normalized
                .map((p) => p.author_id)
                .filter((id): id is string => Boolean(id))
            )
          );
          if (authorIds.length > 0) {
            const { data: profs } = await supabase
              .from("profiles")
              .select("*")
              .in("id", authorIds);
            if (active && Array.isArray(profs)) {
              const nextMap: Record<
                string,
                { full_name: string | null; avatar_url: string | null; role: string }
              > = {};
              for (const row of profs as Record<string, unknown>[]) {
                const id = String(row.id ?? "");
                if (id) {
                  nextMap[id] = {
                    full_name:
                      typeof row.full_name === "string" ? row.full_name : null,
                    avatar_url:
                      typeof row.avatar_url === "string" ? row.avatar_url : null,
                    role: typeof row.role === "string" ? row.role : "neighbor",
                  };
                }
              }
              setNewsAuthors((prev) => ({ ...prev, ...nextMap }));
            }
          }

          // Active priority popup: is_popup = true (non-important, since ImportantEventModal handles is_important globally)
          const activePopup =
            normalized.find(
              (p) =>
                p.is_popup &&
                !p.is_important &&
                p.expires_at &&
                getTemporalStatus(p, currentNow) === "en_curso"
            ) ?? null;

          setActivePopupPost(activePopup);
          if (activePopup) {
            const dismissed = readDismissedPopupIds();
            if (!dismissed.includes(activePopup.id)) {
              setPopupVisible(true);
            }
          } else {
            setPopupVisible(false);
          }
        }

        if (isAdmin) {
          const { data: pendingData, error: pendingErr } = await supabase
            .from("news_posts")
            .select("*")
            .eq("status", "pending")
            .order("created_at", { ascending: false });

          if (!active) return;

          if (pendingErr) {
            setPendingError(pendingErr.message);
            setPendingPosts([]);
          } else {
            setPendingError(null);
            const normalizedPending = ((pendingData ?? []) as NewsPost[]).map(
              (p) => ({
                ...p,
                category: normalizeCategory(p.category),
              })
            );
            setPendingPosts(normalizedPending);
          }
          setMySubmissions([]);
          setMySubmissionsError(null);
        } else if (user?.id) {
          setPendingError(null);
          setPendingPosts([]);

          const { data: mineData, error: mineErr } = await supabase
            .from("news_posts")
            .select("*")
            .eq("author_id", user.id)
            .order("created_at", { ascending: false });

          if (!active) return;

          if (mineErr) {
            setMySubmissionsError(mineErr.message);
            setMySubmissions([]);
          } else {
            setMySubmissionsError(null);
            const normalizedMine = ((mineData ?? []) as NewsPost[]).map(
              (p) => ({
                ...p,
                category: normalizeCategory(p.category),
              })
            );
            setMySubmissions(normalizedMine);
          }
        } else {
          setPendingError(null);
          setPendingPosts([]);
          setMySubmissions([]);
          setMySubmissionsError(null);
          setSubView("approved");
        }
      } catch (err) {
        if (active) {
          setFetchError(
            err instanceof Error
              ? err.message
              : "Error inesperado al consultar VillaNoticias."
          );
        }
      } finally {
        if (active) setLoadingPosts(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [isAdmin, user?.id, reloadTick]);

  // Refresh temporal statuses ("En curso" / "Programado" / "Finalizado") every 30s
  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(interval);
  }, []);

  const sortedFilteredApproved = useMemo(() => {
    const base =
      selectedCategory === "todas"
        ? approvedPosts
        : approvedPosts.filter((post) => post.category === selectedCategory);
    return sortByTemporalPriority(base, nowMs);
  }, [approvedPosts, selectedCategory, nowMs]);

  const sortedPending = useMemo(
    () => sortByTemporalPriority(pendingPosts, nowMs),
    [pendingPosts, nowMs]
  );

  const sortedMySubmissions = useMemo(() => {
    const statusOrder: Record<string, number> = {
      pending: 0,
      approved: 1,
      rejected: 2,
    };
    return [...mySubmissions].sort((a, b) => {
      const ra = statusOrder[a.status] ?? 3;
      const rb = statusOrder[b.status] ?? 3;
      if (ra !== rb) return ra - rb;
      return (
        (parseTimestamp(b.created_at) ?? 0) -
        (parseTimestamp(a.created_at) ?? 0)
      );
    });
  }, [mySubmissions]);

  const myPendingCount = useMemo(
    () => mySubmissions.filter((p) => p.status === "pending").length,
    [mySubmissions]
  );

  const inProgressCount = useMemo(
    () =>
      sortedFilteredApproved.filter(
        (p) => getTemporalStatus(p, nowMs) === "en_curso"
      ).length,
    [sortedFilteredApproved, nowMs]
  );

  const handleClosePopup = () => {
    if (activePopupPost) {
      saveDismissedPopupId(activePopupPost.id);
    }
    setPopupVisible(false);
  };

  const handleOpenSubmitModal = () => {
    if (!user) {
      openAuthModal();
      return;
    }
    const nowInput = getLocalNowInput();
    setEditingPost(null);
    setFormError(null);
    setFormTitle("");
    setFormDescription("");
    setFormLocation("");
    setFormCategory("general");
    setFormStartsAt(nowInput);
    setFormExpiresAt(addHoursToInput(nowInput, 24));
    setFormFile(null);
    if (formPreviewUrl && formPreviewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(formPreviewUrl);
    }
    setFormPreviewUrl("");
    setAdminApproveNow(isAdmin);
    setAdminMakePopup(false);
    setAdminMakeImportant(false);
    setShowSubmitModal(true);
  };

  const handleOpenEditModal = (post: NewsPost) => {
    if (!isAdmin) return;
    setEditingPost(post);
    setFormError(null);
    setFormTitle(post.title);
    setFormDescription(post.description ?? "");
    setFormLocation(post.location ?? "");
    setFormCategory(normalizeCategory(post.category));
    const startVal = post.starts_at
      ? toLocalDateTimeValue(new Date(post.starts_at))
      : toLocalDateTimeValue(new Date(post.created_at));
    const endVal = post.expires_at
      ? toLocalDateTimeValue(new Date(post.expires_at))
      : addHoursToInput(startVal, 24);
    setFormStartsAt(startVal);
    setFormExpiresAt(endVal);
    setFormFile(null);
    if (formPreviewUrl && formPreviewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(formPreviewUrl);
    }
    setFormPreviewUrl(post.image_url ?? "");
    setAdminApproveNow(post.status === "approved");
    setAdminMakePopup(Boolean(post.is_popup));
    setAdminMakeImportant(Boolean(post.is_important));
    setShowSubmitModal(true);
  };

  const handleSubmitNews = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal();
      return;
    }

    const cleanTitle = formTitle.trim();
    const cleanDescription = formDescription.trim();
    const cleanLocation = formLocation.trim();
    if (!cleanTitle || !cleanDescription || !formStartsAt || !formExpiresAt) {
      setFormError(
        "Completa el nombre, descripción breve, inicio y finalización."
      );
      return;
    }

    const startsDate = new Date(formStartsAt);
    const expiresDate = new Date(formExpiresAt);

    if (
      Number.isNaN(startsDate.getTime()) ||
      Number.isNaN(expiresDate.getTime())
    ) {
      setFormError("Ingresa fechas y horas válidas de inicio y finalización.");
      return;
    }

    if (expiresDate.getTime() <= startsDate.getTime()) {
      setFormError(
        "La fecha y hora de finalización ('Finaliza hasta') debe ser posterior a 'Inicia desde'."
      );
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      let uploadedImageUrl: string | null = editingPost
        ? formPreviewUrl
          ? editingPost.image_url
          : null
        : null;

      if (formFile) {
        const ext = formFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeName = formFile.name
          .replace(/[^a-zA-Z0-9._-]/g, "_")
          .slice(0, 48);
        const filePath = `news/${user.id}/${Date.now()}-${safeName || `img.${ext}`}`;

        const { error: uploadError } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(filePath, formFile, {
            cacheControl: "3600",
            contentType: formFile.type || "image/jpeg",
            upsert: false,
          });

        if (uploadError) {
          setFormError(
            `Error de Storage (${STORAGE_BUCKET}): ${uploadError.message}`
          );
          return;
        }

        const { data: publicData } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(filePath);
        uploadedImageUrl = publicData.publicUrl;
      }

      const publishAsApproved = isAdmin && adminApproveNow;
      const publishAsPopup = publishAsApproved && adminMakePopup;
      const publishAsImportant = isAdmin && adminMakeImportant;

      const basePayload: Record<string, unknown> = {
        title: cleanTitle,
        description: cleanDescription,
        category: formCategory,
        starts_at: startsDate.toISOString(),
        expires_at: expiresDate.toISOString(),
        image_url: uploadedImageUrl,
        status: publishAsApproved ? "approved" : "pending",
        is_popup: publishAsPopup,
        is_important: publishAsImportant,
      };
      if (cleanLocation) {
        basePayload.location = cleanLocation;
      } else if (editingPost?.location) {
        basePayload.location = null;
      }

      const writePost = async (payload: Record<string, unknown>) => {
        if (editingPost) {
          return supabase
            .from("news_posts")
            .update(payload)
            .eq("id", editingPost.id)
            .select("id")
            .maybeSingle();
        }
        return supabase
          .from("news_posts")
          .insert({
            ...payload,
            author_id: user.id,
          })
          .select("id")
          .maybeSingle();
      };

      const initialResult = await writePost(basePayload);
      let savedData = initialResult.data;
      let saveError = initialResult.error;

      // Graceful fallback if optional `location` column hasn't been added yet
      if (
        saveError &&
        "location" in basePayload &&
        saveError.message.toLowerCase().includes("location")
      ) {
        const fallbackPayload = { ...basePayload };
        delete fallbackPayload.location;
        const retry = await writePost(fallbackPayload);
        savedData = retry.data;
        saveError = retry.error;
      }

      if (saveError) {
        if (saveError.message.toLowerCase().includes("is_important")) {
          setFormError(
            'Falta la columna "is_important" en Supabase. Ejecuta: ALTER TABLE public.news_posts ADD COLUMN IF NOT EXISTS is_important boolean DEFAULT false;'
          );
          return;
        }
        setFormError(
          `Error de Supabase al guardar: ${saveError.message}${
            saveError.details ? ` (${saveError.details})` : ""
          }`
        );
        return;
      }

      const wasEditing = Boolean(editingPost);
      const savedEventId =
        typeof savedData?.id === "string" ? savedData.id : editingPost?.id;

      // Send Web Push notification to subscribed neighbors whenever Admin publishes a new approved event
      if (!wasEditing && publishAsApproved) {
        void notifySubscribersNewEvent({
          eventId: savedEventId,
          title: cleanTitle,
          startsAt: startsDate.toISOString(),
          location: cleanLocation || null,
          isImportant: publishAsImportant,
        });
      }
      setEditingPost(null);
      setFormTitle("");
      setFormDescription("");
      setFormLocation("");
      setFormCategory("general");
      const freshNow = getLocalNowInput();
      setFormStartsAt(freshNow);
      setFormExpiresAt(addHoursToInput(freshNow, 24));
      setFormFile(null);
      if (formPreviewUrl && formPreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(formPreviewUrl);
      }
      setFormPreviewUrl("");
      setAdminMakePopup(false);
      setAdminMakeImportant(false);
      setShowSubmitModal(false);

      showToast(
        wasEditing
          ? publishAsImportant
            ? "Evento actualizado y marcado como Importante (se mostrará en ventana emergente)."
            : "Evento actualizado correctamente."
          : publishAsApproved
            ? publishAsImportant
              ? "Evento importante publicado. Se mostrará como ventana emergente a los vecinos."
              : "Evento/noticia publicado y aprobado correctamente."
            : 'Tu publicación se guardó y quedó "Pendiente de revisión" por un administrador. Puedes ver su estado en tu pestaña de pendientes.'
      );

      if (!publishAsApproved) {
        setSubView(isAdmin ? "pending" : "mine");
      } else {
        setSubView("approved");
      }

      triggerReload();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? `Error inesperado: ${err.message}`
          : "Ocurrió un error inesperado al publicar."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleModerate = async (
    postId: string,
    decision: "approved" | "rejected",
    rejectionReason?: string
  ) => {
    if (!isAdmin) return;
    setModeratingId(postId);

    try {
      const targetPost = pendingPosts.find((p) => p.id === postId);
      const updatePayload =
        decision === "approved"
          ? {
              status: "approved",
              is_popup: Boolean(pendingPopupChoices[postId]),
              is_important: Boolean(pendingImportantChoices[postId]),
            }
          : {
              status: "rejected",
              is_popup: false,
              is_important: false,
            };

      const { error } = await supabase
        .from("news_posts")
        .update(updatePayload)
        .eq("id", postId);

      if (error) {
        showToast(`Error de Supabase al moderar: ${error.message}`, true);
        return;
      }

      if (decision === "approved") {
        if (targetPost) {
          void notifySubscribersNewEvent({
            eventId: targetPost.id,
            title: targetPost.title,
            startsAt: targetPost.starts_at ?? targetPost.created_at,
            location: targetPost.location ?? null,
            isImportant: Boolean(pendingImportantChoices[postId]),
          });
          await sendApprovalInboxMessage({
            userId: targetPost.author_id ?? null,
            itemType: "news_post",
            itemId: targetPost.id,
            itemTitle: targetPost.title,
            itemCategory: `VillaNoticias · ${CATEGORY_LABELS[targetPost.category]}`,
            message:
              "Tu publicación fue aprobada y ya es visible para toda la comunidad en VillaNoticias.",
            pointsAwarded: 0,
          });
        }
      } else if (rejectionReason && targetPost) {
        await sendRejectionInboxMessage({
          userId: targetPost.author_id ?? null,
          itemType: "news_post",
          itemId: targetPost.id,
          itemTitle: targetPost.title,
          itemCategory: `VillaNoticias · ${CATEGORY_LABELS[targetPost.category]}`,
          reason: rejectionReason,
          rejectedBy: user?.id ?? null,
        });
      }

      showToast(
        decision === "approved"
          ? pendingImportantChoices[postId]
            ? "Publicación aprobada como Evento Importante (ventana emergente activa)."
            : "Publicación aprobada y visible en VillaNoticias."
          : "Solicitud rechazada y motivo enviado al buzón del vecino."
      );
      triggerReload();
    } finally {
      setModeratingId(null);
    }
  };

  const handleDeleteNews = async (post: NewsPost) => {
    if (!isAdmin || !post.id) return;
    setDeletingPostId(post.id);

    try {
      const { error: deleteErr } = await supabase
        .from("news_posts")
        .delete()
        .eq("id", post.id);

      if (deleteErr) {
        showToast(
          `No se pudo eliminar el evento: ${deleteErr.message}`,
          true
        );
        return;
      }

      // Attempt to clean up uploaded image in Supabase Storage if applicable
      const storagePath = extractStoragePathFromUrl(post.image_url);
      if (storagePath) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove([storagePath])
          .catch(() => undefined);
      }

      setApprovedPosts((prev) => prev.filter((p) => p.id !== post.id));
      setPendingPosts((prev) => prev.filter((p) => p.id !== post.id));
      setMySubmissions((prev) => prev.filter((p) => p.id !== post.id));
      if (activePopupPost?.id === post.id) {
        setActivePopupPost(null);
        setPopupVisible(false);
      }
      setConfirmDeletePost(null);
      if (editingPost?.id === post.id) {
        setShowSubmitModal(false);
        setEditingPost(null);
      }

      showToast("Evento eliminado");
      triggerReload();
    } finally {
      setDeletingPostId(null);
    }
  };

  const renderTemporalBadge = (status: TemporalStatus) => {
    if (status === "en_curso") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#18A878] text-white px-2.5 py-0.5 text-[10px] font-extrabold shadow-xs">
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
          En curso
        </span>
      );
    }
    if (status === "programado") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-extrabold">
          <CalendarSvgIcon className="w-3 h-3 shrink-0" />
          <span>Programado</span>
        </span>
      );
    }
    return (
      <span className="rounded-full bg-slate-200 text-slate-700 px-2.5 py-0.5 text-[10px] font-extrabold">
        Finalizado
      </span>
    );
  };

  return (
    <section className="space-y-3 pb-4">
      {/* Feedback toast */}
      {toastMessage && (
        <div
          role={toastIsError ? "alert" : "status"}
          className={`rounded-2xl px-4 py-3 text-xs font-semibold shadow-md ${
            toastIsError
              ? "bg-red-600 text-white"
              : "bg-[#0B1C38] text-white"
          }`}
        >
          {toastIsError ? "⚠️ " : "✓ "}
          {toastMessage}
        </div>
      )}

      {/* Top action bar */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleOpenSubmitModal}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#18A878] hover:bg-[#12855F] active:scale-[0.99] text-white py-2.5 px-3.5 text-xs font-extrabold shadow-xs transition cursor-pointer"
        >
          <span>＋</span>
          <span>Subir evento o noticia</span>
        </button>

        {activePopupPost && (
          <button
            type="button"
            onClick={() => setPopupVisible(true)}
            title="Ver aviso prioritario vigente"
            className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 py-2.5 px-3 text-xs font-bold transition shrink-0 cursor-pointer"
          >
            <BellSvgIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Prioritario</span>
          </button>
        )}

        <button
          type="button"
          onClick={triggerReload}
          disabled={loadingPosts}
          aria-label="Actualizar noticias"
          title="Actualizar"
          className="rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-[#0B1C38] py-2.5 px-3 text-xs font-bold transition shrink-0 cursor-pointer disabled:opacity-50"
        >
          ↻
        </button>
      </div>

      {/* Web Push notifications opt-in button */}
      <PushNotificationButton variant="banner" />

      {/* View switcher: Admin sees Publicadas / Pendientes; Neighbor sees Publicadas / Mis envíos */}
      {user && (
        <div
          role="tablist"
          aria-label="Vistas de VillaNoticias"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0B1C38]/8 border border-[#0B1C38]/15"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === "approved"}
            onClick={() => setSubView("approved")}
            className={`rounded-xl py-2 px-3 text-xs font-bold transition cursor-pointer ${
              subView === "approved"
                ? "bg-[#0B1C38] text-white shadow-xs"
                : "text-[#0B1C38] hover:bg-white/70"
            }`}
          >
            Publicadas ({approvedPosts.length})
          </button>

          {isAdmin ? (
            <button
              type="button"
              role="tab"
              aria-selected={subView === "pending"}
              onClick={() => setSubView("pending")}
              className={`rounded-xl py-2 px-3 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                subView === "pending"
                  ? "bg-amber-500 text-white shadow-xs"
                  : "text-[#0B1C38] hover:bg-white/70"
              }`}
            >
              <span>Pendientes</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                  subView === "pending"
                    ? "bg-white/25 text-white"
                    : "bg-amber-200 text-amber-950"
                }`}
              >
                {pendingPosts.length}
              </span>
            </button>
          ) : (
            <button
              type="button"
              role="tab"
              aria-selected={subView === "mine"}
              onClick={() => setSubView("mine")}
              className={`rounded-xl py-2 px-2.5 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                subView === "mine"
                  ? "bg-amber-500 text-white shadow-xs"
                  : "text-[#0B1C38] hover:bg-white/70"
              }`}
            >
              <span className="truncate">Mis envíos / Pendientes</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold shrink-0 ${
                  subView === "mine"
                    ? "bg-white/25 text-white"
                    : "bg-amber-200 text-amber-950"
                }`}
              >
                {myPendingCount > 0 ? myPendingCount : mySubmissions.length}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Category filters (shown in approved feed) */}
      {subView === "approved" && (
        <div className="space-y-1.5">
          <div
            role="tablist"
            aria-label="Filtrar noticias por categoría"
            className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === "todas"}
              onClick={() => setSelectedCategory("todas")}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border transition cursor-pointer ${
                selectedCategory === "todas"
                  ? "bg-[#0B1C38] text-white border-[#0B1C38]"
                  : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
              }`}
            >
              Todas
            </button>
            {CATEGORY_OPTIONS.map((cat) => {
              const active = selectedCategory === cat.value;
              return (
                <button
                  key={cat.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(cat.value)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border transition cursor-pointer ${
                    active
                      ? "bg-[#0B1C38] text-white border-[#0B1C38]"
                      : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {!loadingPosts && inProgressCount > 0 && (
            <div className="text-[11px] font-bold text-[#12855F] px-1">
              ● {inProgressCount} evento{inProgressCount === 1 ? "" : "s"} /
              noticia{inProgressCount === 1 ? "" : "s"} en curso ahora
              (mostrados primero)
            </div>
          )}
        </div>
      )}

      {/* Loading & Error states */}
      {loadingPosts && (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <span className="w-5 h-5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
          <span>Cargando noticias de Villa Carolina...</span>
        </div>
      )}

      {!loadingPosts && fetchError && subView === "approved" && (
        <div className="rounded-3xl bg-amber-50 border border-amber-200 p-4 space-y-2 text-xs text-amber-950">
          <p className="font-bold">
            No se pudieron cargar las noticias desde Supabase.
          </p>
          <p className="text-[11px] font-mono text-amber-900/80 break-words">
            {fetchError}
          </p>
          {!user && (
            <button
              type="button"
              onClick={openAuthModal}
              className="inline-flex rounded-xl bg-[#0B1C38] text-white px-3 py-2 text-[11px] font-bold cursor-pointer"
            >
              Iniciar sesión
            </button>
          )}
        </div>
      )}

      {/* APPROVED FEED (sorted: En curso -> Programado -> Finalizado) */}
      {!loadingPosts && !fetchError && subView === "approved" && (
        <div className="space-y-3">
          {sortedFilteredApproved.map((post) => {
            const temporal = getTemporalStatus(post, nowMs);
            const isActiveNow = temporal === "en_curso";
            const isFinished = temporal === "finalizado";

            return (
              <article
                key={post.id}
                className={`rounded-3xl bg-white border p-4 shadow-xs space-y-2.5 ${
                  post.is_important && !isFinished
                    ? "border-amber-400 ring-2 ring-red-200/70"
                    : isActiveNow
                      ? "border-[#18A878]/70 ring-2 ring-[#18A878]/15"
                      : isFinished
                        ? "border-slate-200/80 opacity-85"
                        : "border-slate-200/90"
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {post.is_important && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-red-600 to-amber-500 text-white px-2.5 py-0.5 text-[10px] font-extrabold shadow-xs">
                        <SirenBeaconIcon className="w-3 h-3 shrink-0" />
                        <span>Importante</span>
                      </span>
                    )}
                    {renderTemporalBadge(temporal)}
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        CATEGORY_STYLES[post.category]
                      }`}
                    >
                      {CATEGORY_LABELS[post.category]}
                    </span>
                    {post.is_popup && isActiveNow && !post.is_important && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0B1C38] text-white px-2 py-0.5 text-[10px] font-bold">
                        <MegaphoneSvgIcon className="w-3 h-3 shrink-0" />
                        <span>Prioritario</span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-slate-400 font-medium">
                      {formatDateTimeEs(post.created_at)}
                    </span>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(post)}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-100 hover:bg-slate-200 text-[#0B1C38] px-2 py-0.5 text-[10px] font-bold transition cursor-pointer"
                        >
                          <PencilEditSvgIcon className="w-3 h-3 shrink-0" />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingPostId === post.id}
                          onClick={() => setConfirmDeletePost(post)}
                          className="inline-flex items-center gap-1 rounded-full bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 px-2 py-0.5 text-[10px] font-bold transition cursor-pointer disabled:opacity-50"
                        >
                          <TrashBinLidIcon className="w-3 h-3 shrink-0" />
                          <span>Eliminar</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <h3 className="text-sm font-extrabold text-[#0B1C38] leading-snug">
                  {post.title}
                </h3>

                {post.author_id && newsAuthors[post.author_id] && (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <UserAvatar
                      avatarUrl={
                        post.author_id === user?.id
                          ? resolveUserAvatarUrl(
                              profile,
                              user?.user_metadata as
                                | Record<string, unknown>
                                | undefined
                            ) ?? newsAuthors[post.author_id]?.avatar_url
                          : newsAuthors[post.author_id]?.avatar_url
                      }
                      name={newsAuthors[post.author_id]?.full_name ?? "Vecino"}
                      size="xs"
                      isAdmin={newsAuthors[post.author_id]?.role === "admin"}
                    />
                    <span>
                      Por{" "}
                      <strong className="text-[#0B1C38]">
                        {newsAuthors[post.author_id]?.full_name || "Vecino"}
                      </strong>
                    </span>
                  </div>
                )}

                {post.location && (
                  <p className="text-[11px] font-bold text-[#12855F] flex items-center gap-1">
                    <MapPinSvgIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{post.location}</span>
                  </p>
                )}

                {post.description && (
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                    {post.description}
                  </p>
                )}

                {post.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={post.image_url}
                    alt={`Imagen de ${post.title}`}
                    loading="lazy"
                    className="w-full max-h-56 object-cover rounded-2xl border border-slate-200 bg-slate-50"
                  />
                )}

                <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
                  <span className="text-slate-500 font-medium">
                    ▶ Inicio:{" "}
                    <strong className="text-[#0B1C38]">
                      {formatDateTimeEs(post.starts_at ?? post.created_at)}
                    </strong>
                  </span>
                  <span
                    className={`font-semibold ${
                      isFinished
                        ? "text-slate-400"
                        : isActiveNow
                          ? "text-[#12855F]"
                          : "text-indigo-700"
                    }`}
                  >
                    ⏱ Fin: {formatDateTimeEs(post.expires_at)}
                  </span>
                </div>
              </article>
            );
          })}

          {sortedFilteredApproved.length === 0 && (
            <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-2">
              <div className="text-2xl">📰</div>
              <p className="text-xs font-bold text-[#0B1C38]">
                No hay noticias publicadas
                {selectedCategory !== "todas"
                  ? ` en ${CATEGORY_LABELS[selectedCategory]}`
                  : ""}{" "}
                todavía.
              </p>
              <p className="text-[11px] text-slate-500">
                Usa el botón &quot;Subir evento o noticia&quot; para compartir
                información con Villa Carolina.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ADMIN PENDING REVIEW QUEUE */}
      {!loadingPosts && isAdmin && subView === "pending" && (
        <div className="space-y-3">
          {pendingError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 font-semibold">
              Error al cargar pendientes: {pendingError}
            </div>
          )}

          {sortedPending.map((post) => {
            const busy = moderatingId === post.id;
            const makePopup = Boolean(pendingPopupChoices[post.id]);
            const temporal = getTemporalStatus(post, nowMs);

            return (
              <article
                key={post.id}
                className="rounded-3xl bg-white border-2 border-amber-200 p-4 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="rounded-full bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold">
                      ⏳ Pendiente
                    </span>
                    {renderTemporalBadge(temporal)}
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        CATEGORY_STYLES[post.category]
                      }`}
                    >
                      {CATEGORY_LABELS[post.category]}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {formatDateTimeEs(post.created_at)}
                  </span>
                </div>

                <h3 className="text-sm font-extrabold text-[#0B1C38]">
                  {post.title}
                </h3>

                {post.description && (
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                    {post.description}
                  </p>
                )}

                {post.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={post.image_url}
                    alt={`Imagen de ${post.title}`}
                    loading="lazy"
                    className="w-full max-h-52 object-cover rounded-2xl border border-slate-200 bg-slate-50"
                  />
                )}

                <div className="text-[11px] font-semibold text-slate-600 space-y-0.5">
                  <div>
                    ▶ Inicia desde:{" "}
                    <span className="text-[#0B1C38]">
                      {formatDateTimeEs(post.starts_at ?? post.created_at)}
                    </span>
                  </div>
                  <div>
                    ⏱ Finaliza hasta:{" "}
                    <span className="text-[#0B1C38]">
                      {formatDateTimeEs(post.expires_at)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-bold text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(pendingImportantChoices[post.id])}
                      onChange={(e) =>
                        setPendingImportantChoices((prev) => ({
                          ...prev,
                          [post.id]: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-red-600 rounded"
                    />
                    <span className="inline-flex items-center gap-1.5">
                      <SirenBeaconIcon className="w-3.5 h-3.5 shrink-0 text-red-600" />
                      <span>
                        Marcar como evento importante (ventana emergente al abrir
                        la app)
                      </span>
                    </span>
                  </label>

                  <label className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-semibold text-[#0B1C38] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={makePopup}
                      onChange={(e) =>
                        setPendingPopupChoices((prev) => ({
                          ...prev,
                          [post.id]: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-[#0B1C38] rounded"
                    />
                    <span>Mostrar como pop-up prioritario al aprobar</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleModerate(post.id, "approved")}
                    className="rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-2.5 text-xs font-extrabold transition cursor-pointer"
                  >
                    {busy ? "Guardando..." : "✓ Aprobar"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setRejectingNewsPost(post)}
                    className="rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 py-2.5 text-xs font-extrabold transition cursor-pointer"
                  >
                    ✕ Rechazar
                  </button>
                </div>
              </article>
            );
          })}

          {sortedPending.length === 0 && !pendingError && (
            <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-1.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-[#12855F] mx-auto flex items-center justify-center">
                <CheckCircleSvgIcon className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-[#0B1C38]">
                No hay solicitudes pendientes de revisión.
              </p>
              <p className="text-[11px] text-slate-500">
                Aquí aparecerán los eventos y noticias enviados por vecinos.
              </p>
            </div>
          )}
        </div>
      )}

      {/* NEIGHBOR SUBMISSIONS ("Mis envíos / Pendientes") */}
      {!loadingPosts && user && !isAdmin && subView === "mine" && (
        <div className="space-y-3">
          {mySubmissionsError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 font-semibold">
              Error al consultar tus envíos: {mySubmissionsError}
            </div>
          )}

          {sortedMySubmissions.map((post) => {
            const temporal = getTemporalStatus(post, nowMs);

            return (
              <article
                key={post.id}
                className={`rounded-3xl bg-white border p-4 shadow-xs space-y-2.5 ${
                  post.status === "pending"
                    ? "border-amber-300 ring-1 ring-amber-200/70"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {post.status === "pending" && (
                      <span className="rounded-full bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold">
                        ⏳ Pendiente de revisión
                      </span>
                    )}
                    {post.status === "approved" && (
                      <span className="rounded-full bg-[#18A878]/15 text-[#12855F] border border-[#18A878]/30 px-2.5 py-0.5 text-[10px] font-extrabold">
                        ✓ Aprobado y publicado
                      </span>
                    )}
                    {post.status === "rejected" && (
                      <span className="rounded-full bg-red-100 text-red-800 border border-red-200 px-2.5 py-0.5 text-[10px] font-extrabold">
                        ✕ No aprobado
                      </span>
                    )}
                    {renderTemporalBadge(temporal)}
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        CATEGORY_STYLES[post.category]
                      }`}
                    >
                      {CATEGORY_LABELS[post.category]}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {formatDateTimeEs(post.created_at)}
                  </span>
                </div>

                <h3 className="text-sm font-extrabold text-[#0B1C38]">
                  {post.title}
                </h3>

                {post.description && (
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                    {post.description}
                  </p>
                )}

                {post.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={post.image_url}
                    alt={`Imagen de ${post.title}`}
                    loading="lazy"
                    className="w-full max-h-48 object-cover rounded-2xl border border-slate-200 bg-slate-50"
                  />
                )}

                <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    ▶ Inicio:{" "}
                    <strong className="text-[#0B1C38]">
                      {formatDateTimeEs(post.starts_at ?? post.created_at)}
                    </strong>
                  </span>
                  <span>
                    ⏱ Fin:{" "}
                    <strong className="text-[#0B1C38]">
                      {formatDateTimeEs(post.expires_at)}
                    </strong>
                  </span>
                </div>

                {post.status === "pending" && (
                  <p className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 text-[11px] text-amber-950">
                    Un administrador revisará esta publicación para aprobarla y
                    hacerla visible a todo Villa Carolina.
                  </p>
                )}
              </article>
            );
          })}

          {sortedMySubmissions.length === 0 && !mySubmissionsError && (
            <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-1.5">
              <div className="w-10 h-10 rounded-2xl bg-slate-100 text-[#0B1C38] mx-auto flex items-center justify-center">
                <NewspaperSvgIcon className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-[#0B1C38]">
                Aún no has enviado eventos ni noticias.
              </p>
              <p className="text-[11px] text-slate-500">
                Cuando subas uno, aparecerá aquí con estado &quot;Pendiente de
                revisión&quot; hasta que un administrador lo apruebe.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ACTIVE PRIORITY POP-UP MODAL (en_curso & is_popup = true) */}
      {popupVisible && activePopupPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="priority-news-title"
          onClick={handleClosePopup}
        >
          <div
            className="relative w-full max-w-sm rounded-3xl bg-white border border-amber-200 shadow-2xl overflow-hidden max-h-[85dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-[#0B1C38] to-[#13315c] text-white px-5 py-4 pr-12 shrink-0">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 text-[#0B1C38] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide mb-1.5">
                <MegaphoneSvgIcon className="w-3 h-3 shrink-0" />
                <span>Aviso Prioritario · En curso</span>
              </div>
              <h3
                id="priority-news-title"
                className="text-base font-extrabold leading-snug"
              >
                {activePopupPost.title}
              </h3>
            </div>

            <button
              type="button"
              onClick={handleClosePopup}
              aria-label="Cerrar noticia prioritaria"
              className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-sm font-bold cursor-pointer"
            >
              ✕
            </button>

            <div className="p-5 space-y-3.5 overflow-y-auto">
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-bold text-[11px] ${
                    CATEGORY_STYLES[activePopupPost.category]
                  }`}
                >
                  {CATEGORY_LABELS[activePopupPost.category]}
                </span>
                <span className="text-slate-500 font-semibold text-[11px]">
                  Hasta {formatDateTimeEs(activePopupPost.expires_at)}
                </span>
              </div>

              {activePopupPost.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activePopupPost.image_url}
                  alt={activePopupPost.title}
                  className="w-full max-h-44 object-cover rounded-2xl border border-slate-200"
                />
              )}

              {activePopupPost.description && (
                <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                  {activePopupPost.description}
                </p>
              )}

              <button
                type="button"
                onClick={handleClosePopup}
                className="w-full rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white py-2.5 text-xs font-extrabold transition cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SUBIR EVENTO O NOTICIA */}
      {showSubmitModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-news-title"
          onClick={() => setShowSubmitModal(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="submit-news-title"
                  className="text-base font-extrabold text-[#0B1C38] inline-flex items-center gap-1.5"
                >
                  {editingPost ? (
                    <>
                      <PencilEditSvgIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
                      <span>Editar evento o noticia</span>
                    </>
                  ) : (
                    <>
                      <NewspaperSvgIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
                      <span>Subir evento o noticia</span>
                    </>
                  )}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingPost
                    ? "Modifica los detalles o marca el evento como Importante para avisar a los vecinos."
                    : isAdmin
                      ? "Como Admin puedes publicar aprobado de inmediato y marcar eventos importantes."
                      : "Tu publicación pasará a revisión de un Admin antes de publicarse."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                aria-label="Cerrar formulario"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold break-words"
              >
                ⚠️ {formError}
              </div>
            )}

            <form onSubmit={handleSubmitNews} className="space-y-3.5">
              <div>
                <label
                  htmlFor="news-title"
                  className="block text-xs font-bold text-[#0B1C38] mb-1"
                >
                  Nombre del evento o noticia *
                </label>
                <input
                  id="news-title"
                  type="text"
                  required
                  maxLength={120}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ej. Jornada de limpieza en el Parque Villa Carolina"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                />
              </div>

              <div>
                <label
                  htmlFor="news-description"
                  className="block text-xs font-bold text-[#0B1C38] mb-1"
                >
                  Descripción breve *
                </label>
                <textarea
                  id="news-description"
                  required
                  rows={3}
                  maxLength={500}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Describe los detalles principales, lugar y recomendaciones para los vecinos..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878] resize-none"
                />
              </div>

              <div>
                <label
                  htmlFor="news-location"
                  className="block text-xs font-bold text-[#0B1C38] mb-1"
                >
                  Lugar del evento (opcional)
                </label>
                <input
                  id="news-location"
                  type="text"
                  maxLength={120}
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  placeholder="Ej. Parque Villa Carolina / Cancha múltiple"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                />
              </div>

              <div>
                <label
                  htmlFor="news-category"
                  className="block text-xs font-bold text-[#0B1C38] mb-1"
                >
                  Categoría *
                </label>
                <select
                  id="news-category"
                  value={formCategory}
                  onChange={(e) =>
                    setFormCategory(e.target.value as NewsCategory)
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Start and End date/time */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="news-starts"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Inicia desde *
                  </label>
                  <input
                    id="news-starts"
                    type="datetime-local"
                    required
                    value={formStartsAt}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setFormStartsAt(nextStart);
                      setFormError(null);
                      if (
                        nextStart &&
                        formExpiresAt &&
                        new Date(formExpiresAt).getTime() <=
                          new Date(nextStart).getTime()
                      ) {
                        setFormExpiresAt(addHoursToInput(nextStart, 2));
                      }
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="news-expires"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Finaliza hasta *
                  </label>
                  <input
                    id="news-expires"
                    type="datetime-local"
                    required
                    min={formStartsAt}
                    value={formExpiresAt}
                    onChange={(e) => {
                      setFormExpiresAt(e.target.value);
                      setFormError(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>
              </div>

              {/* Quick duration presets relative to Inicia desde */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-semibold text-slate-500">
                  Duración desde inicio:
                </span>
                {[
                  { label: "+2 h", hours: 2 },
                  { label: "+6 h", hours: 6 },
                  { label: "+24 h", hours: 24 },
                  { label: "+3 días", hours: 72 },
                  { label: "+7 días", hours: 168 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setFormExpiresAt(
                        addHoursToInput(formStartsAt, preset.hours)
                      );
                      setFormError(null);
                    }}
                    className="rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1 text-[10px] font-bold transition cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <ImagePickerField
                label="Imagen referente (opcional)"
                file={formFile}
                previewUrl={formPreviewUrl}
                disabled={submitting}
                onChange={(nextFile, nextPreview) => {
                  setFormFile(nextFile);
                  setFormPreviewUrl(nextPreview);
                }}
                onError={setFormError}
              />

              {/* Admin-only publish controls */}
              {isAdmin && (
                <div className="rounded-2xl bg-[#0B1C38]/5 border border-[#0B1C38]/15 p-3.5 space-y-2.5">
                  <div className="text-[11px] font-extrabold text-[#0B1C38]">
                    Opciones de [Admin]
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1C38] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adminApproveNow}
                      onChange={(e) => {
                        setAdminApproveNow(e.target.checked);
                        if (!e.target.checked) {
                          setAdminMakePopup(false);
                          setAdminMakeImportant(false);
                        }
                      }}
                      className="w-4 h-4 accent-[#18A878]"
                    />
                    <span>Publicar aprobado de inmediato</span>
                  </label>

                  {adminApproveNow && (
                    <>
                      <label className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2.5 text-xs font-bold text-amber-950 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={adminMakeImportant}
                          onChange={(e) =>
                            setAdminMakeImportant(e.target.checked)
                          }
                          className="w-4 h-4 mt-0.5 accent-red-600 shrink-0"
                        />
                        <span className="leading-snug inline-flex items-center gap-1.5">
                          <SirenBeaconIcon className="w-3.5 h-3.5 shrink-0 text-red-600" />
                          <span>
                            Marcar como evento importante (ventana emergente al
                            abrir la app)
                          </span>
                        </span>
                      </label>

                      <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1C38] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={adminMakePopup}
                          onChange={(e) => setAdminMakePopup(e.target.checked)}
                          className="w-4 h-4 accent-[#0B1C38]"
                        />
                        <span>
                          Activar como pop-up prioritario dentro de
                          VillaNoticias
                        </span>
                      </label>
                    </>
                  )}
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-[11px] text-red-800 font-semibold break-words"
                >
                  ⚠️ {formError}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowSubmitModal(false);
                    setEditingPost(null);
                  }}
                  className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 px-4 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-60 text-white py-3 px-4 text-xs font-extrabold transition cursor-pointer"
                >
                  {submitting
                    ? "Guardando..."
                    : editingPost
                      ? "Guardar cambios"
                      : isAdmin && adminApproveNow
                        ? "Publicar ahora"
                        : "Enviar a aprobación"}
                </button>
              </div>

              {isAdmin && editingPost && (
                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={submitting || deletingPostId === editingPost.id}
                    onClick={() => setConfirmDeletePost(editingPost)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 py-2.5 px-4 text-xs font-extrabold transition cursor-pointer"
                  >
                    <TrashBinLidIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Eliminar evento</span>
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* ADMIN CONFIRM DELETE EVENT MODAL */}
      {isAdmin && confirmDeletePost && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B1C38]/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-news-title"
          onClick={() =>
            deletingPostId !== confirmDeletePost.id &&
            setConfirmDeletePost(null)
          }
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white border border-red-200 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 mx-auto flex items-center justify-center text-red-600">
                <TrashBinLidIcon className="w-6 h-6" />
              </div>
              <h3
                id="confirm-delete-news-title"
                className="text-base font-extrabold text-[#0B1C38]"
              >
                ¿Estás seguro de eliminar este evento permanentemente?
              </h3>
              <p className="text-xs font-bold text-red-700 line-clamp-2">
                &ldquo;{confirmDeletePost.title}&rdquo;
              </p>
              <p className="text-[11px] text-slate-500">
                Esta acción eliminará la publicación y su imagen de
                VillaNoticias.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={deletingPostId === confirmDeletePost.id}
                onClick={() => setConfirmDeletePost(null)}
                className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingPostId === confirmDeletePost.id}
                onClick={() => void handleDeleteNews(confirmDeletePost)}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white py-2.5 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-60"
              >
                {deletingPostId === confirmDeletePost.id
                  ? "Eliminando..."
                  : "Sí, eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Rejection Reason Modal for pending VillaNoticias */}
      <RejectReasonModal
        open={Boolean(rejectingNewsPost)}
        itemType="news_post"
        itemTitle={rejectingNewsPost?.title ?? ""}
        itemCategory={
          rejectingNewsPost
            ? `VillaNoticias · ${CATEGORY_LABELS[rejectingNewsPost.category]}`
            : null
        }
        busy={
          Boolean(rejectingNewsPost) && moderatingId === rejectingNewsPost?.id
        }
        onCancel={() => setRejectingNewsPost(null)}
        onConfirm={async (reason) => {
          if (!rejectingNewsPost) return;
          const post = rejectingNewsPost;
          await handleModerate(post.id, "rejected", reason);
          setRejectingNewsPost(null);
        }}
      />
    </section>
  );
}
