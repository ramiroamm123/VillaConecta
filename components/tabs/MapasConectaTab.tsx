"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, resolveUserAvatarUrl } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { UserAvatar } from "@/components/UserAvatar";
import {
  COLLECTION_REWARD_POINTS,
  CONFIRMATIONS_TO_RESOLVE,
  LIKES_TO_APPROVE,
  VILLA_CAROLINA_CENTER,
  awardCollectionPointsIfNeeded,
  awardReportPointsIfNeeded,
  belongsToMode,
  computeAggregates,
  formatWasteTypeLabel,
  isVideoEvidenceUrl,
  normalizeMapReport,
  normalizeVote,
  resolveReportPinVisual,
  updateMapReportCollection,
  type MapMode,
  type MapReport,
  type MapReportType,
  type MapReportVote,
} from "@/lib/mapReports";
import {
  calculateWalkingRoute,
  haversineMeters,
  type ComputedRoute,
  type LatLngPoint,
} from "@/lib/routing";
import { saveLastLocation } from "@/lib/lastLocation";
import { isPointInsideVillaCarolina } from "@/lib/villaCarolinaBounds";
import {
  fetchOsmTrashCansWithCache,
  loadCachedOsmTrashCans,
  type OsmTrashCan,
} from "@/lib/osmTrashCans";
import { MapReportModal } from "@/components/modals/MapReportModal";
import { ResolveReportModal } from "@/components/modals/ResolveReportModal";
import { GeminiRequestModal } from "@/components/modals/GeminiRequestModal";
import { RejectReasonModal } from "@/components/modals/RejectReasonModal";
import {
  sendApprovalInboxMessage,
  sendRejectionInboxMessage,
} from "@/lib/inboxMessages";
import { AddressSearchInput } from "@/components/map/AddressSearchInput";
import type { GeocodeResult } from "@/app/api/geocode/route";
import {
  CheckCircleSvgIcon,
  CompassDirectionIcon,
  CrosshairGpsIcon,
  DebrisBricksIcon,
  HandsRankSvgIcon,
  MapPinSvgIcon,
  RecycleTriangleIcon,
  SparklesSvgIcon,
  StarSvgIcon,
  StreetLampIcon,
  ThumbDownSvgIcon,
  ThumbUpSvgIcon,
  TrashBinLidIcon,
  TrashBinRecycleIcon,
  WalkSvgIcon,
} from "@/components/icons/VillaIcons";
import type { MicroTourStepId } from "@/components/MicroTourPopover";

const LeafletMap = dynamic(() => import("@/components/map/LeafletMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[#eaf2f5] text-xs text-slate-600">
      <span className="w-6 h-6 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
      <span>Cargando mapa interactivo de Villa Carolina...</span>
    </div>
  ),
});

const LANDMARKS: { label: string; point: LatLngPoint }[] = [
  { label: "C.C. Villa Carolina", point: { lat: 11.02117, lng: -74.81677 } },
  { label: "Parque Villa Carolina", point: { lat: 11.02309, lng: -74.8156 } },
];

type PickingTarget = "report" | "route_origin" | "route_destination" | null;
type StatusFilter = "activos" | "revision" | "resueltos";
type WasteTypeFilter =
  | "todos"
  | "escombros"
  | "reciclable"
  | "organico"
  | "ordinario_mixto"
  | "especiales";

function matchesWasteTypeFilter(
  report: Pick<MapReport, "report_type" | "waste_type">,
  filter: WasteTypeFilter
): boolean {
  if (filter === "todos") return true;
  if (filter === "escombros") {
    return report.report_type === "debris_trash";
  }
  if (report.report_type !== "trash_can") return false;
  const visual = resolveReportPinVisual(report);
  if (filter === "reciclable") return visual.variant === "bin_recyclable";
  if (filter === "organico") return visual.variant === "bin_organic";
  if (filter === "ordinario_mixto") return visual.variant === "bin_ordinary";
  if (filter === "especiales") return visual.variant === "bin_special";
  return true;
}

const STORAGE_BUCKET = "villaconecta-media";

function extractStoragePathFromUrl(
  imageUrl: string | null | undefined
): string | null {
  if (!imageUrl) return null;
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const idx = imageUrl.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = imageUrl.slice(idx + marker.length).split("?")[0];
  if (!rawPath) return null;
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

interface MapasConectaTabProps {
  microTourStep?: MicroTourStepId | null;
  onMicroTourStepChange?: (next: MicroTourStepId) => void;
  onMicroTourSkip?: () => void;
  onMapModeChange?: (mode: MapMode) => void;
}

export function MapasConectaTab({
  microTourStep = null,
  onMicroTourStepChange,
  onMicroTourSkip,
  onMapModeChange,
}: MapasConectaTabProps = {}) {
  const { user, profile, openAuthModal, refreshProfile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [mapMode, setMapMode] = useState<MapMode>("alumbrado");
  const [createModalDemoMode, setCreateModalDemoMode] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("activos");
  const [wasteTypeFilter, setWasteTypeFilter] =
    useState<WasteTypeFilter>("todos");

  const [reports, setReports] = useState<MapReport[]>([]);
  const [votes, setVotes] = useState<MapReportVote[]>([]);
  const [reportAuthors, setReportAuthors] = useState<
    Record<string, { full_name: string | null; avatar_url: string | null; role: string }>
  >({});
  const [osmTrashCans, setOsmTrashCans] = useState<OsmTrashCan[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [selectedOsmBinId, setSelectedOsmBinId] = useState<string | null>(null);
  const [userLocation, setUserLocation] = useState<LatLngPoint | null>(null);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [centerNeighborhoodNonce, setCenterNeighborhoodNonce] = useState(0);
  const [locatingGps, setLocatingGps] = useState(false);

  // Create report flow
  const [createModalType, setCreateModalType] = useState<MapReportType | null>(
    null
  );
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [pickedReportCoords, setPickedReportCoords] = useState<LatLngPoint>({
    lat: VILLA_CAROLINA_CENTER[0],
    lng: VILLA_CAROLINA_CENTER[1],
  });
  const [reportCoordsManuallyPicked, setReportCoordsManuallyPicked] =
    useState(false);
  const [pickingTarget, setPickingTarget] = useState<PickingTarget>(null);

  // Resolve & Gemini modals
  const [resolveModalOpen, setResolveModalOpen] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);

  // Route planner state
  const [routePanelOpen, setRoutePanelOpen] = useState(false);
  const [routeOrigin, setRouteOrigin] = useState<LatLngPoint | null>(null);
  const [routeDestination, setRouteDestination] = useState<LatLngPoint | null>(
    null
  );
  const [originQuery, setOriginQuery] = useState("");
  const [destinationQuery, setDestinationQuery] = useState("");
  const [originOutsideWarning, setOriginOutsideWarning] = useState(false);
  const [destinationOutsideWarning, setDestinationOutsideWarning] =
    useState(false);
  const [focusPoint, setFocusPoint] = useState<LatLngPoint | null>(null);
  const [focusPointNonce, setFocusPointNonce] = useState(0);
  const [activeRoute, setActiveRoute] = useState<ComputedRoute | null>(null);
  const [computingRoute, setComputingRoute] = useState(false);
  const [quickBinMeta, setQuickBinMeta] = useState<{
    title: string;
    wasteType: string | null;
    source: "comunitaria" | "osm" | "escombros";
    badgeLabel?: string;
  } | null>(null);
  const [quickBinError, setQuickBinError] = useState<string | null>(null);

  // Action feedback
  const [busyAction, setBusyAction] = useState(false);
  const [confirmDeleteReport, setConfirmDeleteReport] =
    useState<MapReport | null>(null);
  const [deletingReportId, setDeletingReportId] = useState<string | null>(null);
  const [pendingRejectAction, setPendingRejectAction] = useState<{
    kind: "map_report" | "collection_evidence";
    report: MapReport;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const triggerReload = useCallback(() => {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }, []);

  // Load reports + votes from Supabase
  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const [reportsRes, votesRes] = await Promise.all([
          supabase
            .from("map_reports")
            .select("*")
            .neq("status", "rejected")
            .order("created_at", { ascending: false }),
          supabase.from("map_report_votes").select("*"),
        ]);

        if (!active) return;

        if (reportsRes.error) {
          setFetchError(reportsRes.error.message);
          setReports([]);
        } else {
          setFetchError(null);
          const normalized = ((reportsRes.data ?? []) as Record<
            string,
            unknown
          >[]).map(normalizeMapReport);
          setReports(normalized);

          const authorIds = Array.from(
            new Set(
              normalized
                .flatMap((r) => [r.author_id, r.collected_by_user_id])
                .filter((id): id is string => Boolean(id))
            )
          );
          if (authorIds.length > 0) {
            const { data: authorsData } = await supabase
              .from("profiles")
              .select("*")
              .in("id", authorIds);
            if (active && Array.isArray(authorsData)) {
              const nextAuthors: Record<
                string,
                { full_name: string | null; avatar_url: string | null; role: string }
              > = {};
              for (const row of authorsData as Record<string, unknown>[]) {
                const id = String(row.id ?? "");
                if (id) {
                  nextAuthors[id] = {
                    full_name:
                      typeof row.full_name === "string" ? row.full_name : null,
                    avatar_url:
                      typeof row.avatar_url === "string" ? row.avatar_url : null,
                    role: typeof row.role === "string" ? row.role : "neighbor",
                  };
                }
              }
              setReportAuthors(nextAuthors);
            }
          }
        }

        if (!votesRes.error && Array.isArray(votesRes.data)) {
          const normalizedVotes = (votesRes.data as Record<string, unknown>[])
            .map(normalizeVote)
            .filter((v): v is MapReportVote => v !== null);
          setVotes(normalizedVotes);
        } else {
          setVotes([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [reloadTick, user?.id]);

  // Load OpenStreetMap trash cans from Overpass API with localStorage cache (non-blocking)
  useEffect(() => {
    let active = true;

    const loadOsmBins = async () => {
      const cached = loadCachedOsmTrashCans();
      if (active && cached.length > 0) {
        setOsmTrashCans(cached);
      }

      const fresh = await fetchOsmTrashCansWithCache();
      if (active) {
        setOsmTrashCans(fresh);
      }
    };

    void loadOsmBins();
    return () => {
      active = false;
    };
  }, []);

  // Request browser GPS silently on mount (6000 ms timeout) for initial animated flyTo
  useEffect(() => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) return;
    let active = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!active) return;
        saveLastLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => undefined,
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
    return () => {
      active = false;
    };
  }, []);

  const modeReports = useMemo(
    () => reports.filter((r) => belongsToMode(r.report_type, mapMode)),
    [reports, mapMode]
  );

  const statusFilteredReports = useMemo(() => {
    if (statusFilter === "resueltos") {
      return modeReports.filter((r) => r.status === "resolved");
    }
    if (statusFilter === "revision") {
      return modeReports.filter((r) => r.status === "pending_review");
    }
    // "activos": approved + pending_review so neighbors see active hazards and pending pins to validate
    return modeReports.filter(
      (r) => r.status === "approved" || r.status === "pending_review"
    );
  }, [modeReports, statusFilter]);

  const hasSpecialBins = useMemo(
    () =>
      mapMode === "residuos" &&
      statusFilteredReports.some(
        (r) =>
          r.report_type === "trash_can" &&
          resolveReportPinVisual(r).variant === "bin_special"
      ),
    [mapMode, statusFilteredReports]
  );

  const visibleReports = useMemo(() => {
    if (mapMode !== "residuos" || wasteTypeFilter === "todos") {
      return statusFilteredReports;
    }
    return statusFilteredReports.filter((r) =>
      matchesWasteTypeFilter(r, wasteTypeFilter)
    );
  }, [mapMode, statusFilteredReports, wasteTypeFilter]);

  const visibleOsmTrashCans = useMemo(() => {
    if (mapMode !== "residuos") return [];
    if (wasteTypeFilter === "todos") return osmTrashCans;
    if (wasteTypeFilter === "escombros") return [];
    return osmTrashCans.filter((b) =>
      matchesWasteTypeFilter(
        { report_type: "trash_can", waste_type: b.wasteType },
        wasteTypeFilter
      )
    );
  }, [mapMode, osmTrashCans, wasteTypeFilter]);

  const activeDarkSpots = useMemo<LatLngPoint[]>(
    () =>
      reports
        .filter(
          (r) =>
            r.report_type === "light_outage" &&
            (r.status === "approved" || r.status === "pending_review")
        )
        .map((r) => ({ lat: r.lat, lng: r.lng })),
    [reports]
  );

  const selectedReport = useMemo(
    () => visibleReports.find((r) => r.id === selectedReportId) ?? null,
    [visibleReports, selectedReportId]
  );

  const selectedOsmBin = useMemo(
    () =>
      mapMode === "residuos"
        ? visibleOsmTrashCans.find((b) => b.id === selectedOsmBinId) ?? null
        : null,
    [mapMode, visibleOsmTrashCans, selectedOsmBinId]
  );

  const selectedAgg = useMemo(
    () =>
      selectedReport
        ? computeAggregates(selectedReport, votes, user?.id ?? null)
        : null,
    [selectedReport, votes, user?.id]
  );

  const handleSwitchMode = (nextMode: MapMode) => {
    setMapMode(nextMode);
    onMapModeChange?.(nextMode);
    setWasteTypeFilter("todos");
    setSelectedReportId(null);
    setSelectedOsmBinId(null);
    setActiveRoute(null);
    setRouteOrigin(null);
    setRouteDestination(null);
    setRoutePanelOpen(false);
    setQuickBinMeta(null);
    setQuickBinError(null);
    setOriginQuery("");
    setDestinationQuery("");
    setOriginOutsideWarning(false);
    setDestinationOutsideWarning(false);
    setPickingTarget(null);

    if (microTourStep === "1a") {
      onMicroTourStepChange?.("1b");
    }
  };

  // Sync interactive tour demo modal when user navigates manually into or out of Sub-step 1C
  useEffect(() => {
    if (microTourStep === "1c") {
      const openTimer = window.setTimeout(() => {
        setCreateModalDemoMode(true);
        setCreateModalType((prev) =>
          prev ?? (mapMode === "alumbrado" ? "light_outage" : "trash_can")
        );
        setPickedReportCoords((prev) =>
          isPointInsideVillaCarolina(prev.lat, prev.lng)
            ? prev
            : {
                lat: VILLA_CAROLINA_CENTER[0],
                lng: VILLA_CAROLINA_CENTER[1],
              }
        );
        setCreateModalOpen(true);
      }, 0);
      return () => window.clearTimeout(openTimer);
    }

    const closeTimer = window.setTimeout(() => {
      setCreateModalDemoMode((wasDemo) => {
        if (wasDemo) {
          setCreateModalOpen(false);
        }
        return false;
      });
    }, 0);
    return () => window.clearTimeout(closeTimer);
  }, [microTourStep, mapMode]);

  const handleLocateMe = () => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      showToast("Tu navegador no soporta GPS.");
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        saveLastLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        if (
          !isPointInsideVillaCarolina(
            pos.coords.latitude,
            pos.coords.longitude
          )
        ) {
          showToast(
            "Tu GPS actual está fuera del perímetro de Villa Carolina."
          );
        }
        setRecenterNonce((n) => n + 1);
        setLocatingGps(false);
      },
      () => {
        showToast("No se pudo obtener tu ubicación GPS.");
        setRecenterNonce((n) => n + 1);
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleOpenCreateReport = (type: MapReportType) => {
    const isTourGuided =
      microTourStep === "1a" ||
      microTourStep === "1b" ||
      microTourStep === "1c";

    // In guided micro-tour mode, open the report interface in demo preview even without an account
    if (isTourGuided) {
      setCreateModalDemoMode(true);
      setCreateModalType(type);
      const initialCoords =
        userLocation &&
        isPointInsideVillaCarolina(userLocation.lat, userLocation.lng)
          ? userLocation
          : {
              lat: VILLA_CAROLINA_CENTER[0],
              lng: VILLA_CAROLINA_CENTER[1],
            };
      setPickedReportCoords(initialCoords);
      setCreateModalOpen(true);
      if (microTourStep !== "1c") {
        onMicroTourStepChange?.("1c");
      }
      return;
    }

    if (!user) {
      openAuthModal();
      return;
    }
    setCreateModalDemoMode(false);
    setCreateModalType(type);
    const initialCoords =
      userLocation &&
      isPointInsideVillaCarolina(userLocation.lat, userLocation.lng)
        ? userLocation
        : {
            lat: VILLA_CAROLINA_CENTER[0],
            lng: VILLA_CAROLINA_CENTER[1],
          };
    setPickedReportCoords(initialCoords);
    setReportCoordsManuallyPicked(false);
    setCreateModalOpen(true);
  };

  const handleMapClick = useCallback(
    (point: LatLngPoint) => {
      if (pickingTarget === "report") {
        setPickedReportCoords(point);
        setReportCoordsManuallyPicked(true);
        if (!isPointInsideVillaCarolina(point.lat, point.lng)) {
          showToast("Este punto está fuera del perímetro de Villa Carolina.");
        }
        setPickingTarget(null);
        setCreateModalOpen(true);
        return;
      }
      if (pickingTarget === "route_origin") {
        setRouteOrigin(point);
        setOriginQuery(`${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`);
        setOriginOutsideWarning(
          !isPointInsideVillaCarolina(point.lat, point.lng)
        );
        setActiveRoute(null);
        setPickingTarget(null);
        return;
      }
      if (pickingTarget === "route_destination") {
        setRouteDestination(point);
        setDestinationQuery(`${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`);
        setDestinationOutsideWarning(
          !isPointInsideVillaCarolina(point.lat, point.lng)
        );
        setActiveRoute(null);
        setPickingTarget(null);
      }
    },
    [pickingTarget, showToast]
  );

  const handleSelectOriginPlace = (place: GeocodeResult) => {
    const pt = { lat: place.lat, lng: place.lng };
    setRouteOrigin(pt);
    setOriginOutsideWarning(!place.insidePerimeter);
    setActiveRoute(null);
    setFocusPoint(pt);
    setFocusPointNonce((n) => n + 1);
  };

  const handleSelectDestinationPlace = (place: GeocodeResult) => {
    const pt = { lat: place.lat, lng: place.lng };
    setRouteDestination(pt);
    setDestinationOutsideWarning(!place.insidePerimeter);
    setActiveRoute(null);
    setFocusPoint(pt);
    setFocusPointNonce((n) => n + 1);
  };

  const handleCalculateRoute = async (
    customOrigin?: LatLngPoint,
    customDestination?: LatLngPoint
  ) => {
    const origin =
      customOrigin ??
      routeOrigin ??
      userLocation ?? {
        lat: VILLA_CAROLINA_CENTER[0],
        lng: VILLA_CAROLINA_CENTER[1],
      };
    const destination = customDestination ?? routeDestination;

    if (!destination) {
      showToast("Elige primero un destino en el mapa o selecciona un lugar.");
      return;
    }

    setRouteOrigin(origin);
    setRouteDestination(destination);
    setComputingRoute(true);
    try {
      const result = await calculateWalkingRoute({
        origin,
        destination,
        avoidDarkSpots: mapMode === "alumbrado" ? activeDarkSpots : [],
      });
      setActiveRoute(result);
    } finally {
      setComputingRoute(false);
    }
  };

  const requestCurrentGps = (): Promise<LatLngPoint | null> =>
    new Promise((resolve) => {
      if (typeof window === "undefined" || !("geolocation" in navigator)) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          };
          saveLastLocation({
            lat: loc.lat,
            lng: loc.lng,
            accuracy: pos.coords.accuracy,
          });
          setUserLocation(loc);
          resolve(loc);
        },
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 9000, maximumAge: 5000 }
      );
    });

  const handleRouteToNearestBin = async (options?: {
    forceFreshGps?: boolean;
    specificBin?: {
      kind: "supabase" | "osm" | "escombros";
      id: string;
      title: string;
      wasteType: string | null;
      lat: number;
      lng: number;
    };
  }) => {
    setRoutePanelOpen(true);
    setQuickBinError(null);
    setComputingRoute(true);

    try {
      const isDebrisFilter = wasteTypeFilter === "escombros";

      const candidateTargets = isDebrisFilter
        ? visibleReports
            .filter((r) => r.report_type === "debris_trash")
            .map((r) => ({
              kind: "escombros" as const,
              id: r.id,
              title: r.title,
              wasteType: r.waste_type,
              lat: r.lat,
              lng: r.lng,
            }))
        : [
            // Approved community trash cans matching the active waste filter
            ...reports
              .filter(
                (r) =>
                  r.report_type === "trash_can" &&
                  r.status === "approved" &&
                  matchesWasteTypeFilter(r, wasteTypeFilter)
              )
              .map((r) => ({
                kind: "supabase" as const,
                id: r.id,
                title: r.title,
                wasteType: r.waste_type,
                lat: r.lat,
                lng: r.lng,
              })),
            // OSM bins matching the active waste filter
            ...visibleOsmTrashCans.map((b) => ({
              kind: "osm" as const,
              id: b.id,
              title: b.title,
              wasteType: b.wasteType,
              lat: b.lat,
              lng: b.lng,
            })),
          ];

      if (!options?.specificBin && candidateTargets.length === 0) {
        setActiveRoute(null);
        setQuickBinMeta(null);
        setQuickBinError(
          isDebrisFilter
            ? "No hay puntos de escombros visibles en este filtro."
            : wasteTypeFilter === "todos"
              ? "Aún no hay canecas registradas cerca."
              : "No hay canecas aprobadas de este tipo registradas cerca."
        );
        return;
      }

      const origin =
        !options?.forceFreshGps && userLocation
          ? userLocation
          : await requestCurrentGps();

      if (!origin || !isPointInsideVillaCarolina(origin.lat, origin.lng)) {
        setActiveRoute(null);
        setQuickBinMeta(null);
        setQuickBinError(
          isDebrisFilter
            ? "Activa tu GPS dentro de Villa Carolina para ubicar el punto de escombros más cercano."
            : "Activa tu GPS dentro de Villa Carolina para ubicarte la caneca más cercana."
        );
        return;
      }

      let target = options?.specificBin ?? candidateTargets[0];
      if (!options?.specificBin) {
        let bestDist = haversineMeters(origin, {
          lat: target.lat,
          lng: target.lng,
        });
        for (const item of candidateTargets.slice(1)) {
          const d = haversineMeters(origin, { lat: item.lat, lng: item.lng });
          if (d < bestDist) {
            bestDist = d;
            target = item;
          }
        }
      }

      if (target.kind === "osm") {
        setSelectedReportId(null);
        setSelectedOsmBinId(target.id);
      } else {
        setSelectedOsmBinId(null);
        setSelectedReportId(target.id);
      }

      const filterBadgeLabel =
        target.kind === "escombros"
          ? "Punto de escombros más cercano"
          : wasteTypeFilter === "reciclable"
            ? "Caneca de reciclaje más cercana"
            : wasteTypeFilter === "organico"
              ? "Caneca orgánica más cercana"
              : wasteTypeFilter === "ordinario_mixto"
                ? "Caneca ordinaria/mixta más cercana"
                : "Caneca más cercana encontrada";

      setRouteOrigin(origin);
      setRouteDestination({ lat: target.lat, lng: target.lng });
      setQuickBinMeta({
        title: target.title,
        wasteType: target.wasteType,
        source:
          target.kind === "osm"
            ? "osm"
            : target.kind === "escombros"
              ? "escombros"
              : "comunitaria",
        badgeLabel: filterBadgeLabel,
      });

      const result = await calculateWalkingRoute({
        origin,
        destination: { lat: target.lat, lng: target.lng },
        avoidDarkSpots: [],
      });
      setActiveRoute(result);
    } finally {
      setComputingRoute(false);
    }
  };

  const handleClearQuickBinRoute = () => {
    setRoutePanelOpen(false);
    setActiveRoute(null);
    setRouteOrigin(null);
    setRouteDestination(null);
    setQuickBinMeta(null);
    setQuickBinError(null);
  };

  // Neighbor Like / Dislike on pending_review
  const handleReviewVote = async (
    report: MapReport,
    voteType: "like" | "dislike"
  ) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!selectedAgg) return;
    if (selectedAgg.userReviewVote === voteType) return;

    setBusyAction(true);
    try {
      // Remove opposite review vote if present
      if (selectedAgg.userReviewVote) {
        await supabase
          .from("map_report_votes")
          .delete()
          .eq("report_id", report.id)
          .eq("user_id", user.id)
          .in("vote_type", ["like", "dislike"]);
      }

      const { error } = await supabase.from("map_report_votes").insert({
        report_id: report.id,
        user_id: user.id,
        vote_type: voteType,
      });

      if (error) {
        showToast(`No se pudo registrar tu voto: ${error.message}`);
        return;
      }

      const nextLikes =
        selectedAgg.likes +
        (voteType === "like"
          ? 1
          : selectedAgg.userReviewVote === "like"
            ? -1
            : 0);
      const nextDislikes =
        selectedAgg.dislikes +
        (voteType === "dislike"
          ? 1
          : selectedAgg.userReviewVote === "dislike"
            ? -1
            : 0);

      const shouldAutoApprove =
        voteType === "like" && nextLikes >= LIKES_TO_APPROVE;

      await supabase
        .from("map_reports")
        .update({
          likes_count: Math.max(0, nextLikes),
          dislikes_count: Math.max(0, nextDislikes),
          ...(shouldAutoApprove ? { status: "approved" } : {}),
        })
        .eq("id", report.id);

      if (shouldAutoApprove) {
        if (report.status === "pending_review") {
          await awardReportPointsIfNeeded(
            report.id,
            report.author_id,
            report.points_awarded
          );
          const visual = resolveReportPinVisual(report);
          await sendApprovalInboxMessage({
            userId: report.author_id,
            itemType: "map_report",
            itemId: report.id,
            itemTitle: report.title,
            itemCategory: visual.label,
            message:
              "Tu reporte en el mapa fue validado por la comunidad y ya está activo en Villa Carolina (+50 pts).",
            pointsAwarded: 50,
          });
          void refreshProfile();
        }
        showToast(
          "¡Validado por la comunidad! El pin pasó a estado Aprobado (+50 pts al autor)."
        );
      } else {
        showToast(
          voteType === "like"
            ? `Voto registrado (${nextLikes}/${LIKES_TO_APPROVE} para aprobación automática).`
            : "Voto negativo registrado."
        );
      }

      triggerReload();
    } finally {
      setBusyAction(false);
    }
  };

  // Admin direct approve / reject
  const handleAdminStatus = async (
    report: MapReport,
    status: "approved" | "rejected",
    rejectionReason?: string
  ) => {
    if (!isAdmin) return;
    setBusyAction(true);
    try {
      const wasPending = report.status === "pending_review";
      const { error } = await supabase
        .from("map_reports")
        .update({ status })
        .eq("id", report.id);
      if (error) {
        showToast(`Error al actualizar: ${error.message}`);
        return;
      }
      if (status === "approved" && wasPending) {
        await awardReportPointsIfNeeded(
          report.id,
          report.author_id,
          report.points_awarded
        );
        const visual = resolveReportPinVisual(report);
        await sendApprovalInboxMessage({
          userId: report.author_id,
          itemType: "map_report",
          itemId: report.id,
          itemTitle: report.title,
          itemCategory: visual.label,
          message:
            "Tu reporte en el mapa fue aprobado por el administrador y ya está activo en Villa Carolina (+50 pts).",
          pointsAwarded: 50,
        });
        void refreshProfile();
      }
      if (status === "rejected" && rejectionReason) {
        const visual = resolveReportPinVisual(report);
        await sendRejectionInboxMessage({
          userId: report.author_id,
          itemType: "map_report",
          itemId: report.id,
          itemTitle: report.title,
          itemCategory: visual.label,
          reason: rejectionReason,
          rejectedBy: user?.id ?? null,
        });
      }
      showToast(
        status === "approved"
          ? wasPending
            ? "Reporte aprobado por [Admin] (+50 pts sumados al vecino)."
            : "Reporte aprobado por [Admin]."
          : "Reporte rechazado y motivo enviado al buzón del vecino."
      );
      if (status === "rejected") setSelectedReportId(null);
      triggerReload();
    } finally {
      setBusyAction(false);
    }
  };

  // Community or Admin approval of pending collection/solution evidence
  const handleApprovePendingCollection = async (report: MapReport) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!selectedAgg) return;
    if (!isAdmin && selectedAgg.userConfirmedResolved) {
      showToast("Ya confirmaste esta recolección.");
      return;
    }

    setBusyAction(true);
    try {
      if (!selectedAgg.userConfirmedResolved) {
        const { error: voteErr } = await supabase
          .from("map_report_votes")
          .insert({
            report_id: report.id,
            user_id: user.id,
            vote_type: "confirm_resolved",
          });
        if (voteErr && voteErr.code !== "23505") {
          showToast(`No se pudo registrar tu aprobación: ${voteErr.message}`);
          return;
        }
      }

      const nextConfirmations = selectedAgg.userConfirmedResolved
        ? selectedAgg.confirmResolved
        : selectedAgg.confirmResolved + 1;
      const shouldResolveNow =
        isAdmin || nextConfirmations >= CONFIRMATIONS_TO_RESOLVE;
      const isWasteReport = report.report_type !== "light_outage";

      const { error: updateErr, collectionPointsAwardedByTrigger } =
        await updateMapReportCollection({
          reportId: report.id,
          resolvedConfirmationsCount: nextConfirmations,
          ...(isWasteReport
            ? {
                collectionStatus: shouldResolveNow
                  ? "approved"
                  : "pending_approval",
              }
            : {}),
          markResolved: shouldResolveNow,
        });

      if (updateErr) {
        showToast(`Error al aprobar recolección: ${updateErr.message}`);
        return;
      }

      let pointsCredited = false;
      if (isWasteReport && shouldResolveNow) {
        pointsCredited = await awardCollectionPointsIfNeeded({
          reportId: report.id,
          collectedByType: report.collected_by_type,
          collectorUserId: report.collected_by_user_id,
          alreadyAwardedByTrigger: collectionPointsAwardedByTrigger,
        });
        const isSelfCollection = report.collected_by_type === "self";
        const recipientUserId = report.collected_by_user_id ?? report.author_id;
        await sendApprovalInboxMessage({
          userId: recipientUserId,
          itemType: "collection_evidence",
          itemId: report.id,
          itemTitle: report.title,
          itemCategory: "Recolección aprobada",
          message: isSelfCollection
            ? `¡Gracias por cuidar Villa Carolina! Tu recolección ("La recogí yo") fue aprobada y el punto pasó a estado Resuelto (+${COLLECTION_REWARD_POINTS} pts).`
            : 'Tu evidencia de recolección ("La recogió alguien más") fue aprobada y el punto pasó a estado Resuelto (sin puntos adicionales de recolección).',
          pointsAwarded: isSelfCollection ? COLLECTION_REWARD_POINTS : 0,
        });
        if (pointsCredited) {
          void refreshProfile();
        }
      }

      if (shouldResolveNow) {
        showToast(
          pointsCredited
            ? `¡Recolección aprobada! El reporte pasó a Resuelto (+${COLLECTION_REWARD_POINTS} pts al vecino).`
            : "¡Recolección aprobada! El reporte pasó a estado Resuelto."
        );
      } else {
        showToast(
          `Aprobación registrada (${nextConfirmations}/${CONFIRMATIONS_TO_RESOLVE}). Falta 1 vecino más o un Admin.`
        );
      }
      triggerReload();
    } finally {
      setBusyAction(false);
    }
  };

  // Admin reject pending collection evidence (keeps point active, awards 0 points)
  const handleRejectPendingCollection = async (
    report: MapReport,
    rejectionReason?: string
  ) => {
    if (!isAdmin) return;
    setBusyAction(true);
    try {
      const oldEvidencePath = extractStoragePathFromUrl(
        report.resolved_image_url
      );

      const { error: updateErr } = await updateMapReportCollection({
        reportId: report.id,
        resolvedImageUrl: null,
        resolvedConfirmationsCount: 0,
        collectedByType: null,
        collectedByUserId: null,
        collectionStatus: "rejected",
        markResolved: false,
      });

      if (updateErr) {
        showToast(`No se pudo rechazar la evidencia: ${updateErr.message}`);
        return;
      }

      await supabase
        .from("map_report_votes")
        .delete()
        .eq("report_id", report.id)
        .eq("vote_type", "confirm_resolved");

      if (oldEvidencePath) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove([oldEvidencePath])
          .catch(() => undefined);
      }

      if (rejectionReason) {
        await sendRejectionInboxMessage({
          userId: report.collected_by_user_id ?? report.author_id,
          itemType: "collection_evidence",
          itemId: report.id,
          itemTitle: report.title,
          itemCategory: "Evidencia de recolección",
          reason: rejectionReason,
          rejectedBy: user?.id ?? null,
        });
      }

      showToast(
        "Evidencia de recolección rechazada y motivo enviado al buzón del vecino."
      );
      triggerReload();
    } finally {
      setBusyAction(false);
    }
  };

  // Admin delete map point permanently (+ cleanup Storage photos if present)
  const handleDeleteReport = async (report: MapReport) => {
    if (!isAdmin || !report.id) return;
    setDeletingReportId(report.id);
    setBusyAction(true);

    try {
      const { error: deleteErr } = await supabase
        .from("map_reports")
        .delete()
        .eq("id", report.id);

      if (deleteErr) {
        showToast(`No se pudo eliminar el punto: ${deleteErr.message}`);
        return;
      }

      const pathsToRemove = [
        extractStoragePathFromUrl(report.image_url),
        extractStoragePathFromUrl(report.resolved_image_url),
      ].filter((p): p is string => Boolean(p));

      if (pathsToRemove.length > 0) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove(pathsToRemove)
          .catch(() => undefined);
      }

      setReports((prev) => prev.filter((r) => r.id !== report.id));
      setVotes((prev) => prev.filter((v) => v.report_id !== report.id));
      setSelectedReportId((prev) => (prev === report.id ? null : prev));
      setConfirmDeleteReport(null);
      showToast("Punto eliminado");
      triggerReload();
    } finally {
      setDeletingReportId(null);
      setBusyAction(false);
    }
  };

  // "A mí también me afecta" support action
  const handleSupportAffect = async (report: MapReport) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!selectedAgg) return;
    if (selectedAgg.userAffected) {
      showToast("Ya sumaste tu apoyo a este reporte.");
      return;
    }

    setBusyAction(true);
    try {
      const { error: voteErr } = await supabase.from("map_report_votes").insert({
        report_id: report.id,
        user_id: user.id,
        vote_type: "affect",
      });

      if (voteErr) {
        showToast(`No se pudo registrar tu apoyo: ${voteErr.message}`);
        return;
      }

      const nextCount = selectedAgg.affects + 1;
      const { error: updateErr } = await supabase
        .from("map_reports")
        .update({
          affects_count: nextCount,
          support_count: nextCount,
        })
        .eq("id", report.id);

      if (updateErr) {
        showToast(`Error al actualizar apoyos: ${updateErr.message}`);
        return;
      }

      showToast("¡Apoyo registrado! Ahora tiene más fuerza para la solicitud.");
      triggerReload();
    } finally {
      setBusyAction(false);
    }
  };

  const pickingBannerText =
    pickingTarget === "report"
      ? "Toca el mapa para fijar la ubicación del reporte"
      : pickingTarget === "route_origin"
        ? "Toca el mapa para fijar el Origen (A)"
        : pickingTarget === "route_destination"
          ? "Toca el mapa para fijar el Destino (B)"
          : null;

  return (
    <section className="space-y-3 pb-4">
      {/* Feedback toast */}
      {toast && (
        <div
          role="status"
          className="rounded-2xl bg-[#0B1C38] text-white px-4 py-2.5 text-xs font-semibold shadow-md"
        >
          ✓ {toast}
        </div>
      )}

      {/* 2-map segmented selector */}
      <div
        role="tablist"
        aria-label="Selector de mapas de MapasConecta"
        className={`grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/80 border transition ${
          microTourStep === "1a"
            ? "border-[#18A878] ring-4 ring-[#18A878]/50 shadow-[0_0_20px_rgba(24,168,120,0.35)]"
            : "border-slate-200"
        }`}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mapMode === "alumbrado"}
          onClick={() => handleSwitchMode("alumbrado")}
          className={`rounded-xl py-2.5 px-2 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
            mapMode === "alumbrado"
              ? "bg-[#0B1C38] text-white shadow-sm"
              : "text-slate-600 hover:text-[#0B1C38]"
          }`}
        >
          <StreetLampIcon className="w-4 h-4 shrink-0" />
          <span className="truncate">Alumbrado y Ruta</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mapMode === "residuos"}
          onClick={() => handleSwitchMode("residuos")}
          className={`rounded-xl py-2.5 px-2 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
            mapMode === "residuos"
              ? "bg-[#18A878] text-white shadow-sm"
              : "text-slate-600 hover:text-[#0B1C38]"
          }`}
        >
          <RecycleTriangleIcon className="w-4 h-4 shrink-0" />
          <span className="truncate">Canecas y Basuras</span>
        </button>
      </div>

      {/* Status filter pills */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: "activos", label: "Activos" },
              { id: "revision", label: "En revisión" },
              { id: "resueltos", label: "Resueltos" },
            ] as { id: StatusFilter; label: string }[]
          ).map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold border transition cursor-pointer ${
                  active
                    ? "bg-[#0B1C38] text-white border-[#0B1C38]"
                    : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-semibold text-slate-500 shrink-0">
          {visibleReports.length} pin{visibleReports.length === 1 ? "" : "es"}
          {mapMode === "residuos" && visibleOsmTrashCans.length > 0
            ? ` · ${visibleOsmTrashCans.length} OSM`
            : ""}
        </span>
      </div>

      {/* Adaptive wrapped waste-type filter chips (only in "Canecas y Basuras") */}
      {mapMode === "residuos" && (
        <div
          role="group"
          aria-label="Filtrar pines de Canecas y Basuras por tipo"
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
        >
          {(
            [
              { id: "todos", label: "Todos" },
              { id: "escombros", label: "Solo Escombros" },
              { id: "reciclable", label: "Reciclaje / Aprovechable" },
              { id: "organico", label: "Orgánico / Desechos" },
              { id: "ordinario_mixto", label: "Mixto / Ordinario" },
              ...(hasSpecialBins
                ? [{ id: "especiales" as const, label: "Especiales" }]
                : []),
            ] as { id: WasteTypeFilter; label: string }[]
          ).map((chip) => {
            const active = wasteTypeFilter === chip.id;
            const activeStyles =
              chip.id === "escombros"
                ? "bg-[#EA580C] text-white border-[#EA580C]"
                : chip.id === "reciclable"
                  ? "bg-[#0284C7] text-white border-[#0284C7]"
                  : chip.id === "organico"
                    ? "bg-[#16A34A] text-white border-[#16A34A]"
                    : chip.id === "ordinario_mixto"
                      ? "bg-[#1E293B] text-white border-[#1E293B]"
                      : chip.id === "especiales"
                        ? "bg-[#D97706] text-white border-[#D97706]"
                        : "bg-[#18A878] text-white border-[#18A878]";

            const inactiveIconTint =
              chip.id === "escombros"
                ? "text-[#EA580C]"
                : chip.id === "reciclable"
                  ? "text-[#0284C7]"
                  : chip.id === "organico"
                    ? "text-[#16A34A]"
                    : chip.id === "ordinario_mixto"
                      ? "text-[#1E293B]"
                      : chip.id === "especiales"
                        ? "text-[#D97706]"
                        : "text-[#12855F]";

            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setWasteTypeFilter(chip.id)}
                className={`rounded-full px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold border whitespace-nowrap inline-flex items-center gap-1.5 transition cursor-pointer ${
                  active
                    ? `${activeStyles} shadow-xs`
                    : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                }`}
              >
                {chip.id === "todos" ? (
                  <MapPinSvgIcon
                    className={`w-3 h-3 shrink-0 ${active ? "text-white" : inactiveIconTint}`}
                  />
                ) : chip.id === "escombros" ? (
                  <DebrisBricksIcon
                    className={`w-3 h-3 shrink-0 ${active ? "text-white" : inactiveIconTint}`}
                  />
                ) : chip.id === "reciclable" ? (
                  <TrashBinRecycleIcon
                    className={`w-3.5 h-3.5 shrink-0 ${active ? "text-white" : inactiveIconTint}`}
                  />
                ) : (
                  <TrashBinLidIcon
                    className={`w-3 h-3 shrink-0 ${active ? "text-white" : inactiveIconTint}`}
                  />
                )}
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Real Interactive Leaflet Map Container (always mounted & visible even with 0 reports or DB error) */}
      <div className="relative z-0 isolate h-[370px] sm:h-[400px] w-full rounded-3xl overflow-hidden border border-slate-200 shadow-sm bg-[#eaf2f5]">
        <LeafletMap
          mode={mapMode}
          reports={visibleReports}
          osmTrashCans={visibleOsmTrashCans}
          selectedReportId={selectedReport?.id ?? null}
          selectedOsmBinId={selectedOsmBin?.id ?? null}
          onSelectReport={(id) => {
            if (!pickingTarget) {
              setSelectedOsmBinId(null);
              setSelectedReportId(id);
            }
          }}
          onSelectOsmBin={(id) => {
            if (!pickingTarget) {
              setSelectedReportId(null);
              setSelectedOsmBinId(id);
            }
          }}
          userLocation={userLocation}
          recenterNonce={recenterNonce}
          centerNeighborhoodNonce={centerNeighborhoodNonce}
          focusPoint={focusPoint}
          focusPointNonce={focusPointNonce}
          pickingLabel={pickingBannerText}
          pickedPoint={pickingTarget === "report" ? pickedReportCoords : null}
          onMapClick={pickingTarget ? handleMapClick : undefined}
          routeOrigin={routeOrigin}
          routeDestination={routeDestination}
          activeRoute={activeRoute}
        />

        {/* Top-left floating report buttons per SPEC.md */}
        <div className="absolute top-3 left-3 z-20 flex flex-col items-start gap-1.5">
          {mapMode === "alumbrado" ? (
            <button
              type="button"
              onClick={() => handleOpenCreateReport("light_outage")}
              className={`inline-flex items-center gap-1.5 rounded-full bg-[#0B1C38] hover:bg-[#142e59] active:scale-95 text-white px-3.5 py-2 text-xs font-bold shadow-md transition cursor-pointer ${
                microTourStep === "1b"
                  ? "ring-4 ring-[#18A878]/80 shadow-[0_0_22px_rgba(24,168,120,0.6)] animate-pulse"
                  : ""
              }`}
            >
              <StreetLampIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Reportar falta de luz</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleOpenCreateReport("trash_can")}
                className={`inline-flex items-center gap-1.5 rounded-full bg-[#18A878] hover:bg-[#12855F] active:scale-95 text-white px-3 py-1.5 text-xs font-bold shadow-md transition cursor-pointer ${
                  microTourStep === "1b"
                    ? "ring-4 ring-white/90 shadow-[0_0_22px_rgba(24,168,120,0.75)] animate-pulse"
                    : ""
                }`}
              >
                <TrashBinLidIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Registrar nuevo bote</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenCreateReport("debris_trash")}
                className={`inline-flex items-center gap-1.5 rounded-full bg-[#0B1C38] hover:bg-[#142e59] active:scale-95 text-white px-3 py-1.5 text-xs font-bold shadow-md transition cursor-pointer ${
                  microTourStep === "1b"
                    ? "ring-4 ring-[#18A878]/80 shadow-[0_0_22px_rgba(24,168,120,0.6)] animate-pulse"
                    : ""
                }`}
              >
                <DebrisBricksIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Registrar escombros o basura</span>
              </button>
            </>
          )}
        </div>

        {/* Top-right floating GPS, Route & Refresh controls */}
        <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleLocateMe}
              disabled={locatingGps}
              title="Centrar en mi ubicación GPS"
              aria-label="Centrar en mi ubicación GPS"
              className="w-9 h-9 rounded-full bg-white hover:bg-slate-50 border border-slate-200 shadow-md flex items-center justify-center text-[#0B1C38] cursor-pointer disabled:opacity-50"
            >
              {locatingGps ? (
                <span className="w-3.5 h-3.5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
              ) : (
                <CrosshairGpsIcon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={triggerReload}
              disabled={loading}
              title="Actualizar reportes del mapa"
              aria-label="Actualizar reportes"
              className="w-9 h-9 rounded-full bg-white hover:bg-slate-50 border border-slate-200 shadow-md flex items-center justify-center text-sm font-bold text-[#0B1C38] cursor-pointer disabled:opacity-50"
            >
              ↻
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (mapMode === "residuos") {
                void handleRouteToNearestBin();
              } else {
                setRoutePanelOpen((prev) => !prev);
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold shadow-md border transition cursor-pointer ${
              mapMode === "residuos" || routePanelOpen || activeRoute
                ? "bg-[#18A878] hover:bg-[#12855F] text-white border-[#12855F]"
                : "bg-white text-[#0B1C38] border-slate-200 hover:bg-slate-50"
            }`}
          >
            <CompassDirectionIcon className="w-3.5 h-3.5 shrink-0" />
            <span>
              {mapMode === "alumbrado" ? "Ruta Segura" : "Ruta Rápida"}
            </span>
          </button>
        </div>

        {/* Bottom-left quick recenter button for Villa Carolina */}
        <div className="absolute bottom-3 left-3 z-20">
          <button
            type="button"
            onClick={() => setCenterNeighborhoodNonce((n) => n + 1)}
            title="Volver al encuadre principal de Villa Carolina"
            className="inline-flex items-center gap-1.5 rounded-full bg-white/95 hover:bg-white active:scale-95 text-[#0B1C38] border border-emerald-300 px-3 py-1.5 text-[11px] font-extrabold shadow-md transition cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-[#10b981]" />
            <span>Centrar en Villa Carolina</span>
          </button>
        </div>

        {/* Cancel map picking pill */}
        {pickingTarget && (
          <button
            type="button"
            onClick={() => {
              const wasReport = pickingTarget === "report";
              setPickingTarget(null);
              if (wasReport) setCreateModalOpen(true);
            }}
            className="absolute bottom-12 left-1/2 -translate-x-1/2 z-20 rounded-full bg-red-600 text-white px-3 py-1 text-[11px] font-bold shadow-md cursor-pointer"
          >
            Cancelar selección
          </button>
        )}
      </div>

      {/* Supabase permission/fetch warning if present */}
      {!loading && fetchError && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 space-y-1.5">
          <div className="font-bold">
            No se pudieron leer reportes desde Supabase (`public.map_reports`).
          </div>
          <p className="text-[11px] font-mono text-amber-900/80 break-words">
            {fetchError}
          </p>
          {!user && (
            <button
              type="button"
              onClick={openAuthModal}
              className="rounded-xl bg-[#0B1C38] text-white px-3 py-1.5 text-[11px] font-bold cursor-pointer"
            >
              Iniciar sesión
            </button>
          )}
        </div>
      )}

      {/* COMPACT NEAREST-BIN ROUTE CARD (Canecas y Basuras — 1-tap from current GPS) */}
      {routePanelOpen && mapMode === "residuos" && (
        <div className="rounded-3xl bg-white border border-emerald-200 shadow-xs p-4 space-y-3">
          {computingRoute ? (
            <div className="flex items-center gap-3 py-2 text-xs text-slate-600 font-semibold">
              <span className="w-5 h-5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin shrink-0" />
              <span>
                Ubicando tu GPS y trazando la ruta más corta a la caneca más
                cercana...
              </span>
            </div>
          ) : quickBinError ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-950 font-semibold leading-relaxed flex-1">
                  ⚠️ {quickBinError}
                </div>
                <button
                  type="button"
                  onClick={handleClearQuickBinRoute}
                  aria-label="Cerrar aviso"
                  className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center justify-center shrink-0 cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleRouteToNearestBin({ forceFreshGps: true })
                  }
                  className="flex-1 rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                >
                  ↻ Recalcular desde mi GPS
                </button>
                <button
                  type="button"
                  onClick={handleClearQuickBinRoute}
                  className="rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2.5 text-xs font-bold cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          ) : activeRoute && quickBinMeta ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                        quickBinMeta.source === "escombros"
                          ? "bg-orange-100 text-orange-900"
                          : "bg-[#18A878]/15 text-[#12855F]"
                      }`}
                    >
                      {quickBinMeta.source === "escombros" ? (
                        <DebrisBricksIcon className="w-3 h-3 shrink-0" />
                      ) : (
                        <RecycleTriangleIcon className="w-3 h-3 shrink-0" />
                      )}
                      <span>
                        {quickBinMeta.badgeLabel ??
                          "Caneca más cercana encontrada"}
                      </span>
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                        quickBinMeta.source === "osm"
                          ? "bg-amber-50 text-amber-900 border-amber-200"
                          : quickBinMeta.source === "escombros"
                            ? "bg-orange-50 text-orange-900 border-orange-200"
                            : "bg-emerald-50 text-emerald-900 border-emerald-200"
                      }`}
                    >
                      {quickBinMeta.source === "osm"
                        ? "Sistema OSM"
                        : quickBinMeta.source === "escombros"
                          ? "Escombros / Basura"
                          : "Caneca comunitaria"}
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-[#0B1C38]">
                    {quickBinMeta.title}
                  </h3>
                  {quickBinMeta.wasteType && (
                    <p className="text-[11px] text-slate-500 font-medium">
                      Residuo:{" "}
                      <strong>
                        {formatWasteTypeLabel(quickBinMeta.wasteType)}
                      </strong>
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleClearQuickBinRoute}
                  aria-label="Cerrar ruta rápida"
                  className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center justify-center shrink-0 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between text-xs text-emerald-950 font-extrabold">
                <span className="inline-flex items-center gap-1.5">
                  <WalkSvgIcon className="w-3.5 h-3.5 shrink-0 text-[#12855F]" />
                  <span>
                    ~{activeRoute.distanceMeters} m · ~
                    {activeRoute.durationMinutes} min caminando
                  </span>
                </span>
                <span className="text-[10px] uppercase text-[#12855F]">
                  {activeRoute.source === "osrm" ? "Calles OSM" : "Directa"}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleRouteToNearestBin({ forceFreshGps: true })
                  }
                  className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
                >
                  ↻ Recalcular desde mi GPS
                </button>
                <button
                  type="button"
                  onClick={handleClearQuickBinRoute}
                  className="rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2.5 text-xs font-bold cursor-pointer"
                >
                  Cerrar / Limpiar ruta
                </button>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* FULL SAFE ROUTE PLANNER CARD (exclusively for Alumbrado y Ruta Segura) */}
      {routePanelOpen && mapMode === "alumbrado" && (
        <div className="rounded-3xl bg-white border border-slate-200 shadow-xs p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1C38] inline-flex items-center gap-1.5">
                <CompassDirectionIcon className="w-4 h-4 shrink-0 text-[#12855F]" />
                <span>Calculador de Ruta Segura</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Evita puntos con reportes activos de falta de luz.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRoutePanelOpen(false)}
              aria-label="Cerrar panel de ruta"
              className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center justify-center cursor-pointer"
            >
              ✕
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Origin (A) */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="route-origin-search"
                  className="text-[10px] font-extrabold text-[#0B1C38] uppercase"
                >
                  Origen (A)
                </label>
                <span className="text-[10px] font-mono text-slate-500 truncate">
                  {routeOrigin
                    ? `${routeOrigin.lat.toFixed(4)}, ${routeOrigin.lng.toFixed(4)}`
                    : userLocation
                      ? "Tu GPS actual"
                      : "Villa Carolina"}
                </span>
              </div>

              <AddressSearchInput
                id="route-origin-search"
                placeholder="Ej. Calle 91 # 75b-27 o Cra. 72..."
                value={originQuery}
                onChangeValue={setOriginQuery}
                onSelectPlace={handleSelectOriginPlace}
              />

              {originOutsideWarning && (
                <p className="text-[10px] font-bold text-amber-800 leading-snug">
                  ⚠️ Este punto de origen está fuera del perímetro de Villa
                  Carolina.
                </p>
              )}

              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (userLocation) {
                      setRouteOrigin(userLocation);
                      setOriginQuery("Mi ubicación GPS");
                      setOriginOutsideWarning(
                        !isPointInsideVillaCarolina(
                          userLocation.lat,
                          userLocation.lng
                        )
                      );
                      setActiveRoute(null);
                      setFocusPoint(userLocation);
                      setFocusPointNonce((n) => n + 1);
                    } else {
                      handleLocateMe();
                    }
                  }}
                  className="flex-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 py-1.5 text-[10px] font-bold text-[#0B1C38] cursor-pointer inline-flex items-center justify-center gap-1"
                >
                  <CrosshairGpsIcon className="w-3 h-3 shrink-0" />
                  <span>Mi GPS</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPickingTarget("route_origin")}
                  className="flex-1 rounded-lg bg-[#0B1C38] hover:bg-[#142e59] text-white py-1.5 text-[10px] font-bold cursor-pointer inline-flex items-center justify-center gap-1"
                >
                  <MapPinSvgIcon className="w-3 h-3 shrink-0" />
                  <span>Mapa</span>
                </button>
              </div>
            </div>

            {/* Destination (B) */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="route-dest-search"
                  className="text-[10px] font-extrabold text-[#12855F] uppercase"
                >
                  Destino (B)
                </label>
                <span className="text-[10px] font-mono text-slate-500 truncate">
                  {routeDestination
                    ? `${routeDestination.lat.toFixed(4)}, ${routeDestination.lng.toFixed(4)}`
                    : "Sin seleccionar"}
                </span>
              </div>

              <AddressSearchInput
                id="route-dest-search"
                placeholder="Ej. C.C. Villa Carolina o Cl. 92..."
                value={destinationQuery}
                onChangeValue={setDestinationQuery}
                onSelectPlace={handleSelectDestinationPlace}
              />

              {destinationOutsideWarning && (
                <p className="text-[10px] font-bold text-amber-800 leading-snug">
                  ⚠️ Este destino está fuera del perímetro de Villa Carolina.
                </p>
              )}

              <button
                type="button"
                onClick={() => setPickingTarget("route_destination")}
                className="w-full rounded-lg bg-[#18A878] hover:bg-[#12855F] text-white py-1.5 text-[10px] font-bold cursor-pointer inline-flex items-center justify-center gap-1"
              >
                <MapPinSvgIcon className="w-3 h-3 shrink-0" />
                <span>Elegir en mapa</span>
              </button>
            </div>
          </div>

          {/* Quick destination presets */}
          <div className="flex flex-wrap gap-1.5">
            {LANDMARKS.map((lm) => (
              <button
                key={lm.label}
                type="button"
                onClick={() => {
                  setRouteDestination(lm.point);
                  setDestinationQuery(lm.label);
                  setDestinationOutsideWarning(false);
                  void handleCalculateRoute(undefined, lm.point);
                }}
                className="rounded-full bg-slate-100 hover:bg-slate-200 text-[#0B1C38] px-2.5 py-1 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1"
              >
                <MapPinSvgIcon className="w-3 h-3 shrink-0 text-[#12855F]" />
                <span>{lm.label}</span>
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleCalculateRoute()}
              disabled={computingRoute || !routeDestination}
              className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-50 text-white py-2.5 text-xs font-extrabold cursor-pointer"
            >
              {computingRoute ? "Calculando ruta..." : "Trazar Ruta Segura"}
            </button>
            {(activeRoute || routeOrigin || routeDestination) && (
              <button
                type="button"
                onClick={() => {
                  setActiveRoute(null);
                  setRouteOrigin(null);
                  setRouteDestination(null);
                  setOriginQuery("");
                  setDestinationQuery("");
                  setOriginOutsideWarning(false);
                  setDestinationOutsideWarning(false);
                }}
                className="rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-2.5 text-xs font-bold cursor-pointer"
              >
                Limpiar
              </button>
            )}
          </div>

          {activeRoute && (
            <div
              className={`rounded-2xl border p-3 text-xs space-y-1.5 ${
                activeRoute.endpointInsideDarkZone ||
                activeRoute.darkSpotsNearRoute > 0
                  ? "bg-amber-50 border-amber-200 text-amber-950"
                  : "bg-emerald-50 border-emerald-200 text-emerald-950"
              }`}
            >
              <div className="flex items-center justify-between font-extrabold">
                <span className="inline-flex items-center gap-1.5">
                  <WalkSvgIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {activeRoute.distanceMeters} m · ~
                    {activeRoute.durationMinutes} min caminando
                  </span>
                </span>
                <span className="text-[10px] uppercase text-[#12855F]">
                  {activeRoute.source === "osrm" ? "Calles OSM" : "Directa"}
                </span>
              </div>

              <div className="space-y-1 text-[11px] leading-snug">
                {activeRoute.endpointInsideDarkZone && (
                  <p className="font-semibold text-amber-900">
                    ⚠️ El origen o destino está dentro de un sector con reporte
                    de falta de luz; se priorizó el tramo más corto hacia vías
                    iluminadas.
                  </p>
                )}

                {activeRoute.darkSpotsNearRoute === 0 ? (
                  <p className="text-emerald-900">
                    ✓ Ruta libre de zonas rojas reportadas
                    {activeRoute.avoidedDarkSpots > 0
                      ? ` (se evitaron ${activeRoute.avoidedDarkSpots} zona(s) oscura(s))`
                      : ""}
                    .
                  </p>
                ) : !activeRoute.endpointInsideDarkZone ? (
                  <p className="text-amber-900">
                    ⚠️ No fue posible evitar el 100% de las zonas oscuras; se
                    eligió la ruta con menor exposición (~
                    {activeRoute.darkExposureMeters} m en{" "}
                    {activeRoute.darkSpotsNearRoute} punto(s) con precaución).
                  </p>
                ) : (
                  <p className="text-amber-900">
                    Tramo estimado dentro de zona reportada: ~
                    {activeRoute.darkExposureMeters} m
                    {activeRoute.avoidedDarkSpots > 0
                      ? ` · Se evitaron ${activeRoute.avoidedDarkSpots} zona(s) adicional(es) en el recorrido.`
                      : "."}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Selected Pin Detail Card (Supabase Report OR OSM Base Cartography Trash Can) */}
      {selectedOsmBin ? (
        <div className="rounded-3xl bg-white border border-amber-200 shadow-xs p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-950 border border-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold">
                  <TrashBinLidIcon className="w-3 h-3 shrink-0" />
                  <span>Bote de basura — Red cartográfica OSM</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                  <RecycleTriangleIcon className="w-3 h-3 shrink-0" />
                  <span>{selectedOsmBin.wasteType}</span>
                </span>
              </div>

              <h3 className="text-sm font-extrabold text-[#0B1C38] mt-1.5">
                {selectedOsmBin.title}
              </h3>
              <p className="text-[11px] font-mono text-slate-500 inline-flex items-center gap-1">
                <MapPinSvgIcon className="w-3 h-3 shrink-0 text-[#12855F]" />
                <span>
                  {selectedOsmBin.lat.toFixed(5)},{" "}
                  {selectedOsmBin.lng.toFixed(5)}
                </span>
              </p>
              {selectedOsmBin.operator && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Operador: <strong>{selectedOsmBin.operator}</strong>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedOsmBinId(null)}
              aria-label="Cerrar detalle"
              className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center justify-center shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>

          {/* Required no-photo notice for OSM base cartography bins */}
          <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-300 p-3.5 flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0">
              <MapPinSvgIcon className="w-5 h-5" />
            </div>
            <p className="text-xs text-slate-700 leading-relaxed font-medium">
              Sin fotografía disponible: este bote ya se encuentra registrado en
              el sistema cartográfico base.
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              void handleRouteToNearestBin({
                specificBin: {
                  kind: "osm",
                  id: selectedOsmBin.id,
                  title: selectedOsmBin.title,
                  wasteType: selectedOsmBin.wasteType,
                  lat: selectedOsmBin.lat,
                  lng: selectedOsmBin.lng,
                },
              })
            }
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
          >
            <CompassDirectionIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Ruta más rápida a este bote</span>
          </button>
        </div>
      ) : selectedReport && selectedAgg ? (
        (() => {
          const selectedVisual = resolveReportPinVisual(selectedReport);
          return (
        <div className="rounded-3xl bg-white border border-slate-200/90 shadow-xs p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${selectedVisual.chipBgClass} ${selectedVisual.chipBorderClass} ${selectedVisual.chipTextClass}`}
              >
                {selectedVisual.variant === "light_outage" ? (
                  <StreetLampIcon className="w-4 h-4" />
                ) : selectedVisual.variant === "debris_alert" ? (
                  <DebrisBricksIcon className="w-4 h-4" />
                ) : selectedVisual.variant === "bin_recyclable" ? (
                  <TrashBinRecycleIcon className="w-4 h-4" />
                ) : (
                  <TrashBinLidIcon className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedReport.status === "approved" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878]/15 text-[#12855F] px-2.5 py-0.5 text-[10px] font-extrabold">
                    ✓ Aprobado
                  </span>
                )}
                {selectedReport.status === "pending_review" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 text-[10px] font-extrabold">
                    ⏳ En revisión ({selectedAgg.likes}/{LIKES_TO_APPROVE} likes)
                  </span>
                )}
                {selectedReport.status === "resolved" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 text-slate-700 px-2.5 py-0.5 text-[10px] font-extrabold">
                    ✔ Resuelto
                  </span>
                )}
                {selectedReport.report_type !== "light_outage" && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${selectedVisual.badgeClass}`}
                  >
                    {selectedVisual.variant === "debris_alert" ? (
                      <DebrisBricksIcon className="w-3 h-3 shrink-0" />
                    ) : selectedVisual.variant === "bin_recyclable" ? (
                      <RecycleTriangleIcon className="w-3 h-3 shrink-0" />
                    ) : (
                      <TrashBinLidIcon className="w-3 h-3 shrink-0" />
                    )}
                    <span>{selectedVisual.label}</span>
                  </span>
                )}
              </div>

              {selectedReport.status === "pending_review" && (
                <p className="mt-1.5 rounded-xl bg-amber-50/90 border border-amber-200/80 px-2.5 py-1.5 text-[11px] leading-snug text-amber-950">
                  {selectedReport.report_type === "light_outage"
                    ? "Dale 👍 si confirmas que este lugar no tiene alumbrado, o 👎 si no es necesario o no debería estar en el mapa."
                    : "Dale 👍 si confirmas que este reporte aplica en este punto, o 👎 si no es necesario o no debería estar en el mapa."}
                </p>
              )}

              <h3 className="text-sm font-extrabold text-[#0B1C38] mt-1">
                {selectedReport.title}
              </h3>
              <p className="text-[11px] font-mono text-slate-500 inline-flex items-center gap-1">
                <MapPinSvgIcon className="w-3 h-3 shrink-0 text-[#12855F]" />
                <span>
                  {selectedReport.lat.toFixed(5)},{" "}
                  {selectedReport.lng.toFixed(5)}
                </span>
              </p>
              {selectedReport.author_id && (
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                  <UserAvatar
                    avatarUrl={
                      selectedReport.author_id === user?.id
                        ? resolveUserAvatarUrl(
                            profile,
                            user?.user_metadata as
                              | Record<string, unknown>
                              | undefined
                          ) ?? reportAuthors[selectedReport.author_id]?.avatar_url
                        : reportAuthors[selectedReport.author_id]?.avatar_url
                    }
                    name={
                      reportAuthors[selectedReport.author_id]?.full_name ??
                      "Vecino"
                    }
                    size="xs"
                    isAdmin={
                      reportAuthors[selectedReport.author_id]?.role === "admin"
                    }
                  />
                  <span>
                    Por{" "}
                    <strong className="text-[#0B1C38]">
                      {reportAuthors[selectedReport.author_id]?.full_name ||
                        "Vecino"}
                    </strong>
                  </span>
                </div>
              )}
              </div>
            </div>

            {selectedReport.report_type !== "trash_can" && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-center shrink-0">
                <div className="text-sm font-extrabold text-[#0B1C38] leading-none">
                  {selectedAgg.affects}
                </div>
                <div className="text-[9px] font-semibold text-slate-500 mt-0.5">
                  apoyos
                </div>
              </div>
            )}
          </div>

          {selectedReport.description && (
            <p className="text-xs text-slate-600 leading-relaxed">
              {selectedReport.description}
            </p>
          )}

          {/* Original photo */}
          {selectedReport.image_url && (
            <div className="space-y-1">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                Foto original del reporte
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selectedReport.image_url}
                alt={`Foto original de ${selectedReport.title}`}
                className="w-full max-h-52 object-cover rounded-2xl border border-slate-200 bg-slate-50"
              />
            </div>
          )}

          {/* Resolution evidence media (video or photo) if uploaded */}
          {selectedReport.resolved_image_url && (() => {
            const isVideo = isVideoEvidenceUrl(
              selectedReport.resolved_image_url
            );
            return (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[10px] font-bold text-[#12855F] uppercase">
                  {selectedReport.report_type === "light_outage"
                    ? "Foto de evidencia de solución"
                    : isVideo
                      ? "Video de evidencia de recolección"
                      : "Foto de evidencia de recolección"}{" "}
                  ({selectedAgg.confirmResolved}/{CONFIRMATIONS_TO_RESOLVE}{" "}
                  confirmaciones)
                </div>

                {selectedReport.report_type !== "light_outage" &&
                  selectedReport.collected_by_type === "self" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878]/15 border border-[#18A878]/30 text-[#12855F] px-2 py-0.5 text-[10px] font-extrabold">
                      <StarSvgIcon className="w-3 h-3 shrink-0" />
                      <span>
                        {selectedReport.status === "resolved"
                          ? `Recogida por vecino (+${COLLECTION_REWARD_POINTS} pts)`
                          : `La recogí yo (+${COLLECTION_REWARD_POINTS} pts al aprobar)`}
                      </span>
                    </span>
                  )}

                {selectedReport.report_type !== "light_outage" &&
                  selectedReport.collected_by_type === "other" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 px-2 py-0.5 text-[10px] font-bold">
                      La recogió alguien más
                    </span>
                  )}
              </div>

              {isVideo ? (
                <video
                  src={selectedReport.resolved_image_url}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full max-h-56 object-contain rounded-2xl border border-emerald-200 bg-black"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedReport.resolved_image_url}
                  alt="Evidencia de recolección o solución"
                  className="w-full max-h-44 object-cover rounded-2xl border border-emerald-200 bg-emerald-50/40"
                />
              )}

              {/* Community / Admin approval actions when evidence is awaiting validation */}
              {selectedReport.status === "approved" && (
                <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-3 space-y-2">
                  <p className="text-[11px] font-semibold text-amber-950 leading-snug">
                    {selectedReport.report_type === "light_outage"
                      ? `Evidencia en validación (${selectedAgg.confirmResolved}/${CONFIRMATIONS_TO_RESOLVE}). Confirma si ya quedó solucionado.`
                      : `Recolección en validación (${selectedAgg.confirmResolved}/${CONFIRMATIONS_TO_RESOLVE}). Si ${isVideo ? "el video" : "la foto"} confirma que ya está limpia, apruébala para marcar el punto como Resuelto.`}
                  </p>

                  {isAdmin ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void handleApprovePendingCollection(selectedReport)
                        }
                        className="rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-2 px-2.5 text-[11px] font-extrabold transition cursor-pointer"
                      >
                        ✓ Aprobar y resolver [Admin]
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          setPendingRejectAction({
                            kind: "collection_evidence",
                            report: selectedReport,
                          })
                        }
                        className="rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 py-2 px-2.5 text-[11px] font-extrabold transition cursor-pointer"
                      >
                        ✕ Rechazar evidencia
                      </button>
                    </div>
                  ) : selectedAgg.userConfirmedResolved ? (
                    <p className="text-[11px] font-bold text-[#12855F]">
                      ✓ Ya confirmaste esta evidencia. Esperando aprobación de
                      otro vecino o de un Admin.
                    </p>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        void handleApprovePendingCollection(selectedReport)
                      }
                      className="w-full rounded-xl bg-[#18A878] hover:bg-[#12855F] disabled:opacity-50 text-white py-2 px-3 text-xs font-extrabold transition cursor-pointer"
                    >
                      ✓ Aprobar recolección ({selectedAgg.confirmResolved}/
                      {CONFIRMATIONS_TO_RESOLVE})
                    </button>
                  )}
                </div>
              )}
            </div>
            );
          })()}

          {/* Actions for PENDING_REVIEW */}
          {selectedReport.status === "pending_review" && (
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleReviewVote(selectedReport, "like")}
                  className={`rounded-xl py-2.5 px-3 text-xs font-bold border transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${
                    selectedAgg.userReviewVote === "like"
                      ? "bg-[#18A878] text-white border-[#18A878]"
                      : "bg-slate-50 text-[#0B1C38] border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <ThumbUpSvgIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Like ({selectedAgg.likes})</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    void handleReviewVote(selectedReport, "dislike")
                  }
                  className={`rounded-xl py-2.5 px-3 text-xs font-bold border transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${
                    selectedAgg.userReviewVote === "dislike"
                      ? "bg-red-600 text-white border-red-600"
                      : "bg-slate-50 text-[#0B1C38] border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <ThumbDownSvgIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Dislike ({selectedAgg.dislikes})</span>
                </button>
              </div>

              {isAdmin && (
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void handleAdminStatus(selectedReport, "approved")
                    }
                    className="rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2 text-xs font-extrabold cursor-pointer"
                  >
                    ✓ Aprobar [Admin]
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      setPendingRejectAction({
                        kind: "map_report",
                        report: selectedReport,
                      })
                    }
                    className="rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 py-2 text-xs font-extrabold cursor-pointer"
                  >
                    ✕ Rechazar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Actions for APPROVED */}
          {selectedReport.status === "approved" && (
            <div className="space-y-2 pt-1">
              {selectedReport.report_type === "trash_can" ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleRouteToNearestBin({
                          specificBin: {
                            kind: "supabase",
                            id: selectedReport.id,
                            title: selectedReport.title,
                            wasteType: selectedReport.waste_type,
                            lat: selectedReport.lat,
                            lng: selectedReport.lng,
                          },
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white py-2.5 px-3 text-xs font-extrabold cursor-pointer"
                    >
                      <CompassDirectionIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Ruta más rápida</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setGeminiModalOpen(true)}
                      className="rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 py-2.5 px-3 text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <SparklesSvgIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Solicitud IA</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!user) {
                        openAuthModal();
                        return;
                      }
                      setResolveModalOpen(true);
                    }}
                    className="w-full rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 px-3 text-xs font-bold transition cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <CheckCircleSvgIcon className="w-3.5 h-3.5 shrink-0 text-[#12855F]" />
                    <span>Ya está recogida</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleSupportAffect(selectedReport)}
                      className={`rounded-xl py-2.5 px-3 text-xs font-bold transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${
                        selectedAgg.userAffected
                          ? "bg-[#0B1C38] text-white"
                          : "bg-[#18A878]/15 text-[#12855F] hover:bg-[#18A878]/25"
                      }`}
                    >
                      {selectedAgg.userAffected ? (
                        <span>✓ También me afecta</span>
                      ) : (
                        <>
                          <HandsRankSvgIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>A mí también me afecta</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!user) {
                          openAuthModal();
                          return;
                        }
                        setResolveModalOpen(true);
                      }}
                      className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 px-3 text-xs font-bold transition cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <CheckCircleSvgIcon className="w-3.5 h-3.5 shrink-0 text-[#12855F]" />
                      <span>
                        {selectedReport.report_type === "light_outage"
                          ? "Ya lo arreglaron"
                          : "Ya está recogida"}
                      </span>
                    </button>
                  </div>

                  {selectedAgg.confirmResolved > 0 &&
                    !selectedReport.resolved_image_url && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 font-semibold">
                        ⏳ Confirmaciones de solución:{" "}
                        {selectedAgg.confirmResolved}/{CONFIRMATIONS_TO_RESOLVE}{" "}
                        vecinos (o 1 Admin para cerrar).
                      </div>
                    )}

                  <button
                    type="button"
                    onClick={() => setGeminiModalOpen(true)}
                    className="w-full rounded-xl bg-gradient-to-r from-[#0B1C38] to-[#1a3a6b] hover:opacity-95 text-white py-2.5 px-3.5 text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer"
                  >
                    <SparklesSvgIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Redactar solicitud formal para Alcaldía (Gemini IA)
                    </span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* Admin permanent delete button inside pin detail card */}
          {isAdmin && (
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={busyAction || deletingReportId === selectedReport.id}
                onClick={() => setConfirmDeleteReport(selectedReport)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 py-2.5 px-3 text-xs font-extrabold transition cursor-pointer"
              >
                <TrashBinLidIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Eliminar punto</span>
              </button>
            </div>
          )}
        </div>
          );
        })()
      ) : (
        <div className="rounded-3xl bg-white border border-slate-200/90 p-4 text-center space-y-1">
          <p className="text-xs font-bold text-[#0B1C38]">
            {visibleReports.length > 0
              ? "Toca cualquier pin en el mapa para ver su foto, votar o apoyar."
              : mapMode === "alumbrado"
                ? "Aún no hay reportes en esta vista de Alumbrado."
                : "Aún no hay registros en esta vista de Canecas y Basuras."}
          </p>
          <p className="text-[11px] text-slate-500">
            Los pines aprobados muestran un ícono verde ✓ en su esquina superior
            derecha.
          </p>
        </div>
      )}

      {/* Compact report cards list below the map */}
      {visibleReports.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h4 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
              Puntos en esta vista ({visibleReports.length})
            </h4>
          </div>
          <div className="space-y-2">
            {visibleReports.map((rep) => {
              const isSelected = selectedReport?.id === rep.id;
              const repVisual = resolveReportPinVisual(rep);

              return (
                <div
                  key={rep.id}
                  className={`rounded-2xl bg-white border p-3 shadow-xs transition flex items-center justify-between gap-2.5 ${
                    isSelected
                      ? "border-[#18A878] ring-2 ring-[#18A878]/15"
                      : "border-slate-200/90 hover:border-slate-300"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOsmBinId(null);
                      setSelectedReportId(rep.id);
                      setFocusPoint({ lat: rep.lat, lng: rep.lng });
                      setFocusPointNonce((n) => n + 1);
                    }}
                    className="flex-1 min-w-0 text-left flex items-start gap-2.5 cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${repVisual.chipBgClass} ${repVisual.chipBorderClass} ${repVisual.chipTextClass}`}
                    >
                      {repVisual.variant === "light_outage" ? (
                        <StreetLampIcon className="w-4 h-4" />
                      ) : repVisual.variant === "debris_alert" ? (
                        <DebrisBricksIcon className="w-4 h-4" />
                      ) : repVisual.variant === "bin_recyclable" ? (
                        <TrashBinRecycleIcon className="w-4 h-4" />
                      ) : (
                        <TrashBinLidIcon className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {rep.status === "approved" && (
                          <span className="rounded-full bg-[#18A878]/15 text-[#12855F] px-2 py-0.2 text-[9px] font-extrabold">
                            ✓ Aprobado
                          </span>
                        )}
                        {rep.status === "pending_review" && (
                          <span className="rounded-full bg-amber-100 text-amber-900 px-2 py-0.2 text-[9px] font-extrabold">
                            ⏳ En revisión
                          </span>
                        )}
                        {rep.status === "resolved" && (
                          <span className="rounded-full bg-slate-200 text-slate-700 px-2 py-0.2 text-[9px] font-extrabold">
                            ✔ Resuelto
                          </span>
                        )}
                        {rep.report_type !== "light_outage" && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.2 text-[9px] font-bold ${repVisual.badgeClass}`}
                          >
                            {repVisual.label}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-extrabold text-[#0B1C38] truncate mt-0.5">
                        {rep.title}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400">
                        {rep.lat.toFixed(5)}, {rep.lng.toFixed(5)}
                      </p>
                    </div>
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      disabled={busyAction || deletingReportId === rep.id}
                      onClick={() => setConfirmDeleteReport(rep)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 px-2.5 py-2 text-[11px] font-extrabold transition cursor-pointer"
                    >
                      <TrashBinLidIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Eliminar punto</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Admin Confirm Delete Point Modal */}
      {isAdmin && confirmDeleteReport && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B1C38]/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-report-title"
          onClick={() =>
            deletingReportId !== confirmDeleteReport.id &&
            setConfirmDeleteReport(null)
          }
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white border border-red-200 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 mx-auto flex items-center justify-center text-red-600">
                <TrashBinLidIcon className="w-6 h-6" />
              </div>
              <h3
                id="confirm-delete-report-title"
                className="text-base font-extrabold text-[#0B1C38]"
              >
                ¿Seguro que deseas eliminar este punto del mapa?
              </h3>
              <p className="text-xs font-bold text-red-700 line-clamp-2">
                &ldquo;{confirmDeleteReport.title}&rdquo;
              </p>
              <p className="text-[11px] text-slate-500">
                Se borrará permanentemente del mapa, de la lista y sus fotos
                asociadas.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={deletingReportId === confirmDeleteReport.id}
                onClick={() => setConfirmDeleteReport(null)}
                className="rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1C38] py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingReportId === confirmDeleteReport.id}
                onClick={() => void handleDeleteReport(confirmDeleteReport)}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white py-2.5 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-60"
              >
                {deletingReportId === confirmDeleteReport.id
                  ? "Eliminando..."
                  : "Sí, eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Report Modal */}
      {createModalType && (
        <MapReportModal
          open={createModalOpen}
          reportType={createModalType}
          initialCoords={pickedReportCoords}
          autoLocateOnOpen={!reportCoordsManuallyPicked}
          onGpsCoordsDetected={setUserLocation}
          tourPreviewMode={createModalDemoMode && microTourStep === "1c"}
          onTourBack={() => {
            setCreateModalOpen(false);
            setCreateModalDemoMode(false);
            onMicroTourStepChange?.("1b");
          }}
          onTourNext={() => {
            setCreateModalOpen(false);
            setCreateModalDemoMode(false);
            onMicroTourStepChange?.("2");
          }}
          onTourSkip={() => {
            setCreateModalOpen(false);
            setCreateModalDemoMode(false);
            onMicroTourSkip?.();
          }}
          onRequestPickOnMap={() => {
            setCreateModalOpen(false);
            setReportCoordsManuallyPicked(true);
            setPickingTarget("report");
          }}
          onClose={() => {
            setCreateModalOpen(false);
            setPickingTarget(null);
            if (createModalDemoMode && microTourStep === "1c") {
              setCreateModalDemoMode(false);
              onMicroTourStepChange?.("1b");
            }
          }}
          onCreated={(msg) => {
            showToast(msg);
            triggerReload();
          }}
        />
      )}

      {/* Resolve Confirmation Modal */}
      <ResolveReportModal
        open={resolveModalOpen}
        report={selectedReport}
        currentConfirmations={selectedAgg?.confirmResolved ?? 0}
        alreadyConfirmedByUser={selectedAgg?.userConfirmedResolved ?? false}
        onClose={() => setResolveModalOpen(false)}
        onResolved={(msg) => {
          showToast(msg);
          triggerReload();
        }}
      />

      {/* Gemini Formal Request Modal */}
      <GeminiRequestModal
        open={geminiModalOpen}
        report={selectedReport}
        supportsCount={selectedAgg?.affects ?? 1}
        onClose={() => setGeminiModalOpen(false)}
      />

      {/* Admin Rejection Reason Modal */}
      <RejectReasonModal
        open={Boolean(pendingRejectAction)}
        itemType={pendingRejectAction?.kind ?? "map_report"}
        itemTitle={pendingRejectAction?.report.title ?? ""}
        itemCategory={
          pendingRejectAction
            ? pendingRejectAction.kind === "collection_evidence"
              ? "Evidencia de recolección"
              : resolveReportPinVisual(pendingRejectAction.report).label
            : null
        }
        busy={busyAction}
        onCancel={() => setPendingRejectAction(null)}
        onConfirm={async (reason) => {
          if (!pendingRejectAction) return;
          const action = pendingRejectAction;
          if (action.kind === "map_report") {
            await handleAdminStatus(action.report, "rejected", reason);
          } else {
            await handleRejectPendingCollection(action.report, reason);
          }
          setPendingRejectAction(null);
        }}
      />
    </section>
  );
}
