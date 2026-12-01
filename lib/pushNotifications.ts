import { supabase } from "@/lib/supabase";

export type PushSupportState =
  | "checking"
  | "unsupported"
  | "ios_browser_only"
  | "denied"
  | "subscribed"
  | "prompt";

const VAPID_PUBLIC_KEY = (
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""
).trim();

export const DENIED_NOTIFICATIONS_MESSAGE =
  "Tienes las notificaciones bloqueadas en tu navegador. Actívalas tocando el ícono junto a la barra de dirección → Permisos → Notificaciones";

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

export function urlBase64ToUint8Array(
  base64String: string
): Uint8Array<ArrayBuffer> {
  const cleaned = base64String.trim();
  const padding = "=".repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function waitForReadyServiceWorker(
  timeoutMs = 8000
): Promise<ServiceWorkerRegistration> {
  if (!("serviceWorker" in navigator)) {
    throw new Error(
      "Este navegador no tiene Service Worker habilitado (verifica usar HTTPS)."
    );
  }

  let reg = await navigator.serviceWorker.getRegistration("/");
  if (!reg) {
    try {
      reg = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
        updateViaCache: "none",
      });
    } catch (err) {
      throw new Error(
        `No se pudo registrar el Service Worker (/sw.js): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  let timerId: number | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = window.setTimeout(() => {
      reject(
        new Error(
          "El Service Worker (/sw.js) tardó demasiado en activarse. Recarga la página e intenta nuevamente."
        )
      );
    }, timeoutMs);
  });

  try {
    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      timeoutPromise,
    ]);
    return readyReg;
  } finally {
    if (timerId !== null) window.clearTimeout(timerId);
  }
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
      // Allow user to re-subscribe if reading existing subscription fails
    }
  }

  return "prompt";
}

/**
 * Completes Service Worker readiness, VAPID push subscription, and Supabase upsert.
 * Must be called ONLY after `Notification.requestPermission()` returns `"granted"`
 * directly inside the user's click handler.
 */
export async function completePushSubscription(
  userId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  if (!VAPID_PUBLIC_KEY) {
    return {
      ok: false,
      error:
        "Error de clave VAPID: falta configurar NEXT_PUBLIC_VAPID_PUBLIC_KEY en las variables de entorno.",
    };
  }

  let applicationServerKey: Uint8Array<ArrayBuffer>;
  try {
    applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
    if (applicationServerKey.byteLength < 60) {
      throw new Error("Longitud de clave VAPID inválida.");
    }
  } catch (err) {
    return {
      ok: false,
      error: `La clave NEXT_PUBLIC_VAPID_PUBLIC_KEY tiene un formato inválido: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  let registration: ServiceWorkerRegistration;
  try {
    registration = await waitForReadyServiceWorker(8000);
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo iniciar el Service Worker para notificaciones.",
    };
  }

  if (!registration.pushManager) {
    return {
      ok: false,
      error:
        "El Service Worker está activo pero PushManager no está disponible en este navegador.",
    };
  }

  let subscription: PushSubscription;
  try {
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      subscription = existing;
    } else {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }
  } catch (err) {
    // If an old subscription exists with a different VAPID key, unsubscribe and retry once
    try {
      const stale = await registration.pushManager.getSubscription();
      if (stale) {
        await stale.unsubscribe();
      }
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    } catch (retryErr) {
      const detail =
        retryErr instanceof Error
          ? retryErr.message
          : err instanceof Error
            ? err.message
            : "Error desconocido en pushManager.subscribe";
      return {
        ok: false,
        error: `No se pudo crear la suscripción Web Push (verifica la clave VAPID y el Service Worker): ${detail}`,
      };
    }
  }

  const json = subscription.toJSON();
  const endpoint = json.endpoint ?? subscription.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;

  if (!endpoint || !p256dh || !auth) {
    return {
      ok: false,
      error:
        "El navegador no devolvió las llaves criptográficas (p256dh/auth) de la suscripción push.",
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
      error: `No se pudo guardar en push_subscriptions (Supabase): ${upsertError.message}`,
    };
  }

  return { ok: true };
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
