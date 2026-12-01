"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  CommunityChatIcon,
  GiftSvgIcon,
  MapPinSvgIcon,
  NewspaperSvgIcon,
  SmartphoneSvgIcon,
} from "@/components/icons/VillaIcons";

const INTRO_SEEN_KEY = "villaconecta_pwa_intro_seen";
const DISMISSED_KEY = "villaconecta_pwa_onboarding_dismissed";

type OnboardingStep = 1 | 2;
type GuidePlatform = "android" | "ios";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PwaOnboardingModalProps {
  onVisibilityChange?: (state: { open: boolean; settled: boolean }) => void;
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
    true;
  return standaloneMedia || iosStandalone;
}

function hasAlreadySeenIntro(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return (
      window.localStorage.getItem(INTRO_SEEN_KEY) === "true" ||
      window.localStorage.getItem(DISMISSED_KEY) === "true"
    );
  } catch {
    return false;
  }
}

function persistIntroSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INTRO_SEEN_KEY, "true");
    window.localStorage.setItem(DISMISSED_KEY, "true");
  } catch {
    // Ignore storage errors in restricted private browsing modes
  }
}

const FEATURES = [
  {
    id: "mapas",
    title: "MapasConecta",
    description:
      "Reporta fallas de alumbrado público, ubica canecas/basuras y traza rutas peatonales seguras dentro del barrio.",
    accent: "bg-emerald-50 border-emerald-200/80 text-[#12855F]",
  },
  {
    id: "veci",
    title: "VeciConecta",
    description:
      "Chat vecinal en tiempo real para alertas rápidas, avisos de convivencia y apoyo entre residentes.",
    accent: "bg-sky-50 border-sky-200/80 text-sky-800",
  },
  {
    id: "noticias",
    title: "VillaNoticias",
    description:
      "Entérate de eventos comunitarios, jornadas y avisos importantes de Villa Carolina.",
    accent: "bg-amber-50 border-amber-200/80 text-amber-900",
  },
  {
    id: "beneficios",
    title: "VillaBeneficios (Gana y Redime)",
    description:
      "Gana puntos cada vez que tus reportes en el mapa sean aprobados, sube de rango vecinal y canjea tus puntos por descuentos y bonos exclusivos en negocios locales de Villa Carolina.",
    accent: "bg-purple-50 border-purple-200/80 text-purple-900",
  },
] as const;

function FeatureIcon({ id }: { id: (typeof FEATURES)[number]["id"] }) {
  if (id === "mapas") return <MapPinSvgIcon className="w-4 h-4" />;
  if (id === "veci") return <CommunityChatIcon className="w-4 h-4" />;
  if (id === "noticias") return <NewspaperSvgIcon className="w-4 h-4" />;
  return <GiftSvgIcon className="w-4 h-4" />;
}

export function PwaOnboardingModal({
  onVisibilityChange,
}: PwaOnboardingModalProps = {}) {
  const { user, loading } = useAuth();
  const [open, setOpen] = useState(false);
  const [settled, setSettled] = useState(false);
  const [step, setStep] = useState<OnboardingStep>(1);
  const [platform, setPlatform] = useState<GuidePlatform>("android");
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installingNative, setInstallingNative] = useState(false);
  const evaluatedRef = useRef(false);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onVisibilityChange?.({ open: open && !user, settled });
  }, [open, user, settled, onVisibilityChange]);

  const handleDismiss = useCallback(() => {
    persistIntroSeen();
    setOpen(false);
  }, []);

  const goToStep = useCallback((nextStep: OnboardingStep) => {
    setStep(nextStep);
    bodyScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  // Capture native beforeinstallprompt & appinstalled events
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      persistIntroSeen();
      setDeferredPrompt(null);
      setOpen(false);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  // Decide once after auth resolves whether to show the welcome/onboarding modal
  useEffect(() => {
    if (loading || evaluatedRef.current) return;
    evaluatedRef.current = true;

    // Never open for signed-in users, already-installed standalone PWAs, or repeat visits
    if (user || isStandaloneMode() || hasAlreadySeenIntro()) {
      const settleTimer = window.setTimeout(() => setSettled(true), 0);
      return () => window.clearTimeout(settleTimer);
    }

    const timer = window.setTimeout(() => {
      if (isStandaloneMode()) {
        setSettled(true);
        return;
      }

      const isIosDevice = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
      setPlatform(isIosDevice ? "ios" : "android");

      // Mark immediately on first mount so it never reappears on this device
      persistIntroSeen();
      setOpen(true);
      setSettled(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loading, user]);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleDismiss();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, handleDismiss]);

  const handleNativeInstall = async () => {
    if (!deferredPrompt) return;
    setInstallingNative(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === "accepted") {
        persistIntroSeen();
        setOpen(false);
      }
    } catch {
      // Keep manual instructions visible if native prompt is dismissed
    } finally {
      setInstallingNative(false);
    }
  };

  if (!open || user) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-onboarding-title"
      onClick={handleDismiss}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar with step dots (1 / 2) + Close X */}
        <div className="px-4 pt-3.5 pb-2 border-b border-slate-100 bg-gradient-to-b from-[#f4faf8] to-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <button
                type="button"
                onClick={() => goToStep(1)}
                aria-label="Ir al paso 1"
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  step === 1
                    ? "w-6 bg-[#18A878]"
                    : "w-2 bg-slate-300 hover:bg-slate-400"
                }`}
              />
              <button
                type="button"
                onClick={() => goToStep(2)}
                aria-label="Ir al paso 2"
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  step === 2
                    ? "w-6 bg-[#18A878]"
                    : "w-2 bg-slate-300 hover:bg-slate-400"
                }`}
              />
            </div>
            <span className="text-[11px] font-extrabold text-slate-500">
              {step} / 2
            </span>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Cerrar bienvenida"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-[#0B1C38] flex items-center justify-center text-sm font-extrabold transition cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Scrollable step content */}
        <div
          ref={bodyScrollRef}
          className="overflow-y-auto px-4 py-3.5 space-y-3"
        >
          {/* STEP 1: WHAT IS VILLACONECTA? */}
          {step === 1 && (
            <>
              <div className="flex flex-col items-center text-center">
                <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200/90 shadow-md p-1.5 flex items-center justify-center mb-1.5">
                  <Image
                    src="/logo-mark.png"
                    alt="Logo oficial de VillaConecta"
                    width={42}
                    height={42}
                    unoptimized
                    priority
                    className="w-full h-full object-contain"
                  />
                </div>

                <h2
                  id="pwa-onboarding-title"
                  className="text-base sm:text-lg font-extrabold tracking-tight text-[#0B1C38] leading-snug"
                >
                  Bienvenido a{" "}
                  <span className="text-[#0B1C38]">Villa</span>
                  <span className="text-[#18A878]">Conecta</span>
                </h2>
                <p className="text-[11px] text-slate-600 leading-snug mt-1 max-w-sm">
                  La plataforma comunitaria hecha por y para los vecinos de
                  Villa Carolina. Nuestro objetivo es conectar al barrio para
                  cuidarnos entre todos, mantener limpias nuestras calles y
                  estar al día con lo que pasa en el sector.
                </p>
              </div>

              {/* 4 compact feature cards in a clean 2x2 grid */}
              <div className="grid grid-cols-2 gap-2">
                {FEATURES.map((item) => (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-slate-200/90 bg-slate-50/75 p-2.5 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div
                        aria-hidden="true"
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${item.accent}`}
                      >
                        <FeatureIcon id={item.id} />
                      </div>
                      <h3 className="text-[11px] font-extrabold text-[#0B1C38] leading-tight">
                        {item.title}
                      </h3>
                    </div>
                    <p className="text-[10px] text-slate-600 leading-snug">
                      {item.description}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* STEP 2: INSTALL PWA ON YOUR PHONE */}
          {step === 2 && (
            <>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200/90 shadow-sm p-1.5 flex items-center justify-center shrink-0">
                  <Image
                    src="/logo-mark.png"
                    alt="Logo oficial de VillaConecta"
                    width={36}
                    height={36}
                    unoptimized
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <h2
                    id="pwa-onboarding-title"
                    className="text-base font-extrabold tracking-tight text-[#0B1C38] leading-snug"
                  >
                    Instálala en tu celular
                  </h2>
                  <p className="text-[11px] font-semibold text-[#12855F]">
                    Aplicación Web (PWA) · Gratis y ligera
                  </p>
                </div>
              </div>

              {/* Brief PWA explanation */}
              <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200/90 px-3 py-2 flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className="w-5 h-5 rounded-full bg-[#18A878] text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5"
                >
                  ✦
                </span>
                <p className="text-[11px] leading-snug text-[#0B1C38]">
                  <strong>VillaConecta</strong> es una aplicación web (PWA):
                  instálala directo desde tu navegador sin ir a la tienda de
                  aplicaciones para usarla a pantalla completa y recibir
                  notificaciones.
                </p>
              </div>

              {/* 1-tap native install CTA when browser supports beforeinstallprompt */}
              {deferredPrompt && (
                <button
                  type="button"
                  disabled={installingNative}
                  onClick={() => void handleNativeInstall()}
                  className="w-full rounded-2xl bg-[#18A878] hover:bg-[#12855F] active:scale-[0.99] disabled:opacity-60 text-white py-2.5 px-4 text-xs font-extrabold shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <SmartphoneSvgIcon className="w-4 h-4 shrink-0" />
                  <span>
                    {installingNative
                      ? "Abriendo instalación..."
                      : "Instalar VillaConecta ahora"}
                  </span>
                </button>
              )}

              {/* Platform selector: Android (Chrome) vs iPhone (Safari) */}
              <div
                role="tablist"
                aria-label="Seleccionar sistema operativo para instalar"
                className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={platform === "android"}
                  onClick={() => setPlatform("android")}
                  className={`rounded-xl py-1.5 px-2.5 text-xs font-extrabold transition cursor-pointer ${
                    platform === "android"
                      ? "bg-[#0B1C38] text-white shadow-xs"
                      : "text-slate-600 hover:text-[#0B1C38]"
                  }`}
                >
                  Android (Chrome)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={platform === "ios"}
                  onClick={() => setPlatform("ios")}
                  className={`rounded-xl py-1.5 px-2.5 text-xs font-extrabold transition cursor-pointer ${
                    platform === "ios"
                      ? "bg-[#0B1C38] text-white shadow-xs"
                      : "text-slate-600 hover:text-[#0B1C38]"
                  }`}
                >
                  iPhone (Safari)
                </button>
              </div>

              {/* ANDROID (CHROME) VISUAL STEP-BY-STEP GUIDE */}
              {platform === "android" && (
                <div className="space-y-2">
                  {/* Step 1: Three dots menu */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5">
                    <div className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#0B1C38] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <p className="text-[11.5px] font-bold text-[#0B1C38] leading-snug">
                        Toca los tres puntos{" "}
                        <span className="inline-flex items-center justify-center rounded bg-[#0B1C38] text-white px-1.5 text-[11px] font-black">
                          ⋮
                        </span>{" "}
                        arriba a la derecha en Chrome.
                      </p>
                    </div>

                    <div className="rounded-xl bg-[#1b1c1f] text-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 shadow-inner">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <svg
                          viewBox="0 0 24 24"
                          className="w-3.5 h-3.5 text-slate-300 shrink-0"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z"
                          />
                        </svg>
                        <div className="flex-1 min-w-0 rounded-full bg-[#2c2e33] px-2.5 py-0.5 text-[10px] text-slate-300 truncate font-medium">
                          villa-conecta.vercel.app
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-slate-300 font-light">
                          +
                        </span>
                        <span className="w-4 h-4 rounded border border-slate-400 text-[8px] font-bold flex items-center justify-center text-slate-300">
                          1
                        </span>
                        <div className="relative flex items-center justify-center">
                          <span className="absolute -inset-1 rounded-full bg-[#18A878]/35 animate-ping" />
                          <span className="relative w-6 h-6 rounded-full bg-[#18A878] text-white ring-2 ring-emerald-300 flex items-center justify-center text-sm font-black shadow-md">
                            ⋮
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Step 2: Instalar y crear acceso directo */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5">
                    <div className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#0B1C38] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <p className="text-[11.5px] font-bold text-[#0B1C38] leading-snug">
                        Toca{" "}
                        <span className="text-[#12855F]">
                          &ldquo;Instalar y crear acceso directo&rdquo;
                        </span>{" "}
                        (o <em>&ldquo;Agregar a la pantalla principal&rdquo;</em>
                        ).
                      </p>
                    </div>

                    <div className="rounded-xl bg-[#2a2c2f] text-slate-200 p-1.5 space-y-1 shadow-inner text-[10.5px]">
                      <div className="flex items-center gap-2 px-2 py-0.5 text-slate-400">
                        <span className="w-3.5 text-center text-[10px]">
                          📄
                        </span>
                        <span>Mostrar el Modo de lectura</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[#18A878]/25 border-2 border-[#18A878] px-2 py-1 text-white font-bold">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <svg
                            viewBox="0 0 24 24"
                            className="w-3.5 h-3.5 text-emerald-300 shrink-0"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M12 3v9m0 0l-3-3m3 3l3-3M4 13v4a2 2 0 002 2h12a2 2 0 002-2v-4"
                            />
                          </svg>
                          <span className="truncate">
                            Instalar y crear acceso directo
                          </span>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#18A878] text-white px-1.5 py-0.5 text-[9px] font-extrabold">
                          ◀ Toca
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Step 3: Elige Instalar + Home Screen Icon Preview */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                    <div className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#0B1C38] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <p className="text-[11.5px] font-bold text-[#0B1C38] leading-snug">
                        Elige{" "}
                        <span className="text-[#12855F]">
                          &ldquo;Instalar&rdquo;
                        </span>{" "}
                        (en vez de <em>&ldquo;Crear acceso directo&rdquo;</em>)
                        y tendrás el ícono en tu inicio.
                      </p>
                    </div>

                    <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                      <div className="rounded-xl bg-[#2a2c2f] text-white p-2 space-y-1 shadow-inner">
                        <div className="flex items-center justify-between gap-1.5 rounded-lg bg-[#18A878]/30 border-2 border-[#18A878] px-2 py-1">
                          <span className="text-[11px] font-extrabold flex items-center gap-1">
                            <span aria-hidden="true">⬇️</span>
                            <span>Instalar</span>
                          </span>
                          <span className="rounded-full bg-[#18A878] text-white px-1.5 py-0.5 text-[9px] font-extrabold">
                            ✓ Sí
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1.5 rounded-lg bg-white/5 px-2 py-0.5 text-slate-400">
                          <span className="text-[10px] line-through">
                            Crear acceso directo
                          </span>
                          <span className="text-[9px] text-slate-500">No</span>
                        </div>
                      </div>

                      <div className="rounded-xl bg-gradient-to-b from-[#0B1C38] to-[#16315e] px-2.5 py-1.5 flex flex-col items-center justify-center shadow-sm">
                        <div className="w-10 h-10 rounded-2xl bg-white p-1 shadow-md ring-2 ring-emerald-400/70 flex items-center justify-center">
                          <Image
                            src="/icons/icon-192x192.png"
                            alt="Ícono VillaConecta en pantalla de inicio"
                            width={32}
                            height={32}
                            unoptimized
                            className="w-full h-full object-contain rounded-lg"
                          />
                        </div>
                        <span className="mt-1 text-[9px] font-bold text-white tracking-tight">
                          VillaConecta
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* IPHONE (SAFARI) VISUAL STEP-BY-STEP GUIDE */}
              {platform === "ios" && (
                <div className="space-y-2">
                  {/* Step 1: Share */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5">
                    <div className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#0B1C38] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <p className="text-[11.5px] font-bold text-[#0B1C38] leading-snug">
                        Toca{" "}
                        <span className="text-[#12855F]">Compartir</span>{" "}
                        (cuadro con flecha hacia arriba) en la barra inferior de
                        Safari.
                      </p>
                    </div>

                    <div className="rounded-xl bg-[#1b1c1f] text-slate-400 px-4 py-1.5 flex items-center justify-between shadow-inner">
                      <span className="text-xs">‹</span>
                      <span className="text-xs">›</span>
                      <div className="relative flex items-center justify-center">
                        <span className="absolute -inset-1 rounded-full bg-[#18A878]/35 animate-ping" />
                        <span className="relative w-6 h-6 rounded-full bg-[#18A878] text-white ring-2 ring-emerald-300 flex items-center justify-center shadow-md">
                          <svg
                            viewBox="0 0 24 24"
                            className="w-3.5 h-3.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M12 3v12m0-12l-4 4m4-4l4 4M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6"
                            />
                          </svg>
                        </span>
                      </div>
                      <span className="text-xs">📖</span>
                      <span className="text-xs">❏</span>
                    </div>
                  </div>

                  {/* Step 2: Agregar a inicio */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5">
                    <div className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#0B1C38] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <p className="text-[11.5px] font-bold text-[#0B1C38] leading-snug">
                        Desliza y toca{" "}
                        <span className="text-[#12855F]">
                          &ldquo;Agregar a inicio&rdquo;
                        </span>
                        .
                      </p>
                    </div>

                    <div className="rounded-xl bg-[#2a2c2f] p-1.5 shadow-inner">
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[#18A878]/25 border-2 border-[#18A878] px-2.5 py-1 text-white text-[11px] font-bold">
                        <span>Agregar a inicio</span>
                        <span className="w-4 h-4 rounded border border-emerald-300 text-emerald-200 flex items-center justify-center text-[11px] font-black">
                          +
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Step 3: Tap Agregar + Home screen icon preview */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                    <div className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#0B1C38] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <p className="text-[11.5px] font-bold text-[#0B1C38] leading-snug">
                        Pulsa{" "}
                        <span className="text-[#12855F]">
                          &ldquo;Agregar&rdquo;
                        </span>{" "}
                        arriba a la derecha y verás el ícono en tu inicio.
                      </p>
                    </div>

                    <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                      <div className="rounded-xl bg-[#2a2c2f] text-white p-2 shadow-inner space-y-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-slate-400">Cancelar</span>
                          <span className="font-bold text-slate-200">
                            Agregar a inicio
                          </span>
                          <span className="rounded-md bg-[#18A878] text-white px-2 py-0.5 font-extrabold">
                            Agregar
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400 truncate">
                          villa-conecta.vercel.app
                        </p>
                      </div>

                      <div className="rounded-xl bg-gradient-to-b from-[#0B1C38] to-[#16315e] px-2.5 py-1.5 flex flex-col items-center justify-center shadow-sm">
                        <div className="w-10 h-10 rounded-2xl bg-white p-1 shadow-md ring-2 ring-emerald-400/70 flex items-center justify-center">
                          <Image
                            src="/icons/icon-192x192.png"
                            alt="Ícono VillaConecta en pantalla de inicio"
                            width={32}
                            height={32}
                            unoptimized
                            className="w-full h-full object-contain rounded-lg"
                          />
                        </div>
                        <span className="mt-1 text-[9px] font-bold text-white tracking-tight">
                          VillaConecta
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky step-aware footer */}
        <div className="px-4 py-3 border-t border-slate-100 bg-white shrink-0">
          {step === 1 ? (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="w-full rounded-xl bg-[#0B1C38] hover:bg-[#142e59] active:scale-[0.99] text-white py-3 px-4 text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                Siguiente: Cómo instalar la app →
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full py-1.5 text-[11px] font-bold text-slate-500 hover:text-[#0B1C38] transition cursor-pointer"
              >
                Saltar
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-3 px-3.5 text-xs font-bold transition shrink-0 cursor-pointer"
              >
                ← Atrás
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="flex-1 rounded-xl bg-[#18A878] hover:bg-[#12855F] active:scale-[0.99] text-white py-3 px-3.5 text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                ¡Entendido, explorar VillaConecta!
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
