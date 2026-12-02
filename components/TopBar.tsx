"use client";

import Image from "next/image";
import { useAuth } from "@/components/AuthProvider";
import { resolveUserAvatarUrl } from "@/lib/supabase";
import { UserAvatar } from "@/components/UserAvatar";
import {
  MailboxSvgIcon,
  SignalOffIcon,
  SirenBeaconIcon,
} from "@/components/icons/VillaIcons";

interface TopBarProps {
  isOffline: boolean;
  unreadInboxCount?: number;
  onOpenSinSenal: () => void;
  onOpenCuadrante: () => void;
  onOpenInbox: () => void;
  onOpenMicroTour: () => void;
}

export function TopBar({
  isOffline,
  unreadInboxCount = 0,
  onOpenSinSenal,
  onOpenCuadrante,
  onOpenInbox,
  onOpenMicroTour,
}: TopBarProps) {
  const { user, profile, openAuthModal } = useAuth();
  const isAdmin = profile?.role === "admin";
  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email ||
    "Vecino";
  const avatarUrl = resolveUserAvatarUrl(
    profile,
    user?.user_metadata as Record<string, unknown> | undefined
  );

  const signalButton = (compactFullWidth: boolean) => (
    <button
      type="button"
      onClick={onOpenSinSenal}
      aria-label="Abrir modo Sin señal para apagones"
      className={`inline-flex items-center justify-center gap-1 rounded-full bg-amber-50 hover:bg-amber-100 active:scale-95 text-amber-950 border border-amber-300/80 px-2.5 py-1.5 text-[11px] font-bold shadow-xs transition cursor-pointer whitespace-nowrap ${
        compactFullWidth ? "flex-1" : "shrink-0"
      }`}
    >
      <SignalOffIcon className="w-3.5 h-3.5 shrink-0" />
      <span>Sin señal</span>
    </button>
  );

  const cuadranteButton = (compactFullWidth: boolean) => (
    <button
      type="button"
      onClick={onOpenCuadrante}
      aria-label="Llamar al Cuadrante policial y compartir GPS"
      className={`inline-flex items-center justify-center gap-1 rounded-full bg-red-600 hover:bg-red-700 active:scale-95 text-white px-2.5 py-1.5 text-[11px] font-bold shadow-sm transition cursor-pointer whitespace-nowrap ${
        compactFullWidth ? "flex-1" : "shrink-0"
      }`}
    >
      <SirenBeaconIcon className="w-3.5 h-3.5 shrink-0" />
      <span>Cuadrante</span>
    </button>
  );

  return (
    <header className="fixed top-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-[0_1px_10px_rgba(11,28,56,0.06)] safe-top">
      <div className="max-w-lg mx-auto px-3 py-2 sm:py-0 sm:h-16 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        {/* Row 1 (Mobile) / Full Row (sm+): Brand (never clipped) + utility controls */}
        <div className="flex items-center justify-between gap-2 sm:contents">
          {/* Brand logo + title — always full width, never truncated */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-center p-1 shadow-xs">
              <Image
                src="/logo-mark.png"
                alt="Logo VillaConecta"
                width={32}
                height={32}
                unoptimized
                priority
                className="w-full h-full object-contain"
              />
            </div>
            <div className="leading-tight shrink-0">
              <div className="text-[15px] font-extrabold tracking-tight whitespace-nowrap flex items-center">
                <span className="text-[#0B1C38]">Villa</span>
                <span className="text-[#18A878]">Conecta</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-medium text-slate-500 whitespace-nowrap">
                  Villa Carolina
                </span>
                {isOffline && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[8px] font-semibold whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    Offline
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right controls group */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* On sm+, Sin señal and Cuadrante sit inline on the single header row */}
            <div className="hidden sm:flex items-center gap-1.5">
              {signalButton(false)}
              {cuadranteButton(false)}
            </div>

            <button
              type="button"
              onClick={openAuthModal}
              aria-label={user ? "Abrir tu cuenta" : "Ingresar o registrarse"}
              title={user ? "Cuenta" : "Ingresar"}
              className={`relative inline-flex items-center gap-1.5 rounded-full border px-2 py-1.5 text-[11px] font-bold transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0 ${
                user
                  ? "bg-slate-100 hover:bg-slate-200/80 text-[#0B1C38] border-slate-300"
                  : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200"
              }`}
            >
              {user ? (
                <UserAvatar
                  avatarUrl={avatarUrl}
                  name={displayName}
                  size="xs"
                  isAdmin={isAdmin}
                />
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.1}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-3.5 h-3.5 shrink-0"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 20c1.6-3.6 4.7-5 8-5s6.4 1.4 8 5" />
                </svg>
              )}
              <span>{user ? "Cuenta" : "Ingresar"}</span>
            </button>

            <button
              type="button"
              onClick={onOpenInbox}
              aria-label={
                unreadInboxCount > 0
                  ? `Abrir buzón (${unreadInboxCount} sin leer)`
                  : "Abrir buzón de notificaciones"
              }
              title="Buzón de notificaciones"
              className="relative w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 text-[#0B1C38] border border-slate-200/90 flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <MailboxSvgIcon className="w-4 h-4 shrink-0" />
              {unreadInboxCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-red-600 text-white text-[9px] font-black leading-none flex items-center justify-center border-[1.5px] border-white"
                >
                  {unreadInboxCount > 9 ? "9+" : unreadInboxCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenMicroTour}
              aria-label="Abrir guía rápida de VillaConecta"
              title="Guía rápida (Tour)"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 text-[#0B1C38] border border-slate-200/90 text-xs font-extrabold flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              ?
            </button>
          </div>
        </div>

        {/* Row 2 (Mobile only < sm): Sin señal & Cuadrante pills neatly aligned */}
        <div className="flex sm:hidden items-center gap-2 pt-0.5">
          {signalButton(true)}
          {cuadranteButton(true)}
        </div>
      </div>
    </header>
  );
}
