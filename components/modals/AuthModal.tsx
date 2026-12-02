"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  isProfileMuted,
  resolveUserAvatarUrl,
  supabase,
} from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { PushNotificationButton } from "@/components/PushNotificationButton";
import { UserAvatar } from "@/components/UserAvatar";
import { compressAvatarImage } from "@/lib/imageCompression";
import { resolveNeighborRank } from "@/lib/gamification";
import {
  CameraSvgIcon,
  GalleryImageSvgIcon,
  KeySvgIcon,
  NeighborRankIcon,
  StarSvgIcon,
  TrashBinLidIcon,
  VolumeOffSvgIcon,
} from "@/components/icons/VillaIcons";

const STORAGE_BUCKET = "villaconecta-media";

function extractAvatarStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = url.slice(idx + marker.length).split("?")[0];
  if (!rawPath) return null;
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

type AuthMode =
  | "login"
  | "register"
  | "verify_otp"
  | "forgot_password"
  | "reset_otp";

const PASSWORD_SUCCESS_TEXT =
  "¡Contraseña actualizada! Hemos enviado una notificación de seguridad a tu correo electrónico. Ya puedes continuar usando VillaConecta con tu nueva clave.";

export function AuthModal() {
  const {
    user,
    profile,
    authModalOpen,
    closeAuthModal,
    bannedNotice,
    clearBannedNotice,
    passwordRecoveryMode,
    clearPasswordRecoveryMode,
    notifyPasswordChanged,
    refreshProfile,
    signOut,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [pendingFullName, setPendingFullName] = useState("");
  const [showProfileChangePass, setShowProfileChangePass] = useState(false);
  const [passwordUpdatedCard, setPasswordUpdatedCard] = useState(false);
  const [resendingOtp, setResendingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);
  const avatarCameraRef = useRef<HTMLInputElement | null>(null);
  const avatarGalleryRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authModalOpen) return;
    const t = window.setTimeout(() => setNowMs(Date.now()), 0);
    return () => window.clearTimeout(t);
  }, [authModalOpen]);

  const currentAvatarUrl = resolveUserAvatarUrl(
    profile,
    user?.user_metadata as Record<string, unknown> | undefined
  );

  const handleAvatarFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const rawFile = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!rawFile || !user) return;

    setAvatarBusy(true);
    setErrorMsg(null);
    setAvatarNotice(null);

    try {
      const previousPath = extractAvatarStoragePath(currentAvatarUrl);
      const compressed = await compressAvatarImage(rawFile, 256, 0.82);
      const filePath = `avatars/${user.id}/${Date.now()}-avatar.jpg`;

      const { error: uploadErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, compressed, {
          cacheControl: "3600",
          contentType: "image/jpeg",
          upsert: false,
        });

      if (uploadErr) {
        setErrorMsg(`No se pudo subir tu foto de perfil: ${uploadErr.message}`);
        return;
      }

      const { data: pubData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath);
      const nextUrl = pubData.publicUrl;

      const { error: profErr } = await supabase
        .from("profiles")
        .update({ avatar_url: nextUrl })
        .eq("id", user.id);

      // Always mirror in user_metadata as fallback if profiles.avatar_url isn't migrated yet
      await supabase.auth.updateUser({
        data: { avatar_url: nextUrl },
      });

      if (
        profErr &&
        !profErr.message.toLowerCase().includes("avatar_url") &&
        profErr.code !== "PGRST204"
      ) {
        setErrorMsg(`No se pudo guardar en tu perfil: ${profErr.message}`);
        return;
      }

      if (previousPath) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove([previousPath])
          .catch(() => undefined);
      }

      await refreshProfile();
      setAvatarNotice("Foto de perfil actualizada.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user || !currentAvatarUrl) return;
    setAvatarBusy(true);
    setErrorMsg(null);
    setAvatarNotice(null);

    try {
      const previousPath = extractAvatarStoragePath(currentAvatarUrl);

      await supabase
        .from("profiles")
        .update({ avatar_url: null })
        .eq("id", user.id);

      await supabase.auth.updateUser({
        data: { avatar_url: null },
      });

      if (previousPath) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove([previousPath])
          .catch(() => undefined);
      }

      await refreshProfile();
      setAvatarNotice("Foto de perfil eliminada. Se mostrarán tus iniciales.");
    } finally {
      setAvatarBusy(false);
    }
  };

  if (!authModalOpen) return null;

  const clearTemporarySecrets = () => {
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setOtpCode("");
  };

  const resetMessages = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    clearBannedNotice();
  };

  const handleClose = () => {
    clearTemporarySecrets();
    setPasswordUpdatedCard(false);
    setShowProfileChangePass(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    closeAuthModal();
  };

  const handleSwitchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setPasswordUpdatedCard(false);
    resetMessages();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg("Completa correo y contraseña.");
      return;
    }

    if (mode === "register" && !fullName.trim()) {
      setErrorMsg("Ingresa tu nombre completo para registrarte.");
      return;
    }

    setSubmitting(true);

    try {
      if (mode === "login") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error) {
          setErrorMsg(
            error.message === "Invalid login credentials"
              ? "Correo o contraseña incorrectos."
              : error.message
          );
          return;
        }

        if (data.user) {
          const { data: prof } = await supabase
            .from("profiles")
            .select("is_banned")
            .eq("id", data.user.id)
            .maybeSingle();

          if (prof?.is_banned) {
            await supabase.auth.signOut();
            await refreshProfile();
            setErrorMsg(
              "Tu cuenta está suspendida indefinidamente. No es posible iniciar sesión."
            );
            return;
          }
        }

        await refreshProfile();
        clearTemporarySecrets();
        closeAuthModal();
      } else {
        const cleanName = fullName.trim();
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: cleanName,
            },
          },
        });

        if (error) {
          setErrorMsg(error.message);
          return;
        }

        // If immediate session (email confirmation off), ensure full_name in profiles
        if (data.session && data.user) {
          await supabase
            .from("profiles")
            .upsert(
              {
                id: data.user.id,
                full_name: cleanName,
              },
              { onConflict: "id" }
            )
            .then(() => undefined);

          await refreshProfile();
          setFullName("");
          clearTemporarySecrets();
          closeAuthModal();
        } else {
          setPendingEmail(cleanEmail);
          setPendingFullName(cleanName);
          clearTemporarySecrets();
          setMode("verify_otp");
          setSuccessMsg(
            `Te enviamos un código de verificación a ${cleanEmail}. Ingrésalo aquí o confirma mediante el enlace en tu correo.`
          );
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const cleanToken = otpCode.replace(/\D/g, "").trim();
    const targetEmail = (pendingEmail || email).trim();

    if (!targetEmail) {
      setErrorMsg(
        "No se encontró el correo a verificar. Intenta registrarte de nuevo."
      );
      return;
    }

    if (cleanToken.length < 6 || cleanToken.length > 8) {
      setErrorMsg(
        "Ingresa el código de verificación recibido en tu correo (6 a 8 dígitos)."
      );
      return;
    }

    setSubmitting(true);

    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: targetEmail,
        token: cleanToken.trim(),
        type: "signup",
      });

      if (error) {
        setErrorMsg(
          error.message.toLowerCase().includes("expired") ||
            error.message.toLowerCase().includes("invalid")
            ? "Código inválido o expirado. Verifica los dígitos ingresados o solicita uno nuevo."
            : error.message
        );
        return;
      }

      if (data.user && pendingFullName) {
        await supabase
          .from("profiles")
          .upsert(
            {
              id: data.user.id,
              full_name: pendingFullName,
            },
            { onConflict: "id" }
          )
          .then(() => undefined);
      }

      if (data.user) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("is_banned")
          .eq("id", data.user.id)
          .maybeSingle();

        if (prof?.is_banned) {
          await supabase.auth.signOut();
          await refreshProfile();
          setErrorMsg(
            "Tu cuenta está suspendida indefinidamente. No es posible iniciar sesión."
          );
          setMode("login");
          return;
        }
      }

      await refreshProfile();
      clearTemporarySecrets();
      setPendingEmail("");
      setPendingFullName("");
      setFullName("");
      setMode("login");
      closeAuthModal();
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendSignupOtp = async () => {
    const targetEmail = (pendingEmail || email).trim();
    if (!targetEmail) return;

    resetMessages();
    setResendingOtp(true);

    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: targetEmail,
      });

      if (error) {
        setErrorMsg(`No se pudo reenviar el código: ${error.message}`);
        return;
      }

      setSuccessMsg(`Nuevo código enviado a ${targetEmail}. Revisa tu correo.`);
    } finally {
      setResendingOtp(false);
    }
  };

  // Step 1 of password recovery: send reset email
  const handleSendResetEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg("Ingresa el correo electrónico registrado en tu cuenta.");
      return;
    }

    setSubmitting(true);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });

      if (error) {
        setErrorMsg(
          `No se pudo enviar el correo de recuperación: ${error.message}`
        );
        return;
      }

      setPendingEmail(cleanEmail);
      clearTemporarySecrets();
      setMode("reset_otp");
      setSuccessMsg(
        `Enviamos un código de recuperación a ${cleanEmail}. Ingrésalo aquí junto con tu nueva contraseña, o abre el enlace directo del correo.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendRecoveryEmail = async () => {
    const targetEmail = (pendingEmail || email).trim();
    if (!targetEmail) return;

    resetMessages();
    setResendingOtp(true);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
        redirectTo: window.location.origin,
      });

      if (error) {
        setErrorMsg(`No se pudo reenviar el código: ${error.message}`);
        return;
      }

      setSuccessMsg(
        `Nuevo código de recuperación enviado a ${targetEmail}. Revisa tu bandeja de entrada.`
      );
    } finally {
      setResendingOtp(false);
    }
  };

  const completePasswordChangeSuccess = async () => {
    clearPasswordRecoveryMode();
    clearTemporarySecrets();
    setPendingEmail("");
    setShowProfileChangePass(false);
    setMode("login");
    setErrorMsg(null);
    setSuccessMsg(null);
    setPasswordUpdatedCard(true);
    notifyPasswordChanged(PASSWORD_SUCCESS_TEXT);
    await refreshProfile();
  };

  // Step 2 of password recovery via OTP: verifyOtp(type: 'recovery') + updateUser({ password })
  const handleConfirmResetWithOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const targetEmail = (pendingEmail || email).trim();
    const cleanToken = otpCode.replace(/\D/g, "").trim();

    if (!targetEmail) {
      setErrorMsg(
        "Falta el correo electrónico de recuperación. Vuelve al paso anterior."
      );
      return;
    }

    if (cleanToken.length < 6 || cleanToken.length > 8) {
      setErrorMsg(
        "Ingresa el código de verificación recibido en tu correo."
      );
      return;
    }

    if (newPassword.length < 6) {
      setErrorMsg("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg(
        "Las contraseñas no coinciden. Verifica ambos campos e intenta de nuevo."
      );
      return;
    }

    setSubmitting(true);

    try {
      const { error: verifyErr } = await supabase.auth.verifyOtp({
        email: targetEmail,
        token: cleanToken.trim(),
        type: "recovery",
      });

      if (verifyErr) {
        const lower = verifyErr.message.toLowerCase();
        setErrorMsg(
          lower.includes("expired") ||
            lower.includes("invalid") ||
            lower.includes("token")
            ? "Código inválido o expirado. Revisa los dígitos o solicita uno nuevo."
            : verifyErr.message
        );
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateErr) {
        setErrorMsg(
          `El código fue validado, pero no se pudo actualizar la contraseña: ${updateErr.message}`
        );
        return;
      }

      await completePasswordChangeSuccess();
    } finally {
      setSubmitting(false);
    }
  };

  // Direct email link PASSWORD_RECOVERY or Profile Password Change: updateUser({ password })
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (newPassword.length < 6) {
      setErrorMsg("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg(
        "Las contraseñas no coinciden. Verifica ambos campos e intenta de nuevo."
      );
      return;
    }

    setSubmitting(true);

    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        setErrorMsg(`No se pudo actualizar tu contraseña: ${error.message}`);
        return;
      }

      await completePasswordChangeSuccess();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setSubmitting(true);
    try {
      clearPasswordRecoveryMode();
      clearTemporarySecrets();
      setPasswordUpdatedCard(false);
      setShowProfileChangePass(false);
      await signOut();
      closeAuthModal();
    } finally {
      setSubmitting(false);
    }
  };

  const isAdmin = profile?.role === "admin";
  const isMuted = nowMs > 0 ? isProfileMuted(profile, nowMs) : false;
  const mutedUntilFormatted = profile?.muted_until
    ? new Date(profile.muted_until).toLocaleString("es-CO", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;
  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    "Vecino de Villa Carolina";
  const userPoints = Math.max(0, Number(profile?.points ?? 0) || 0);
  const neighborRank = resolveNeighborRank(
    userPoints,
    profile?.neighborhood_role
  );

  const headerTitle = passwordUpdatedCard
    ? "Contraseña actualizada"
    : passwordRecoveryMode
      ? "Nueva contraseña"
      : user
        ? "Tu cuenta en VillaConecta"
        : mode === "verify_otp"
          ? "Verifica tu correo"
          : mode === "forgot_password"
            ? "Recuperar contraseña"
            : mode === "reset_otp"
              ? "Restablecer contraseña"
              : "Acceso Vecinal";

  const headerSubtitle = passwordUpdatedCard
    ? "Cambio confirmado de forma segura"
    : passwordRecoveryMode
      ? "Crea una nueva clave para tu cuenta"
      : user
        ? "Sesión activa en Villa Carolina"
        : mode === "verify_otp"
          ? "Ingresa el código de verificación recibido en tu correo"
          : mode === "forgot_password"
            ? "Te enviaremos un código y enlace a tu correo registrado"
            : mode === "reset_otp"
              ? "Ingresa el código de 8 dígitos y define tu nueva clave"
              : "Ingresa o crea tu cuenta para participar";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center p-1 shrink-0">
              <Image
                src="/logo-mark.png"
                alt="VillaConecta"
                width={32}
                height={32}
                unoptimized
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <h2
                id="auth-modal-title"
                className="text-base font-extrabold text-[#0B1C38]"
              >
                {headerTitle}
              </h2>
              <p className="text-[11px] text-slate-500">{headerSubtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar ventana de cuenta"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold text-[#0B1C38] cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          {bannedNotice && (
            <div
              role="alert"
              className="rounded-2xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 font-semibold leading-relaxed"
            >
              🚫 {bannedNotice}
            </div>
          )}

          {passwordUpdatedCard ? (
            /* Dedicated Password Updated Success Confirmation Card */
            <div className="space-y-4 text-center py-2">
              <div className="w-14 h-14 rounded-full bg-[#18A878]/15 border-2 border-[#18A878] text-[#12855F] mx-auto flex items-center justify-center shadow-xs">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-7 h-7"
                  aria-hidden="true"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </div>

              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-1.5 text-center">
                <h3 className="text-sm font-extrabold text-[#0B1C38]">
                  ¡Contraseña actualizada!
                </h3>
                <p className="text-xs text-emerald-950 leading-relaxed">
                  {PASSWORD_SUCCESS_TEXT}
                </p>
              </div>

              <button
                type="button"
                onClick={handleClose}
                className="w-full rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-3 text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                Continuar en VillaConecta
              </button>
            </div>
          ) : passwordRecoveryMode ? (
            /* Direct Email Link PASSWORD_RECOVERY View */
            <div className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
                >
                  {errorMsg}
                </div>
              )}

              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 font-semibold leading-relaxed">
                🔐 Enlace de recuperación verificado. Escribe tu nueva contraseña
                para recuperar el acceso a tu cuenta.
              </div>

              <form onSubmit={handleUpdatePassword} className="space-y-3">
                <div>
                  <label
                    htmlFor="recovery-link-new-pass"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Nueva contraseña
                  </label>
                  <input
                    id="recovery-link-new-pass"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="recovery-link-confirm-pass"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Confirmar nueva contraseña
                  </label>
                  <input
                    id="recovery-link-confirm-pass"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repite tu nueva contraseña"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-60 text-white py-3 text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  {submitting
                    ? "Guardando contraseña..."
                    : "Guardar nueva contraseña"}
                </button>
              </form>
            </div>
          ) : user ? (
            /* Logged-in Account View */
            <div className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
                >
                  {errorMsg}
                </div>
              )}

              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                {/* Profile photo + Name & Points */}
                <div className="flex items-center gap-3">
                  <UserAvatar
                    avatarUrl={currentAvatarUrl}
                    name={displayName}
                    size="lg"
                    isAdmin={isAdmin}
                    className="shadow-xs"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="text-sm font-extrabold text-[#0B1C38] truncate">
                          {displayName}
                        </span>
                        {isAdmin && (
                          <span className="rounded-full bg-[#0B1C38] text-white px-2 py-0.5 text-[10px] font-extrabold shrink-0">
                            [Admin]
                          </span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#0B1C38] shrink-0">
                        <StarSvgIcon className="w-3.5 h-3.5 text-amber-500" />
                        <span>{userPoints} pts</span>
                      </span>
                    </div>

                    {/* Single active Neighbor Role Badge */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${neighborRank.badgeClass}`}
                      >
                        <NeighborRankIcon
                          rankId={neighborRank.id}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span>{neighborRank.label}</span>
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 break-all">
                      {user.email}
                    </p>
                  </div>
                </div>

                {/* Optional profile photo actions (Camera / Gallery / Remove) */}
                <div className="rounded-xl bg-white border border-slate-200/80 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#0B1C38]">
                      Foto de perfil{" "}
                      <span className="font-medium text-slate-400">
                        (opcional)
                      </span>
                    </span>
                    {avatarBusy && (
                      <span className="text-[10px] font-bold text-[#12855F]">
                        Guardando...
                      </span>
                    )}
                  </div>

                  <input
                    ref={avatarCameraRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    onChange={(e) => void handleAvatarFileSelected(e)}
                    className="hidden"
                  />
                  <input
                    ref={avatarGalleryRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleAvatarFileSelected(e)}
                    className="hidden"
                  />

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => avatarCameraRef.current?.click()}
                      className="rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-[#0B1C38] px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-1"
                    >
                      <CameraSvgIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Cámara</span>
                    </button>
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => avatarGalleryRef.current?.click()}
                      className="rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-[#0B1C38] px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-1"
                    >
                      <GalleryImageSvgIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{currentAvatarUrl ? "Cambiar foto" : "Galería"}</span>
                    </button>
                    {currentAvatarUrl && (
                      <button
                        type="button"
                        disabled={avatarBusy}
                        onClick={() => void handleRemoveAvatar()}
                        className="rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-1"
                      >
                        <TrashBinLidIcon className="w-3 h-3 shrink-0" />
                        <span>Quitar foto</span>
                      </button>
                    )}
                  </div>

                  {avatarNotice && (
                    <p className="text-[10.5px] font-bold text-[#12855F]">
                      ✓ {avatarNotice}
                    </p>
                  )}
                </div>

                {/* Progress bar toward next neighbor rank */}
                <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#0B1C38]">
                      Progreso vecinal
                    </span>
                    <span className="font-extrabold text-[#12855F]">
                      {neighborRank.nextRankPoints !== null
                        ? `${userPoints} / ${neighborRank.nextRankPoints} pts`
                        : "Nivel máximo"}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${neighborRank.barClass}`}
                      style={{ width: `${neighborRank.progressPercent}%` }}
                    />
                  </div>
                  <p className="text-[10.5px] text-slate-600 leading-snug">
                    {neighborRank.nextRankLabel && neighborRank.nextRankId ? (
                      <>
                        Te faltan{" "}
                        <strong className="text-[#0B1C38]">
                          {neighborRank.pointsRemaining} pts
                        </strong>{" "}
                        para subir a{" "}
                        <strong className="inline-flex items-center gap-1 text-[#0B1C38] align-baseline">
                          <NeighborRankIcon
                            rankId={neighborRank.nextRankId}
                            className="w-3 h-3 inline shrink-0"
                          />
                          <span>{neighborRank.nextRankLabel}</span>
                        </strong>
                        . Ganas +50 pts por cada reporte aprobado y +100 pts por
                        recolección propia resuelta.
                      </>
                    ) : (
                      <>
                        ¡Alcanzaste el rango máximo en Villa Carolina! Sigue
                        acumulando puntos para canjear en VillaBeneficios.
                      </>
                    )}
                  </p>
                </div>

                {isMuted && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 font-semibold flex items-center gap-1.5">
                    <VolumeOffSvgIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Tu cuenta está silenciada en VeciConecta
                      {mutedUntilFormatted
                        ? ` hasta ${mutedUntilFormatted}.`
                        : "."}
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 p-3.5 text-xs text-emerald-950 space-y-1">
                <div className="font-bold">Permisos activos:</div>
                <p className="text-[11px] leading-relaxed">
                  {isAdmin
                    ? "Moderación total: aprobar o rechazar noticias pendientes, publicar avisos aprobados y activar pop-ups prioritarios."
                    : "Acceso completo para proponer eventos/noticias en VillaNoticias y participar en la comunidad."}
                </p>
              </div>

              {/* Event push notifications control */}
              <PushNotificationButton variant="card" />

              {/* Change password from logged-in profile */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowProfileChangePass((prev) => !prev);
                    clearTemporarySecrets();
                    setErrorMsg(null);
                  }}
                  className="w-full flex items-center justify-between text-xs font-extrabold text-[#0B1C38] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <KeySvgIcon className="w-3.5 h-3.5 shrink-0 text-[#12855F]" />
                    <span>Cambiar mi contraseña</span>
                  </span>
                  <span className="text-slate-400">
                    {showProfileChangePass ? "▲" : "▼"}
                  </span>
                </button>

                {showProfileChangePass && (
                  <form onSubmit={handleUpdatePassword} className="space-y-2.5">
                    <div>
                      <label
                        htmlFor="profile-new-pass"
                        className="block text-[11px] font-bold text-[#0B1C38] mb-1"
                      >
                        Nueva contraseña
                      </label>
                      <input
                        id="profile-new-pass"
                        type="password"
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="profile-confirm-pass"
                        className="block text-[11px] font-bold text-[#0B1C38] mb-1"
                      >
                        Confirmar nueva contraseña
                      </label>
                      <input
                        id="profile-confirm-pass"
                        type="password"
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repite la nueva contraseña"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-2.5 text-xs font-extrabold transition cursor-pointer"
                    >
                      {submitting
                        ? "Actualizando..."
                        : "Actualizar contraseña"}
                    </button>
                  </form>
                )}
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                disabled={submitting}
                className="w-full rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 py-3 text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
              >
                {submitting ? "Cerrando sesión..." : "Cerrar sesión"}
              </button>
            </div>
          ) : mode === "verify_otp" ? (
            /* OTP Verification Step (up to 8 digits) after signUp */
            <div className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
                >
                  {errorMsg}
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 font-semibold leading-relaxed"
                >
                  ✉️ {successMsg}
                </div>
              )}

              <form onSubmit={handleVerifySignupOtp} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="auth-otp"
                    className="block text-xs font-bold text-[#0B1C38] mb-1.5"
                  >
                    Código de 8 dígitos
                  </label>
                  <input
                    id="auth-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6,8}"
                    maxLength={8}
                    required
                    value={otpCode}
                    onChange={(e) => {
                      const digits = e.target.value
                        .replace(/\D/g, "")
                        .slice(0, 8);
                      setOtpCode(digits);
                      setErrorMsg(null);
                    }}
                    placeholder="Código de 8 dígitos"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-lg font-extrabold tracking-[0.25em] text-[#0B1C38] placeholder:tracking-normal placeholder:font-sans placeholder:text-xs placeholder:font-medium focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5 leading-snug">
                    Ingresa el código de verificación recibido en tu correo, o
                    abre el enlace de confirmación para iniciar sesión
                    automáticamente.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !(otpCode.trim().length >= 6 && otpCode.trim().length <= 8)
                  }
                  className="w-full rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-3 text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  {submitting
                    ? "Verificando código..."
                    : "Confirmar código y entrar"}
                </button>
              </form>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
                <button
                  type="button"
                  onClick={handleResendSignupOtp}
                  disabled={resendingOtp || submitting}
                  className="font-bold text-[#12855F] hover:text-[#0B1C38] disabled:opacity-50 cursor-pointer"
                >
                  {resendingOtp ? "Reenviando..." : "↻ Reenviar código"}
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode("login")}
                  className="font-semibold text-slate-500 hover:text-[#0B1C38] cursor-pointer"
                >
                  ← Ir a Iniciar sesión
                </button>
              </div>
            </div>
          ) : mode === "forgot_password" ? (
            /* Step 1: Enter email for Password Recovery */
            <div className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSendResetEmail} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Correo electrónico registrado
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="vecino@correo.com"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-60 text-white py-3 text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  {submitting
                    ? "Enviando solicitud..."
                    : "Enviar código de recuperación"}
                </button>
              </form>

              <div className="pt-1 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => handleSwitchMode("login")}
                  className="text-xs font-semibold text-slate-500 hover:text-[#0B1C38] cursor-pointer"
                >
                  ← Volver a Iniciar sesión
                </button>
              </div>
            </div>
          ) : mode === "reset_otp" ? (
            /* Step 2: Enter Recovery OTP (6-8 digits) + New Password + Confirm Password */
            <div className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
                >
                  {errorMsg}
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 font-semibold leading-relaxed"
                >
                  ✉️ {successMsg}
                </div>
              )}

              <form onSubmit={handleConfirmResetWithOtp} className="space-y-3">
                <div>
                  <label
                    htmlFor="reset-otp-code"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Código de 8 dígitos
                  </label>
                  <input
                    id="reset-otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6,8}"
                    maxLength={8}
                    required
                    value={otpCode}
                    onChange={(e) => {
                      const digits = e.target.value
                        .replace(/\D/g, "")
                        .slice(0, 8);
                      setOtpCode(digits);
                      setErrorMsg(null);
                    }}
                    placeholder="Código de 8 dígitos"
                    className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-center font-mono text-lg font-extrabold tracking-[0.25em] text-[#0B1C38] placeholder:tracking-normal placeholder:font-sans placeholder:text-xs placeholder:font-medium focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                    Ingresa el código de verificación recibido en tu correo.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Nueva contraseña
                  </label>
                  <input
                    id="reset-new-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Confirmar nueva contraseña
                  </label>
                  <input
                    id="reset-confirm-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repite tu nueva contraseña"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !(otpCode.trim().length >= 6 && otpCode.trim().length <= 8)
                  }
                  className="w-full rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-3 text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  {submitting
                    ? "Validando y actualizando..."
                    : "Actualizar contraseña y entrar"}
                </button>
              </form>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
                <button
                  type="button"
                  onClick={handleResendRecoveryEmail}
                  disabled={resendingOtp || submitting}
                  className="font-bold text-[#12855F] hover:text-[#0B1C38] disabled:opacity-50 cursor-pointer"
                >
                  {resendingOtp ? "Reenviando..." : "↻ Reenviar código"}
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode("login")}
                  className="font-semibold text-slate-500 hover:text-[#0B1C38] cursor-pointer"
                >
                  ← Ir a Iniciar sesión
                </button>
              </div>
            </div>
          ) : (
            /* Login / Register Form */
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleSwitchMode("login")}
                  className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                    mode === "login"
                      ? "bg-[#0B1C38] text-white shadow-xs"
                      : "text-slate-600 hover:text-[#0B1C38]"
                  }`}
                >
                  Iniciar sesión
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode("register")}
                  className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                    mode === "register"
                      ? "bg-[#18A878] text-white shadow-xs"
                      : "text-slate-600 hover:text-[#0B1C38]"
                  }`}
                >
                  Registrarse
                </button>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-semibold"
                >
                  {errorMsg}
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 font-semibold"
                >
                  {successMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                {mode === "register" && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-xs font-bold text-[#0B1C38] mb-1"
                    >
                      Nombre completo
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ej. María Gómez"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-bold text-[#0B1C38] mb-1"
                  >
                    Correo electrónico
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="vecino@correo.com"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-bold text-[#0B1C38]"
                    >
                      Contraseña
                    </label>
                    {mode === "login" && (
                      <button
                        type="button"
                        onClick={() => handleSwitchMode("forgot_password")}
                        className="text-[11px] font-bold text-[#12855F] hover:text-[#0B1C38] underline underline-offset-2 cursor-pointer"
                      >
                        ¿Olvidaste tu contraseña?
                      </button>
                    )}
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-[#0B1C38] focus:outline-none focus:ring-2 focus:ring-[#18A878]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-60 text-white py-3 text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  {submitting
                    ? "Procesando..."
                    : mode === "login"
                      ? "Entrar a VillaConecta"
                      : "Crear cuenta de vecino"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
