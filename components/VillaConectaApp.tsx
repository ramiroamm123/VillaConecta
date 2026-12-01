"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AuthProvider, useAuth } from "@/components/AuthProvider";
import { TopBar } from "@/components/TopBar";
import { BottomNav, type AppTab } from "@/components/BottomNav";
import { SinSenalModal } from "@/components/modals/SinSenalModal";
import { CuadranteModal } from "@/components/modals/CuadranteModal";
import { AuthModal } from "@/components/modals/AuthModal";
import { PwaOnboardingModal } from "@/components/modals/PwaOnboardingModal";
import { ImportantEventModal } from "@/components/modals/ImportantEventModal";
import { NewEventRealtimeBanner } from "@/components/NewEventRealtimeBanner";
import {
  MicroTourPopover,
  getTabForTourStep,
  hasSeenMicroTour,
  markMicroTourSeen,
  type MicroTourStepId,
} from "@/components/MicroTourPopover";
import { SignalOffIcon } from "@/components/icons/VillaIcons";
import type { MapMode } from "@/lib/mapReports";
import { MapasConectaTab } from "@/components/tabs/MapasConectaTab";
import { VeciConectaTab } from "@/components/tabs/VeciConectaTab";
import { VillaNoticiasTab } from "@/components/tabs/VillaNoticiasTab";
import { VillaBeneficiosTab } from "@/components/tabs/VillaBeneficiosTab";
import {
  fetchAndCacheOfflineRouteToCC,
  loadLastLocation,
  loadSavedOfflineRoute,
  saveLastLocation,
  type SavedLastLocation,
  type SavedOfflineRoute,
} from "@/lib/lastLocation";

function VillaConectaShell() {
  const {
    bannedNotice,
    clearBannedNotice,
    passwordChangedToast,
    clearPasswordChangedToast,
  } = useAuth();
  const [activeTab, setActiveTab] = useState<AppTab>("mapas");
  const [sinSenalOpen, setSinSenalOpen] = useState(false);
  const [cuadranteOpen, setCuadranteOpen] = useState(false);
  const [pwaOnboardingState, setPwaOnboardingState] = useState<{
    open: boolean;
    settled: boolean;
  }>({ open: false, settled: false });
  const [microTourOpen, setMicroTourOpen] = useState(false);
  const [microTourStep, setMicroTourStep] = useState<MicroTourStepId>("1a");
  const [activeMapMode, setActiveMapMode] = useState<MapMode>("alumbrado");
  const wasOnboardingOpenRef = useRef(false);

  const openMicroTourFromStart = useCallback(() => {
    setMicroTourStep("1a");
    setActiveTab("mapas");
    setMicroTourOpen(true);
  }, []);

  const handleMicroTourStepChange = useCallback((next: MicroTourStepId) => {
    setMicroTourStep(next);
    setActiveTab(getTabForTourStep(next));
  }, []);

  const handleMicroTourClose = useCallback(() => {
    markMicroTourSeen();
    setMicroTourOpen(false);
  }, []);

  const handlePwaOnboardingChange = useCallback(
    (next: { open: boolean; settled: boolean }) => {
      setPwaOnboardingState(next);
      // Show micro-tour automatically once right after closing the initial introduction
      if (wasOnboardingOpenRef.current && !next.open && !hasSeenMicroTour()) {
        openMicroTourFromStart();
      }
      wasOnboardingOpenRef.current = next.open;
    },
    [openMicroTourFromStart]
  );
  const [isOffline, setIsOffline] = useState(false);
  const [lastLocation, setLastLocation] = useState<SavedLastLocation | null>(
    null
  );
  const [offlineRoute, setOfflineRoute] = useState<SavedOfflineRoute | null>(
    null
  );

  // Sync online/offline status & load stored GPS + cached OSRM route from localStorage
  useEffect(() => {
    const syncStatus = () => setIsOffline(!navigator.onLine);
    const hydrateTimer = window.setTimeout(() => {
      syncStatus();
      const storedLoc = loadLastLocation();
      const storedRoute = loadSavedOfflineRoute();
      setLastLocation(storedLoc);
      setOfflineRoute(storedRoute);

      // Pre-cache real OSRM route when online if we already have a saved GPS
      if (storedLoc && navigator.onLine) {
        void fetchAndCacheOfflineRouteToCC(storedLoc).then((r) => {
          setOfflineRoute(r);
        });
      }
    }, 0);

    const handleLocationUpdated = (event: Event) => {
      const custom = event as CustomEvent<SavedLastLocation>;
      if (custom.detail) {
        setLastLocation(custom.detail);
      }
    };

    const handleRouteUpdated = (event: Event) => {
      const custom = event as CustomEvent<SavedOfflineRoute>;
      if (custom.detail) {
        setOfflineRoute(custom.detail);
      }
    };

    // Open target tab directly if launched from a push notification (/?tab=noticias or ?tab=beneficios)
    const params = new URLSearchParams(window.location.search);
    const initialTab = params.get("tab");
    const tabTimer =
      initialTab === "noticias" ||
      initialTab === "chat" ||
      initialTab === "mapas" ||
      initialTab === "beneficios"
        ? window.setTimeout(() => setActiveTab(initialTab), 0)
        : null;

    // Listen for Service Worker notificationclick navigation messages
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; tab?: AppTab } | null;
      if (
        data?.type === "OPEN_TAB" &&
        (data.tab === "noticias" ||
          data.tab === "chat" ||
          data.tab === "mapas" ||
          data.tab === "beneficios")
      ) {
        setActiveTab(data.tab);
      }
    };
    navigator.serviceWorker?.addEventListener("message", handleSwMessage);

    window.addEventListener("online", syncStatus);
    window.addEventListener("offline", syncStatus);
    window.addEventListener(
      "villaconecta:last-location",
      handleLocationUpdated
    );
    window.addEventListener("villaconecta:offline-route", handleRouteUpdated);

    return () => {
      window.clearTimeout(hydrateTimer);
      if (tabTimer !== null) window.clearTimeout(tabTimer);
      navigator.serviceWorker?.removeEventListener("message", handleSwMessage);
      window.removeEventListener("online", syncStatus);
      window.removeEventListener("offline", syncStatus);
      window.removeEventListener(
        "villaconecta:last-location",
        handleLocationUpdated
      );
      window.removeEventListener(
        "villaconecta:offline-route",
        handleRouteUpdated
      );
    };
  }, []);

  // Automatically keep last GPS & OSRM route updated in localStorage while online and permitted
  useEffect(() => {
    if (isOffline) return;
    if (typeof window === "undefined" || !("geolocation" in navigator)) return;

    let cancelled = false;

    const captureIfPermitted = async () => {
      if (!navigator.onLine || cancelled) return;

      let canAutoCapture = true;
      if ("permissions" in navigator && navigator.permissions?.query) {
        try {
          const perm = await navigator.permissions.query({
            name: "geolocation",
          });
          canAutoCapture = perm.state === "granted";
        } catch {
          canAutoCapture = false;
        }
      }

      if (!canAutoCapture || cancelled) return;

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          const saved = saveLastLocation({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          });
          setLastLocation(saved);
        },
        () => undefined,
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    };

    void captureIfPermitted();
    const interval = window.setInterval(
      () => void captureIfPermitted(),
      3 * 60 * 1000
    );

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [isOffline]);

  return (
    <div className="min-h-dvh flex flex-col bg-[#f4f7f9] text-[#0b1c38]">
      <TopBar
        isOffline={isOffline}
        onOpenSinSenal={() => setSinSenalOpen(true)}
        onOpenCuadrante={() => setCuadranteOpen(true)}
        onOpenMicroTour={openMicroTourFromStart}
      />

      <main className="flex-1 w-full max-w-lg mx-auto px-3 pt-20 pb-24">
        {/* Live Realtime top banner when a new VillaNoticias event is published */}
        <NewEventRealtimeBanner
          onGoToNoticias={() => setActiveTab("noticias")}
        />

        {/* Password updated confirmation toast/banner */}
        {passwordChangedToast && (
          <div
            role="status"
            className="mb-3 rounded-2xl bg-emerald-50 border border-emerald-300 px-3.5 py-3 flex items-start justify-between gap-2 shadow-sm"
          >
            <div className="flex items-start gap-2">
              <span className="w-5 h-5 rounded-full bg-[#18A878] text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                ✓
              </span>
              <p className="text-xs font-bold text-emerald-950 leading-relaxed">
                {passwordChangedToast}
              </p>
            </div>
            <button
              type="button"
              onClick={clearPasswordChangedToast}
              aria-label="Cerrar confirmación"
              className="shrink-0 w-6 h-6 rounded-full bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-center cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Banned account automatic sign-out notice */}
        {bannedNotice && (
          <div
            role="alert"
            className="mb-3 rounded-2xl bg-red-50 border border-red-300 px-3.5 py-3 flex items-start justify-between gap-2 shadow-xs"
          >
            <p className="text-xs font-bold text-red-900 leading-relaxed">
              🚫 {bannedNotice}
            </p>
            <button
              type="button"
              onClick={clearBannedNotice}
              aria-label="Cerrar aviso"
              className="shrink-0 w-6 h-6 rounded-full bg-red-100 hover:bg-red-200 text-red-900 text-xs font-bold flex items-center justify-center cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Offline status bar with 1-tap access to Sin señal modal */}
        {isOffline && (
          <div
            role="status"
            className="mb-3 rounded-2xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-xs"
          >
            <p className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
              <SignalOffIcon className="w-4 h-4 shrink-0 text-amber-800" />
              <span>
                Sin conexión a internet. El mapa de emergencia está disponible
                offline.
              </span>
            </p>
            <button
              type="button"
              onClick={() => setSinSenalOpen(true)}
              className="shrink-0 rounded-full bg-amber-500 text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer"
            >
              Abrir
            </button>
          </div>
        )}

        {activeTab === "mapas" && (
          <MapasConectaTab
            microTourStep={microTourOpen ? microTourStep : null}
            onMicroTourStepChange={handleMicroTourStepChange}
            onMicroTourSkip={handleMicroTourClose}
            onMapModeChange={setActiveMapMode}
          />
        )}
        {activeTab === "chat" && <VeciConectaTab />}
        {activeTab === "noticias" && <VillaNoticiasTab />}
        {activeTab === "beneficios" && <VillaBeneficiosTab />}
      </main>

      <MicroTourPopover
        open={microTourOpen}
        step={microTourStep}
        activeMapMode={activeMapMode}
        onStepChange={handleMicroTourStepChange}
        onClose={handleMicroTourClose}
      />

      <BottomNav activeTab={activeTab} onChangeTab={setActiveTab} />

      <SinSenalModal
        open={sinSenalOpen}
        isOffline={isOffline}
        lastLocation={lastLocation}
        offlineRoute={offlineRoute}
        onUpdateLastLocation={setLastLocation}
        onUpdateOfflineRoute={setOfflineRoute}
        onClose={() => setSinSenalOpen(false)}
        onOpenCuadrante={() => setCuadranteOpen(true)}
      />

      <CuadranteModal
        open={cuadranteOpen}
        onClose={() => setCuadranteOpen(false)}
      />

      <AuthModal />
      <PwaOnboardingModal onVisibilityChange={handlePwaOnboardingChange} />
      <ImportantEventModal
        blocked={
          !pwaOnboardingState.settled ||
          pwaOnboardingState.open ||
          microTourOpen
        }
        onGoToNoticias={() => setActiveTab("noticias")}
      />
    </div>
  );
}

export function VillaConectaApp() {
  return (
    <AuthProvider>
      <VillaConectaShell />
    </AuthProvider>
  );
}
