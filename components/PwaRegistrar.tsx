"use client";

import { useEffect } from "react";

export function requestOfflineTilePrecache(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (!navigator.onLine) return;

  navigator.serviceWorker.ready
    .then((reg) => {
      reg.active?.postMessage({ type: "PRECACHE_VILLA_TILES" });
    })
    .catch(() => undefined);
}

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let tileTimer: number | null = null;

    const register = async () => {
      try {
        await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });

        // Precache Villa Carolina map tiles (z15-17) gently in background when online
        tileTimer = window.setTimeout(() => {
          requestOfflineTilePrecache();
        }, 2500);
      } catch (err) {
        console.warn("No se pudo registrar el Service Worker:", err);
      }
    };

    const handleOnline = () => {
      requestOfflineTilePrecache();
    };
    window.addEventListener("online", handleOnline);

    if (document.readyState === "complete") {
      void register();
    } else {
      window.addEventListener("load", register, { once: true });
    }

    return () => {
      if (tileTimer !== null) window.clearTimeout(tileTimer);
      window.removeEventListener("load", register);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  return null;
}
