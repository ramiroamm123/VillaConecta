"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  getCurrentPushState,
  subscribeToEventNotifications,
  syncExistingSubscriptionUser,
  type PushSupportState,
} from "@/lib/pushNotifications";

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

  const handleActivate = async () => {
    setBusy(true);
    setFeedback(null);
    setIsError(false);

    try {
      const result = await subscribeToEventNotifications(user?.id ?? null);
      if (result.ok) {
        setState("subscribed");
        setFeedback(
          "¡Listo! Te avisaremos cuando se publique un evento en VillaNoticias."
        );
      } else {
        const refreshed = await getCurrentPushState();
        setState(refreshed);
        setIsError(true);
        setFeedback(
          result.error ?? "No se pudieron activar las notificaciones."
        );
      }
    } finally {
      setBusy(false);
    }
  };

  if (state === "checking") {
    return null;
  }

  const isSubscribed = state === "subscribed";
  const isBlocked = state === "denied";
  const isIosBrowser = state === "ios_browser_only";
  const isUnsupported = state === "unsupported";

  if (variant === "card") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-[#0B1C38]">
              🔔 Alertas de eventos en VillaNoticias
            </div>
            <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
              {isSubscribed
                ? "Recibirás notificaciones push cuando se publique un nuevo evento en Villa Carolina."
                : isIosBrowser
                  ? 'Instala la app en tu inicio ("Agregar a inicio") para activar alertas en iPhone.'
                  : isBlocked
                    ? "Notificaciones bloqueadas en el navegador. Habilítalas en ajustes del sitio."
                    : isUnsupported
                      ? "Este navegador no admite notificaciones Web Push."
                      : "Entérate al instante cuando la comunidad publique un evento nuevo."}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={busy || isBlocked || isUnsupported || isIosBrowser}
          onClick={() => void handleActivate()}
          className={`w-full rounded-xl py-2.5 px-3 text-xs font-extrabold transition cursor-pointer disabled:cursor-not-allowed ${
            isSubscribed
              ? "bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-[#12855F]"
              : isBlocked || isUnsupported || isIosBrowser
                ? "bg-slate-100 text-slate-400 border border-slate-200"
                : "bg-[#0B1C38] hover:bg-[#142e59] text-white shadow-xs"
          }`}
        >
          {busy
            ? "Activando notificaciones..."
            : isSubscribed
              ? "Notificaciones activadas ✓"
              : "🔔 Activar notificaciones de eventos"}
        </button>

        {feedback && (
          <p
            role={isError ? "alert" : "status"}
            className={`text-[11px] font-semibold leading-snug ${
              isError ? "text-red-700" : "text-[#12855F]"
            }`}
          >
            {feedback}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        disabled={busy || isBlocked || isUnsupported || isIosBrowser}
        onClick={() => void handleActivate()}
        className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl py-2.5 px-3.5 text-xs font-extrabold border transition cursor-pointer disabled:cursor-not-allowed ${
          isSubscribed
            ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-[#12855F]"
            : isBlocked || isUnsupported || isIosBrowser
              ? "bg-slate-100 border-slate-200 text-slate-500"
              : "bg-white hover:bg-slate-50 border-[#0B1C38]/20 text-[#0B1C38] shadow-xs"
        }`}
      >
        <span aria-hidden="true">{isSubscribed ? "🔔" : "🔔"}</span>
        <span>
          {busy
            ? "Activando notificaciones..."
            : isSubscribed
              ? "Notificaciones activadas ✓"
              : isIosBrowser
                ? 'Instala la PWA ("Agregar a inicio") para activar notificaciones'
                : isBlocked
                  ? "Notificaciones bloqueadas en el navegador"
                  : isUnsupported
                    ? "Navegador sin soporte Web Push"
                    : "Activar notificaciones de eventos"}
        </span>
      </button>

      {feedback && (
        <p
          role={isError ? "alert" : "status"}
          className={`px-2 text-[11px] font-semibold leading-snug ${
            isError ? "text-red-700" : "text-[#12855F]"
          }`}
        >
          {feedback}
        </p>
      )}
    </div>
  );
}
