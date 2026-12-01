import { supabase } from "@/lib/supabase";

export type PushSupportState =
  | "checking"
  | "unsupported"
  | "ios_browser_only"
  | "denied"
  | "subscribed"
  | "prompt";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isIosNonStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  const standalone =
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true;
  return isIos && !standalone;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (!existing) {
    await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
  }
  return navigator.serviceWorker.ready;
}

export async function getCurrentPushState(): Promise<PushSupportState> {
  if (typeof window === "undefined") return "checking";
  if (isIosNonStandalone()) return "ios_browser_only";
  if (!isPushSupported()) return "unsupported";

  if (Notification.permission === "denied") {
    return "denied";
  }

  if (Notification.permission === "granted") {
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const sub = await registration?.pushManager?.getSubscription();
      if (sub) return "subscribed";
    } catch {
      // Fall through to prompt so user can re-register subscription
    }
  }

  return "prompt";
}

export async function subscribeToEventNotifications(
  userId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Entorno no compatible." };
  }

  if (isIosNonStandalone()) {
    return {
      ok: false,
      error:
        'En iPhone debes instalar VillaConecta en tu pantalla de inicio ("Agregar a inicio") para activar notificaciones.',
    };
  }

  if (!isPushSupported()) {
    return {
      ok: false,
      error: "Tu navegador no soporta notificaciones Web Push.",
    };
  }

  if (!VAPID_PUBLIC_KEY) {
    return {
      ok: false,
      error: "Falta configurar NEXT_PUBLIC_VAPID_PUBLIC_KEY en el servidor.",
    };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return {
        ok: false,
        error:
          permission === "denied"
            ? "Permiso bloqueado. Habilita las notificaciones para VillaConecta en la configuración de tu navegador."
            : "No se otorgó permiso para mostrar notificaciones.",
      };
    }

    const registration = await getReadyRegistration();
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }

    const json = subscription.toJSON();
    const endpoint = json.endpoint ?? subscription.endpoint;
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;

    if (!endpoint || !p256dh || !auth) {
      return {
        ok: false,
        error: "No se pudieron obtener las llaves de suscripción del dispositivo.",
      };
    }

    const { error: upsertError } = await supabase
      .from("push_subscriptions")
      .upsert(
        {
          endpoint,
          p256dh,
          auth,
          user_id: userId ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" }
      );

    if (upsertError) {
      return {
        ok: false,
        error: `Error al guardar suscripción en Supabase: ${upsertError.message}`,
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudieron activar las notificaciones.",
    };
  }
}

export async function syncExistingSubscriptionUser(
  userId: string
): Promise<void> {
  if (!isPushSupported() || Notification.permission !== "granted") return;
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    const json = subscription.toJSON();
    const endpoint = json.endpoint ?? subscription.endpoint;
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!endpoint || !p256dh || !auth) return;

    await supabase.from("push_subscriptions").upsert(
      {
        endpoint,
        p256dh,
        auth,
        user_id: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );
  } catch {
    // Non-blocking background sync
  }
}
