"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { ImagePickerField } from "@/components/ImagePickerField";
import {
  REWARD_ICON_OPTIONS,
  generateCouponCode,
  resolveNeighborRank,
  type RewardItem,
  type RewardRedemption,
} from "@/lib/gamification";
import {
  CheckCircleSvgIcon,
  ClipboardSvgIcon,
  GiftSvgIcon,
  NeighborRankIcon,
  PencilEditSvgIcon,
  StarSvgIcon,
  TicketSvgIcon,
} from "@/components/icons/VillaIcons";

const STORAGE_BUCKET = "villaconecta-media";

type BenefitsSubTab = "catalog" | "coupons";

function formatDateTimeEs(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function normalizeReward(row: Record<string, unknown>): RewardItem {
  return {
    id: String(row.id ?? ""),
    business_name: String(row.business_name ?? "Comercio aliado"),
    title: String(row.title ?? "Beneficio vecinal"),
    description: typeof row.description === "string" ? row.description : null,
    points_cost: Math.max(1, Number(row.points_cost ?? 50) || 50),
    image_url: typeof row.image_url === "string" ? row.image_url : null,
    icon: typeof row.icon === "string" ? row.icon : "🎁",
    is_active: row.is_active !== false,
    created_by: typeof row.created_by === "string" ? row.created_by : null,
    created_at:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
  };
}

function normalizeRedemption(
  row: Record<string, unknown>,
  rewardsMap: Record<string, RewardItem>
): RewardRedemption {
  const rewardId = String(row.reward_id ?? "");
  const nestedReward =
    row.rewards && typeof row.rewards === "object"
      ? normalizeReward(row.rewards as Record<string, unknown>)
      : rewardsMap[rewardId] ?? null;

  return {
    id: String(row.id ?? ""),
    reward_id: rewardId,
    user_id: String(row.user_id ?? ""),
    code: String(row.code ?? ""),
    points_spent: Math.max(0, Number(row.points_spent ?? 0) || 0),
    status: row.status === "used" ? "used" : "active",
    used_at: typeof row.used_at === "string" ? row.used_at : null,
    created_at:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
    reward: nestedReward,
  };
}

export function VillaBeneficiosTab() {
  const { user, profile, openAuthModal, refreshProfile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const userPoints = Math.max(0, Number(profile?.points ?? 0) || 0);
  const rank = resolveNeighborRank(userPoints, profile?.neighborhood_role);
  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    "Vecino de Villa Carolina";

  const [subTab, setSubTab] = useState<BenefitsSubTab>("catalog");
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const [toastIsError, setToastIsError] = useState(false);

  // Redemption confirmation & Digital Coupon modal
  const [confirmReward, setConfirmReward] = useState<RewardItem | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  const [activeCoupon, setActiveCoupon] = useState<RewardRedemption | null>(
    null
  );
  const [confirmMarkUsed, setConfirmMarkUsed] = useState(false);
  const [markingUsed, setMarkingUsed] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Admin Create/Edit Alliance modal
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [editingReward, setEditingReward] = useState<RewardItem | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [rewardTitle, setRewardTitle] = useState("");
  const [rewardDesc, setRewardDesc] = useState("");
  const [pointsCost, setPointsCost] = useState("100");
  const [rewardIcon, setRewardIcon] = useState<string>("🥐");
  const [rewardActive, setRewardActive] = useState(true);
  const [rewardFile, setRewardFile] = useState<File | null>(null);
  const [rewardPreviewUrl, setRewardPreviewUrl] = useState("");
  const [savingReward, setSavingReward] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const showToast = useCallback((msg: string, isErr = false) => {
    setToastIsError(isErr);
    setToast(msg);
    window.setTimeout(() => setToast(null), 5000);
  }, []);

  const triggerReload = useCallback(() => {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }, []);

  // Load rewards catalog + user's redeemed coupons
  useEffect(() => {
    let active = true;

    const loadData = async () => {
      try {
        const rewardsQuery = supabase
          .from("rewards")
          .select("*")
          .order("is_active", { ascending: false })
          .order("points_cost", { ascending: true });

        const { data: rewardsData, error: rewardsErr } = await rewardsQuery;
        if (!active) return;

        if (rewardsErr) {
          setFetchError(rewardsErr.message);
          setRewards([]);
          setRedemptions([]);
          return;
        }

        setFetchError(null);
        const normalizedRewards = (
          (rewardsData ?? []) as Record<string, unknown>[]
        ).map(normalizeReward);

        const visibleRewards = isAdmin
          ? normalizedRewards
          : normalizedRewards.filter((r) => r.is_active);
        setRewards(visibleRewards);

        const rewardsMap: Record<string, RewardItem> = {};
        for (const r of normalizedRewards) {
          rewardsMap[r.id] = r;
        }

        if (user?.id) {
          const { data: redData } = await supabase
            .from("reward_redemptions")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false });

          if (!active) return;

          if (Array.isArray(redData)) {
            const normalizedRedemptions = (
              redData as Record<string, unknown>[]
            ).map((row) => normalizeRedemption(row, rewardsMap));
            setRedemptions(normalizedRedemptions);
          } else {
            setRedemptions([]);
          }
        } else {
          setRedemptions([]);
        }
      } catch (err) {
        if (active) {
          setFetchError(
            err instanceof Error
              ? err.message
              : "No se pudo cargar VillaBeneficios."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadData();
    return () => {
      active = false;
    };
  }, [user?.id, isAdmin, reloadTick]);

  const activeCouponsCount = useMemo(
    () => redemptions.filter((r) => r.status === "active").length,
    [redemptions]
  );

  const sortedRedemptions = useMemo(() => {
    return [...redemptions].sort((a, b) => {
      if (a.status !== b.status) return a.status === "active" ? -1 : 1;
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });
  }, [redemptions]);

  // Open Admin Create modal
  const handleOpenCreateModal = () => {
    if (!isAdmin) return;
    setEditingReward(null);
    setBusinessName("");
    setRewardTitle("");
    setRewardDesc("");
    setPointsCost("100");
    setRewardIcon("🥐");
    setRewardActive(true);
    setRewardFile(null);
    if (rewardPreviewUrl && rewardPreviewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(rewardPreviewUrl);
    }
    setRewardPreviewUrl("");
    setAdminError(null);
    setShowAdminModal(true);
  };

  // Open Admin Edit modal
  const handleOpenEditModal = (item: RewardItem) => {
    if (!isAdmin) return;
    setEditingReward(item);
    setBusinessName(item.business_name);
    setRewardTitle(item.title);
    setRewardDesc(item.description ?? "");
    setPointsCost(String(item.points_cost));
    setRewardIcon(item.icon || "🎁");
    setRewardActive(item.is_active);
    setRewardFile(null);
    if (rewardPreviewUrl && rewardPreviewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(rewardPreviewUrl);
    }
    setRewardPreviewUrl(item.image_url ?? "");
    setAdminError(null);
    setShowAdminModal(true);
  };

  // Save reward (create or update)
  const handleSaveReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !user) return;

    const cleanBusiness = businessName.trim();
    const cleanTitle = rewardTitle.trim();
    const cleanDesc = rewardDesc.trim();
    const parsedCost = Math.floor(Number(pointsCost));

    if (!cleanBusiness || !cleanTitle) {
      setAdminError("Ingresa el nombre del negocio y el título del bono.");
      return;
    }
    if (!Number.isFinite(parsedCost) || parsedCost <= 0) {
      setAdminError("El costo en puntos debe ser un número mayor a 0.");
      return;
    }

    setSavingReward(true);
    setAdminError(null);

    try {
      let imageUrl: string | null = editingReward
        ? rewardPreviewUrl
          ? editingReward.image_url
          : null
        : null;

      if (rewardFile) {
        const ext = rewardFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeName = rewardFile.name
          .replace(/[^a-zA-Z0-9._-]/g, "_")
          .slice(0, 48);
        const filePath = `rewards/${user.id}/${Date.now()}-${safeName || `reward.${ext}`}`;

        const { error: uploadErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(filePath, rewardFile, {
            cacheControl: "3600",
            contentType: rewardFile.type || "image/jpeg",
            upsert: false,
          });

        if (uploadErr) {
          setAdminError(
            `No se pudo subir la imagen a ${STORAGE_BUCKET}: ${uploadErr.message}`
          );
          return;
        }

        const { data: pubData } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(filePath);
        imageUrl = pubData.publicUrl;
      }

      const payload = {
        business_name: cleanBusiness,
        title: cleanTitle,
        description: cleanDesc || null,
        points_cost: parsedCost,
        icon: rewardIcon || "🎁",
        image_url: imageUrl,
        is_active: rewardActive,
      };

      const { error: saveErr } = editingReward
        ? await supabase
            .from("rewards")
            .update(payload)
            .eq("id", editingReward.id)
        : await supabase.from("rewards").insert({
            ...payload,
            created_by: user.id,
          });

      if (saveErr) {
        setAdminError(`Error al guardar la alianza: ${saveErr.message}`);
        return;
      }

      setShowAdminModal(false);
      setEditingReward(null);
      showToast(
        editingReward
          ? "Alianza actualizada correctamente."
          : "¡Nueva alianza publicada en VillaBeneficios!"
      );
      triggerReload();
    } finally {
      setSavingReward(false);
    }
  };

  // Admin quick toggle active/paused
  const handleToggleRewardActive = async (item: RewardItem) => {
    if (!isAdmin) return;
    setTogglingId(item.id);
    try {
      const nextActive = !item.is_active;
      const { error } = await supabase
        .from("rewards")
        .update({ is_active: nextActive })
        .eq("id", item.id);

      if (error) {
        showToast(`No se pudo actualizar el estado: ${error.message}`, true);
        return;
      }

      setRewards((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, is_active: nextActive } : r))
      );
      showToast(
        nextActive
          ? `"${item.business_name}" activado en el catálogo.`
          : `"${item.business_name}" pausado.`
      );
    } finally {
      setTogglingId(null);
    }
  };

  // Redeem a reward: prefer atomic RPC `redeem_reward`, with safe client fallback
  const handleConfirmRedeem = async () => {
    if (!user || !confirmReward) return;
    if (userPoints < confirmReward.points_cost) {
      showToast("No tienes puntos suficientes para este bono.", true);
      setConfirmReward(null);
      return;
    }

    setRedeeming(true);
    try {
      const targetReward = confirmReward;
      let createdRedemption: RewardRedemption | null = null;

      // 1. Try atomic Postgres RPC first
      const { data: rpcData, error: rpcErr } = await supabase.rpc(
        "redeem_reward",
        { p_reward_id: targetReward.id }
      );

      if (!rpcErr && rpcData) {
        const row = (
          Array.isArray(rpcData) ? rpcData[0] : rpcData
        ) as Record<string, unknown>;
        createdRedemption = normalizeRedemption(row, {
          [targetReward.id]: targetReward,
        });
      } else if (
        rpcErr &&
        !rpcErr.message.toLowerCase().includes("function") &&
        !rpcErr.message.toLowerCase().includes("could not find")
      ) {
        // Real business error from RPC (e.g. insufficient points)
        showToast(rpcErr.message, true);
        return;
      } else {
        // 2. Fallback if RPC is not deployed yet
        const nextPoints = Math.max(0, userPoints - targetReward.points_cost);
        const nextRole = resolveNeighborRank(nextPoints).label;
        let { error: deductErr } = await supabase
          .from("profiles")
          .update({ points: nextPoints, neighborhood_role: nextRole })
          .eq("id", user.id);

        if (
          deductErr &&
          deductErr.message.toLowerCase().includes("neighborhood_role")
        ) {
          const retry = await supabase
            .from("profiles")
            .update({ points: nextPoints })
            .eq("id", user.id);
          deductErr = retry.error;
        }

        if (deductErr) {
          showToast(
            `No se pudieron descontar tus puntos: ${deductErr.message}`,
            true
          );
          return;
        }

        const code = generateCouponCode();
        const { data: insData, error: insErr } = await supabase
          .from("reward_redemptions")
          .insert({
            reward_id: targetReward.id,
            user_id: user.id,
            code,
            points_spent: targetReward.points_cost,
            status: "active",
          })
          .select("*")
          .single();

        if (insErr || !insData) {
          // Attempt rollback of points if insert failed
          await supabase
            .from("profiles")
            .update({ points: userPoints })
            .eq("id", user.id);
          showToast(
            `No se pudo emitir el cupón: ${insErr?.message ?? "Error desconocido"}`,
            true
          );
          return;
        }

        createdRedemption = normalizeRedemption(
          insData as Record<string, unknown>,
          { [targetReward.id]: targetReward }
        );
      }

      await refreshProfile();
      setConfirmReward(null);

      if (createdRedemption) {
        setRedemptions((prev) => [createdRedemption!, ...prev]);
        setConfirmMarkUsed(false);
        setCopiedCode(false);
        setActiveCoupon(createdRedemption);
        showToast(
          `¡Cupón ${createdRedemption.code} generado! Muéstralo en ${targetReward.business_name}.`
        );
      }
    } finally {
      setRedeeming(false);
    }
  };

  // Mark digital coupon as used in store
  const handleMarkCouponUsed = async (coupon: RewardRedemption) => {
    if (!user || coupon.status === "used") return;
    setMarkingUsed(true);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from("reward_redemptions")
        .update({ status: "used", used_at: nowIso })
        .eq("id", coupon.id)
        .eq("user_id", user.id);

      if (error) {
        showToast(`No se pudo marcar como usado: ${error.message}`, true);
        return;
      }

      const updated: RewardRedemption = {
        ...coupon,
        status: "used",
        used_at: nowIso,
      };
      setActiveCoupon(updated);
      setConfirmMarkUsed(false);
      setRedemptions((prev) =>
        prev.map((r) => (r.id === coupon.id ? updated : r))
      );
      showToast(`Cupón ${coupon.code} marcado como usado en tienda.`);
    } finally {
      setMarkingUsed(false);
    }
  };

  const handleCopyCouponCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <section className="space-y-3 pb-4">
      {/* Feedback toast */}
      {toast && (
        <div
          role={toastIsError ? "alert" : "status"}
          className={`rounded-2xl px-4 py-3 text-xs font-semibold shadow-md ${
            toastIsError
              ? "bg-red-600 text-white"
              : "bg-[#0B1C38] text-white"
          }`}
        >
          {toastIsError ? "⚠️ " : "✓ "}
          {toast}
        </div>
      )}

      {/* Hero Points + Neighbor Rank Card */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0B1C38] via-[#122b54] to-[#0e4244] text-white p-4 shadow-md space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
              <GiftSvgIcon className="w-3 h-3 shrink-0" />
              <span>VillaBeneficios</span>
            </span>
            <h2 className="text-base font-extrabold mt-1 leading-snug">
              Alianzas y Bonos del Barrio
            </h2>
          </div>

          {user && (
            <div className="text-right shrink-0 rounded-2xl bg-white/10 border border-white/15 px-3 py-1.5">
              <div className="text-[10px] text-emerald-200 font-bold uppercase">
                Tus puntos
              </div>
              <div className="text-lg font-black leading-tight text-white">
                {userPoints}{" "}
                <span className="text-xs font-bold text-emerald-300">pts</span>
              </div>
            </div>
          )}
        </div>

        {user ? (
          <div className="rounded-2xl bg-white/10 border border-white/15 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${rank.darkBadgeClass}`}
              >
                <NeighborRankIcon
                  rankId={rank.id}
                  className="w-3.5 h-3.5 shrink-0"
                />
                <span>{rank.label}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-200">
                {rank.nextRankPoints !== null && rank.nextRankId ? (
                  <>
                    <span>Faltan {rank.pointsRemaining} pts para</span>
                    <NeighborRankIcon
                      rankId={rank.nextRankId}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                    <span>{rank.nextRankLabel}</span>
                  </>
                ) : (
                  <>
                    <NeighborRankIcon
                      rankId="lider_villa_carolina"
                      className="w-3.5 h-3.5 shrink-0"
                    />
                    <span>¡Rango máximo alcanzado!</span>
                  </>
                )}
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#18A878] to-emerald-300 transition-all duration-500"
                style={{ width: `${rank.progressPercent}%` }}
              />
            </div>

            <p className="text-[10.5px] text-slate-200 leading-snug">
              Ganas <strong>+50 pts</strong> por cada reporte aprobado y{" "}
              <strong>+100 pts</strong> cuando recoges basura o escombros por
              cuenta propia (&quot;La recogí yo&quot;) y se aprueba como
              resuelto en <strong>MapasConecta</strong>.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-white/10 border border-white/15 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-[11px] text-slate-100 leading-relaxed">
              Inicia sesión para acumular <strong>+50 pts</strong> por reporte
              aprobado y <strong>+100 pts</strong> por recolección propia
              aprobada, subir de rol vecinal y canjear cupones locales.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="shrink-0 rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white px-3.5 py-2 text-xs font-extrabold shadow-xs transition cursor-pointer"
            >
              Ingresar
            </button>
          </div>
        )}
      </div>

      {/* Admin Action Bar + Refresh */}
      <div className="flex items-center gap-2">
        {isAdmin && (
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#18A878] hover:bg-[#12855F] active:scale-[0.99] text-white py-2.5 px-3.5 text-xs font-extrabold shadow-xs transition cursor-pointer"
          >
            <span>＋</span>
            <span>Nueva Alianza / Bono</span>
          </button>
        )}

        {/* Sub-tab switcher: Catalogo vs Mis Cupones */}
        <div
          role="tablist"
          aria-label="Secciones de VillaBeneficios"
          className={`grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#0B1C38]/8 border border-[#0B1C38]/15 ${
            isAdmin ? "shrink-0" : "flex-1"
          }`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "catalog"}
            onClick={() => setSubTab("catalog")}
            className={`rounded-xl py-1.5 px-3 text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              subTab === "catalog"
                ? "bg-[#0B1C38] text-white shadow-xs"
                : "text-[#0B1C38] hover:bg-white/70"
            }`}
          >
            <GiftSvgIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Catálogo</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "coupons"}
            onClick={() => setSubTab("coupons")}
            className={`rounded-xl py-1.5 px-3 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              subTab === "coupons"
                ? "bg-[#0B1C38] text-white shadow-xs"
                : "text-[#0B1C38] hover:bg-white/70"
            }`}
          >
            <TicketSvgIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Mis Cupones</span>
            {activeCouponsCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                  subTab === "coupons"
                    ? "bg-[#18A878] text-white"
                    : "bg-[#18A878]/20 text-[#12855F]"
                }`}
              >
                {activeCouponsCount}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={triggerReload}
          disabled={loading}
          aria-label="Actualizar beneficios"
          title="Actualizar"
          className="rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-[#0B1C38] py-2.5 px-3 text-xs font-bold transition shrink-0 cursor-pointer disabled:opacity-50"
        >
          ↻
        </button>
      </div>

      {/* Loading & Error states */}
      {loading && (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <span className="w-5 h-5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
          <span>Cargando alianzas de Villa Carolina...</span>
        </div>
      )}

      {!loading && fetchError && (
        <div
          role="alert"
          className="rounded-3xl bg-red-50 border border-red-200 p-4 text-xs text-red-900 space-y-1.5"
        >
          <p className="font-extrabold">
            No se pudo cargar el catálogo de VillaBeneficios.
          </p>
          <p className="text-[11px] font-mono break-words">{fetchError}</p>
        </div>
      )}

      {/* CATALOG VIEW */}
      {!loading && !fetchError && subTab === "catalog" && (
        <div className="space-y-3">
          {rewards.map((item) => {
            const canAfford = user ? userPoints >= item.points_cost : false;
            const missingPts = Math.max(0, item.points_cost - userPoints);

            return (
              <article
                key={item.id}
                className={`rounded-3xl bg-white border overflow-hidden shadow-xs transition ${
                  item.is_active
                    ? "border-slate-200/90"
                    : "border-amber-300 bg-amber-50/30 opacity-85"
                }`}
              >
                {/* Business photo or styled icon header */}
                {item.image_url ? (
                  <div className="relative h-36 w-full bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.image_url}
                      alt={item.business_name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-2.5 left-2.5 rounded-full bg-white/95 backdrop-blur-xs text-[#0B1C38] border border-slate-200/80 px-2.5 py-1 text-[11px] font-extrabold shadow-xs">
                      {item.icon || "🎁"} {item.business_name}
                    </span>
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-[#0B1C38] text-white px-2.5 py-1 text-[11px] font-extrabold shadow-sm">
                      <StarSvgIcon className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>{item.points_cost} pts</span>
                    </span>
                  </div>
                ) : (
                  <div className="px-4 pt-4 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-[#12855F] flex items-center justify-center text-xl shrink-0">
                        {item.icon && item.icon !== "🎁" ? (
                          item.icon
                        ) : (
                          <GiftSvgIcon className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <span className="text-[11px] font-extrabold text-[#12855F] uppercase tracking-wide block truncate">
                          {item.business_name}
                        </span>
                        <h3 className="text-sm font-extrabold text-[#0B1C38] leading-snug">
                          {item.title}
                        </h3>
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#0B1C38] text-white px-3 py-1 text-xs font-extrabold">
                      <StarSvgIcon className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>{item.points_cost} pts</span>
                    </span>
                  </div>
                )}

                <div className="p-4 pt-3 space-y-3">
                  {item.image_url && (
                    <h3 className="text-sm font-extrabold text-[#0B1C38] leading-snug">
                      {item.title}
                    </h3>
                  )}

                  {!item.is_active && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 px-2.5 py-0.5 text-[10px] font-extrabold">
                      ⏸️ Pausado (solo visible para Admin)
                    </span>
                  )}

                  {item.description && (
                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                      {item.description}
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-0.5">
                    {user ? (
                      <button
                        type="button"
                        disabled={!item.is_active || !canAfford}
                        onClick={() => setConfirmReward(item)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-3.5 text-xs font-extrabold transition ${
                          !item.is_active
                            ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                            : canAfford
                              ? "bg-[#18A878] hover:bg-[#12855F] active:scale-[0.99] text-white shadow-xs cursor-pointer"
                              : "bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed"
                        }`}
                      >
                        {!item.is_active ? (
                          <span>Bono pausado</span>
                        ) : canAfford ? (
                          <>
                            <GiftSvgIcon className="w-3.5 h-3.5 shrink-0" />
                            <span>Canjear por {item.points_cost} pts</span>
                          </>
                        ) : (
                          <span>
                            Te faltan {missingPts} pts ({item.points_cost} pts)
                          </span>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={openAuthModal}
                        className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2.5 px-3.5 text-xs font-extrabold transition cursor-pointer"
                      >
                        Inicia sesión para canjear ({item.points_cost} pts)
                      </button>
                    )}

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(item)}
                          aria-label={`Editar ${item.business_name}`}
                          className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 px-3 text-xs font-bold transition cursor-pointer shrink-0 flex items-center justify-center"
                        >
                          <PencilEditSvgIcon className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={togglingId === item.id}
                          onClick={() => void handleToggleRewardActive(item)}
                          className={`rounded-xl py-2.5 px-3 text-[11px] font-bold border transition cursor-pointer shrink-0 disabled:opacity-50 ${
                            item.is_active
                              ? "bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-900"
                              : "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-[#12855F]"
                          }`}
                        >
                          {item.is_active ? "Pausar" : "Activar"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}

          {rewards.length === 0 && (
            <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-2">
              <div className="text-3xl">🎁</div>
              <p className="text-xs font-extrabold text-[#0B1C38]">
                Aún no hay alianzas activas en VillaBeneficios
              </p>
              <p className="text-[11px] text-slate-500 max-w-xs mx-auto leading-relaxed">
                {isAdmin
                  ? 'Usa el botón "+ Nueva Alianza / Bono" para publicar el primer convenio con comercios de Villa Carolina.'
                  : "Pronto verás descuentos y bonos en comercios locales. Mientras tanto, sigue sumando +50 pts por cada reporte aprobado y +100 pts por recolección propia resuelta."}
              </p>
            </div>
          )}
        </div>
      )}

      {/* MY COUPONS VIEW */}
      {!loading && !fetchError && subTab === "coupons" && (
        <div className="space-y-3">
          {!user ? (
            <div className="rounded-3xl bg-white border border-slate-200 p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-[#0B1C38] mx-auto flex items-center justify-center">
                <TicketSvgIcon className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-extrabold text-[#0B1C38]">
                Inicia sesión para ver tus cupones
              </h3>
              <p className="text-xs text-slate-500">
                Aquí se guardarán tus códigos digitales canjeados para
                mostrarlos en los locales aliados.
              </p>
              <button
                type="button"
                onClick={openAuthModal}
                className="w-full rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2.5 text-xs font-extrabold cursor-pointer"
              >
                Ingresar o crear cuenta
              </button>
            </div>
          ) : sortedRedemptions.length === 0 ? (
            <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-[#0B1C38] mx-auto flex items-center justify-center">
                <TicketSvgIcon className="w-6 h-6" />
              </div>
              <p className="text-xs font-extrabold text-[#0B1C38]">
                Todavía no has canjeado cupones
              </p>
              <p className="text-[11px] text-slate-500">
                Explora el catálogo y canjea tus puntos por bonos en comercios
                de Villa Carolina.
              </p>
              <button
                type="button"
                onClick={() => setSubTab("catalog")}
                className="mt-1 rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white px-4 py-2 text-xs font-extrabold cursor-pointer"
              >
                Ver catálogo de beneficios
              </button>
            </div>
          ) : (
            sortedRedemptions.map((coupon) => {
              const isUsed = coupon.status === "used";
              return (
                <article
                  key={coupon.id}
                  className={`rounded-3xl bg-white border p-4 shadow-xs space-y-3 ${
                    isUsed
                      ? "border-slate-200 opacity-75"
                      : "border-emerald-300 ring-1 ring-emerald-200/70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        {isUsed ? (
                          <span className="rounded-full bg-slate-200 text-slate-700 px-2.5 py-0.5 text-[10px] font-extrabold">
                            ✓ Usado en tienda
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878] text-white px-2.5 py-0.5 text-[10px] font-extrabold">
                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                            Cupón activo
                          </span>
                        )}
                        <span className="text-[10px] font-bold text-slate-500">
                          -{coupon.points_spent} pts
                        </span>
                      </div>
                      <div className="text-[11px] font-extrabold text-[#12855F]">
                        {coupon.reward?.icon || "🎁"}{" "}
                        {coupon.reward?.business_name || "Comercio aliado"}
                      </div>
                      <h3 className="text-sm font-extrabold text-[#0B1C38]">
                        {coupon.reward?.title || "Bono VillaConecta"}
                      </h3>
                    </div>

                    <div className="shrink-0 rounded-xl bg-[#0B1C38] text-white px-3 py-1.5 text-center">
                      <div className="text-[9px] uppercase tracking-wider text-emerald-300 font-bold">
                        Código
                      </div>
                      <div className="font-mono text-sm font-black tracking-widest">
                        {coupon.code}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                    <span>Canjeado: {formatDateTimeEs(coupon.created_at)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmMarkUsed(false);
                        setCopiedCode(false);
                        setActiveCoupon(coupon);
                      }}
                      className="rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white px-3 py-1.5 text-xs font-extrabold transition cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <TicketSvgIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Abrir cupón</span>
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {/* CONFIRM REDEMPTION MODAL */}
      {confirmReward && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1C38]/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-redeem-title"
          onClick={() => !redeeming && setConfirmReward(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 mx-auto flex items-center justify-center text-2xl">
                {confirmReward.icon || "🎁"}
              </div>
              <h3
                id="confirm-redeem-title"
                className="text-base font-extrabold text-[#0B1C38]"
              >
                ¿Confirmar canje de bono?
              </h3>
              <p className="text-xs font-bold text-[#12855F]">
                {confirmReward.business_name}
              </p>
              <p className="text-xs text-slate-600">{confirmReward.title}</p>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Puntos actuales:</span>
                <strong className="text-[#0B1C38]">{userPoints} pts</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Costo del bono:</span>
                <strong className="text-red-600">
                  -{confirmReward.points_cost} pts
                </strong>
              </div>
              <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
                <span className="font-bold text-[#0B1C38]">Saldo restante:</span>
                <strong className="text-[#12855F]">
                  {Math.max(0, userPoints - confirmReward.points_cost)} pts
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={redeeming}
                onClick={() => setConfirmReward(null)}
                className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={redeeming}
                onClick={() => void handleConfirmRedeem()}
                className="rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white py-2.5 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-60"
              >
                {redeeming ? "Generando..." : "Sí, canjear"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DIGITAL COUPON MODAL */}
      {activeCoupon && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1C38]/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="digital-coupon-title"
          onClick={() => setActiveCoupon(null)}
        >
          <div
            className="relative w-full max-w-sm rounded-3xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Ticket Top Header */}
            <div
              className={`px-5 pt-5 pb-4 text-white text-center ${
                activeCoupon.status === "used"
                  ? "bg-slate-700"
                  : "bg-gradient-to-br from-[#0B1C38] via-[#13325f] to-[#12855F]"
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveCoupon(null)}
                aria-label="Cerrar cupón"
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-sm font-bold cursor-pointer"
              >
                ✕
              </button>

              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider">
                <TicketSvgIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Cupón Digital VillaConecta</span>
              </span>
              <h3
                id="digital-coupon-title"
                className="text-base font-extrabold mt-2 leading-snug"
              >
                {activeCoupon.reward?.business_name || "Comercio aliado"}
              </h3>
              <p className="text-xs text-emerald-200 font-bold mt-0.5">
                {activeCoupon.reward?.title || "Beneficio vecinal"}
              </p>
            </div>

            {/* Dashed ticket divider */}
            <div className="relative h-4 bg-white flex items-center">
              <span className="w-4 h-4 rounded-full bg-[#0B1C38]/75 -ml-2" />
              <div className="flex-1 border-t-2 border-dashed border-slate-200 mx-1" />
              <span className="w-4 h-4 rounded-full bg-[#0B1C38]/75 -mr-2" />
            </div>

            {/* Coupon body */}
            <div className="px-5 pb-5 space-y-4 text-center">
              <div className="rounded-2xl bg-slate-50 border-2 border-dashed border-[#18A878]/60 py-4 px-3 space-y-1.5">
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
                  Muestra este código en el local
                </div>
                <div
                  className={`font-mono text-3xl font-black tracking-[0.2em] ${
                    activeCoupon.status === "used"
                      ? "text-slate-400 line-through"
                      : "text-[#0B1C38]"
                  }`}
                >
                  {activeCoupon.code}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCouponCode(activeCoupon.code)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white border border-slate-200 hover:bg-slate-100 px-3 py-1 text-[11px] font-bold text-[#0B1C38] cursor-pointer"
                >
                  {copiedCode ? (
                    <span>✓ Código copiado</span>
                  ) : (
                    <>
                      <ClipboardSvgIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Copiar código</span>
                    </>
                  )}
                </button>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3 text-left text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Titular:</span>
                  <strong className="text-[#0B1C38] truncate">
                    {displayName}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Fecha de canje:</span>
                  <strong className="text-[#0B1C38]">
                    {formatDateTimeEs(activeCoupon.created_at)}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Estado:</span>
                  {activeCoupon.status === "used" ? (
                    <span className="font-extrabold text-slate-600">
                      ✓ Usado{" "}
                      {activeCoupon.used_at
                        ? `(${formatDateTimeEs(activeCoupon.used_at)})`
                        : ""}
                    </span>
                  ) : (
                    <span className="font-extrabold text-[#12855F]">
                      ● Activo y válido
                    </span>
                  )}
                </div>
              </div>

              {activeCoupon.status === "active" ? (
                !confirmMarkUsed ? (
                  <button
                    type="button"
                    onClick={() => setConfirmMarkUsed(true)}
                    className="w-full rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white py-3 text-xs font-extrabold shadow-xs transition cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <CheckCircleSvgIcon className="w-4 h-4 shrink-0" />
                    <span>Marcar como usado en tienda</span>
                  </button>
                ) : (
                  <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3 space-y-2">
                    <p className="text-[11px] font-bold text-amber-950">
                      ¿El comercio ya validó tu código {activeCoupon.code}? Esta
                      acción no se puede deshacer.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={markingUsed}
                        onClick={() => setConfirmMarkUsed(false)}
                        className="rounded-xl bg-white border border-amber-300 text-amber-950 py-2 text-xs font-bold cursor-pointer"
                      >
                        Aún no
                      </button>
                      <button
                        type="button"
                        disabled={markingUsed}
                        onClick={() => void handleMarkCouponUsed(activeCoupon)}
                        className="rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        {markingUsed ? "Guardando..." : "Sí, ya fue usado"}
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveCoupon(null)}
                  className="w-full rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 text-xs font-extrabold cursor-pointer"
                >
                  Cerrar cupón
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ADMIN CREATE / EDIT ALLIANCE MODAL */}
      {isAdmin && showAdminModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-reward-modal-title"
          onClick={() => !savingReward && setShowAdminModal(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-block rounded-full bg-[#0B1C38] text-white px-2.5 py-0.5 text-[10px] font-extrabold mb-1">
                  Panel [Admin] · VillaBeneficios
                </span>
                <h3
                  id="admin-reward-modal-title"
                  className="text-base font-extrabold text-[#0B1C38] inline-flex items-center gap-1.5"
                >
                  {editingReward ? (
                    <>
                      <PencilEditSvgIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
                      <span>Editar Alianza / Bono</span>
                    </>
                  ) : (
                    <>
                      <GiftSvgIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
                      <span>Nueva Alianza / Bono</span>
                    </>
                  )}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                aria-label="Cerrar formulario"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {adminError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
              >
                ⚠️ {adminError}
              </div>
            )}

            <form onSubmit={handleSaveReward} className="space-y-3.5">
              <div>
                <label
                  htmlFor="reward-business"
                  className="block text-xs font-bold text-[#0B1C38] mb-1"
                >
                  Nombre del negocio local *
                </label>
                <input
                  id="reward-business"
                  type="text"
                  required
                  maxLength={100}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Ej. Panadería Villa Carolina"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                />
              </div>

              <div>
                <label
                  htmlFor="reward-title"
                  className="block text-xs font-bold text-[#0B1C38] mb-1"
                >
                  Título del bono *
                </label>
                <input
                  id="reward-title"
                  type="text"
                  required
                  maxLength={120}
                  value={rewardTitle}
                  onChange={(e) => setRewardTitle(e.target.value)}
                  placeholder="Ej. 10% de descuento o café gratis"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                />
              </div>

              <div>
                <label
                  htmlFor="reward-desc"
                  className="block text-xs font-bold text-[#0B1C38] mb-1"
                >
                  Descripción y condiciones
                </label>
                <textarea
                  id="reward-desc"
                  rows={2}
                  maxLength={400}
                  value={rewardDesc}
                  onChange={(e) => setRewardDesc(e.target.value)}
                  placeholder="Dirección del local, horarios válidos y condiciones del bono..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="reward-points"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Costo en puntos *
                  </label>
                  <input
                    id="reward-points"
                    type="number"
                    required
                    min={1}
                    max={10000}
                    step={5}
                    value={pointsCost}
                    onChange={(e) => setPointsCost(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] font-bold focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-[#0B1C38] mb-1">
                    Ícono del negocio
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {REWARD_ICON_OPTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setRewardIcon(emoji)}
                        className={`w-8 h-8 rounded-lg border text-sm flex items-center justify-center transition cursor-pointer ${
                          rewardIcon === emoji
                            ? "bg-[#0B1C38] border-[#0B1C38] scale-105"
                            : "bg-slate-50 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <ImagePickerField
                label="Foto del negocio o bono (opcional)"
                file={rewardFile}
                previewUrl={rewardPreviewUrl}
                disabled={savingReward}
                onChange={(nextFile, nextPreview) => {
                  setRewardFile(nextFile);
                  setRewardPreviewUrl(nextPreview);
                }}
                onError={setAdminError}
              />

              {/* Active / Paused toggle switch */}
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-3">
                <div>
                  <div className="text-xs font-extrabold text-[#0B1C38]">
                    Estado del bono
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {rewardActive
                      ? "Activo: visible y canjeable por los vecinos."
                      : "Pausado: oculto para vecinos temporalmente."}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={rewardActive}
                  onClick={() => setRewardActive((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition cursor-pointer ${
                    rewardActive ? "bg-[#18A878]" : "bg-slate-300"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                      rewardActive ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAdminModal(false)}
                  className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 px-4 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingReward}
                  className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-60 text-white py-3 px-4 text-xs font-extrabold transition cursor-pointer"
                >
                  {savingReward
                    ? "Guardando..."
                    : editingReward
                      ? "Guardar cambios"
                      : "Publicar alianza"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
