"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  DENIED_NOTIFICATIONS_MESSAGE,
  completePushSubscription,
  getCurrentPushState,
  isIosNonStandalone,
  isPushSupported,
  syncExistingSubscriptionUser,
  type PushSupportState,
} from "@/lib/pushNotifications";
import { BellOffSvgIcon, BellSvgIcon } from "@/components/icons/VillaIcons";

interface PushNotificationButtonProps {
  variant?: "banner" | "card";
}

export function PushNotificationButton({
  variant = "banner",
}: PushNotificationButtonProps) {
  const { user } = useAuth();
  const [state, setState] = useState<PushSupportState>("checking");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    let active = true;
    void getCurrentPushState().then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, []);

  // Keep user_id linked in push_subscriptions if the user signs in after subscribing
  useEffect(() => {
    if (user?.id && state === "subscribed") {
      void syncExistingSubscriptionUser(user.id);
    }
  }, [user?.id, state]);

  const handleClick = async () => {
    // Synchronous pre-checks only (ZERO awaits before Notification.requestPermission)
    if (isIosNonStandalone()) {
      setState("ios_browser_only");
      setIsError(true);
      setFeedback(
        'En iPhone debes instalar VillaConecta en tu pantalla de inicio ("Agregar a inicio") para activar notificaciones.'
      );
      return;
    }

    if (!isPushSupported() || typeof Notification === "undefined") {
      setState("unsupported");
      setIsError(true);
      setFeedback("Tu navegador no soporta notificaciones Web Push.");
      return;
    }

    setBusy(true);
    setFeedback(null);
    setIsError(false);

    try {
      // FIRST async call directly inside onClick so Chrome preserves user gesture for the native prompt
      const permission = await Notification.requestPermission();

      if (permission === "denied") {
        setState("denied");
        setIsError(true);
        setFeedback(DENIED_NOTIFICATIONS_MESSAGE);
        return;
      }

      if (permission !== "granted") {
        setState("prompt");
        setIsError(true);
        setFeedback(
          "No se otorgó el permiso. Toca el botón nuevamente y elige 'Permitir' para recibir avisos."
        );
        return;
      }

      // Permission granted: verify Service Worker ready, subscribe with VAPID key, and save in push_subscriptions
      const result = await completePushSubscription(user?.id ?? null);
      if (result.ok) {
        setState("subscribed");
        setIsError(false);
        setFeedback(
          "¡Notificaciones activadas! Te avisaremos cuando se publique un evento en VillaNoticias."
        );
      } else {
        setState("prompt");
        setIsError(true);
        setFeedback(
          result.error ??
            "Error al registrar las notificaciones en el Service Worker."
        );
      }
    } catch (err) {
      setIsError(true);
      setFeedback(
        `No se pudo solicitar el permiso de notificaciones: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setBusy(false);
    }
  };

  if (state === "checking") {
    return null;
  }

  const isSubscribed = state === "subscribed";
  const isDenied = state === "denied";
  const isIosBrowser = state === "ios_browser_only";
  const isUnsupported = state === "unsupported";

  const feedbackBox = feedback && (
    <div
      role={isError ? "alert" : "status"}
      className={`rounded-xl px-3 py-2 text-[11px] font-semibold leading-snug border flex items-start justify-between gap-2 ${
        isError
          ? "bg-red-50 border-red-200 text-red-900"
          : "bg-emerald-50 border-emerald-200 text-[#12855F]"
      }`}
    >
      <span>
        {isError ? "⚠️ " : "✓ "}
        {feedback}
      </span>
      <button
        type="button"
        onClick={() => setFeedback(null)}
        aria-label="Cerrar aviso"
        className="shrink-0 text-[10px] font-extrabold opacity-70 hover:opacity-100 cursor-pointer"
      >
        ✕
      </button>
    </div>
  );

  if (variant === "card") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-[#0B1C38] flex items-center gap-1.5">
            <BellSvgIcon className="w-3.5 h-3.5 text-[#12855F] shrink-0" />
            <span>Alertas de eventos en VillaNoticias</span>
          </div>
          <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
            {isSubscribed
              ? "Recibirás notificaciones push cuando se publique un nuevo evento en Villa Carolina."
              : isIosBrowser
                ? 'Instala la app en tu inicio ("Agregar a inicio") para activar alertas en iPhone.'
                : isDenied
                  ? DENIED_NOTIFICATIONS_MESSAGE
                  : isUnsupported
                    ? "Este navegador no admite notificaciones Web Push."
                    : "Entérate al instante cuando la comunidad publique un evento nuevo."}
          </p>
        </div>

        <button
          type="button"
          disabled={busy || isUnsupported}
          onClick={() => void handleClick()}
          className={`w-full inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-3 text-xs font-extrabold transition cursor-pointer disabled:cursor-not-allowed ${
            isSubscribed
              ? "bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-[#12855F]"
              : isDenied
                ? "bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950"
                : isUnsupported
                  ? "bg-slate-100 text-slate-400 border border-slate-200"
                  : "bg-[#0B1C38] hover:bg-[#142e59] text-white shadow-xs"
          }`}
        >
          {isDenied ? (
            <BellOffSvgIcon className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <BellSvgIcon className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {busy
              ? "Activando notificaciones..."
              : isSubscribed
                ? "Notificaciones activadas ✓"
                : isDenied
                  ? "Notificaciones bloqueadas (ver cómo activar)"
                  : "Activar notificaciones de eventos"}
          </span>
        </button>

        {feedbackBox}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={busy || isUnsupported}
        onClick={() => void handleClick()}
        className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl py-2.5 px-3.5 text-xs font-extrabold border transition cursor-pointer disabled:cursor-not-allowed ${
          isSubscribed
            ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-[#12855F]"
            : isDenied
              ? "bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-950"
              : isUnsupported
                ? "bg-slate-100 border-slate-200 text-slate-500"
                : "bg-white hover:bg-slate-50 border-[#0B1C38]/20 text-[#0B1C38] shadow-xs"
        }`}
      >
        {isDenied ? (
          <BellOffSvgIcon className="w-4 h-4 shrink-0" />
        ) : (
          <BellSvgIcon className="w-4 h-4 shrink-0" />
        )}
        <span>
          {busy
            ? "Activando notificaciones..."
            : isSubscribed
              ? "Notificaciones activadas ✓"
              : isIosBrowser
                ? 'Instala la PWA ("Agregar a inicio") para activar notificaciones'
                : isDenied
                  ? "Notificaciones bloqueadas — Toca para ver cómo activarlas"
                  : isUnsupported
                    ? "Navegador sin soporte Web Push"
                    : "Activar notificaciones de eventos"}
        </span>
      </button>

      {isDenied && !feedback && (
        <div
          role="alert"
          className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] font-semibold text-amber-950 leading-snug"
        >
          ⚠️ {DENIED_NOTIFICATIONS_MESSAGE}
        </div>
      )}

      {feedbackBox}
    </div>
  );
}
