"use client";

import { useEffect } from "react";
import type { AppTab } from "@/components/BottomNav";
import type { MapMode } from "@/lib/mapReports";
import {
  BellSvgIcon,
  CommunityChatIcon,
  CompassDirectionIcon,
  DebrisBricksIcon,
  GiftSvgIcon,
  MailboxSvgIcon,
  MapPinSvgIcon,
  NewspaperSvgIcon,
  RecycleTriangleIcon,
  ShieldRankSvgIcon,
  SignalOffIcon,
  SirenBeaconIcon,
  StarSvgIcon,
  StreetLampIcon,
  TrashBinLidIcon,
  VideoCameraSvgIcon,
} from "@/components/icons/VillaIcons";

export const MICRO_TOUR_SEEN_KEY = "villaconecta_micro_tour_seen_v1";

export type MicroTourStepId = "1a" | "1b" | "1c" | "2" | "3" | "4";

export const MICRO_TOUR_ORDER: MicroTourStepId[] = [
  "1a",
  "1b",
  "1c",
  "2",
  "3",
  "4",
];

export function hasSeenMicroTour(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(MICRO_TOUR_SEEN_KEY) === "true";
  } catch {
    return false;
  }
}

export function markMicroTourSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MICRO_TOUR_SEEN_KEY, "true");
  } catch {
    // Ignore storage errors in restricted private browsing modes
  }
}

export function getTabForTourStep(step: MicroTourStepId): AppTab {
  if (step === "1a" || step === "1b" || step === "1c") return "mapas";
  if (step === "2") return "chat";
  if (step === "3") return "noticias";
  return "beneficios";
}

function getMainStepNumber(step: MicroTourStepId): 1 | 2 | 3 | 4 {
  if (step === "1a" || step === "1b" || step === "1c") return 1;
  if (step === "2") return 2;
  if (step === "3") return 3;
  return 4;
}

interface MicroTourPopoverProps {
  open: boolean;
  step: MicroTourStepId;
  activeMapMode: MapMode;
  onStepChange: (next: MicroTourStepId) => void;
  onClose: () => void;
}

export function MicroTourPopover({
  open,
  step,
  activeMapMode,
  onStepChange,
  onClose,
}: MicroTourPopoverProps) {
  // Close cleanly on Escape
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        markMicroTourSeen();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  // During 1C, MapReportModal renders its own integrated tour guide footer so nothing overlaps
  if (!open || step === "1c") return null;

  const mainStep = getMainStepNumber(step);
  const currentIndex = MICRO_TOUR_ORDER.indexOf(step);
  const prevStep = currentIndex > 0 ? MICRO_TOUR_ORDER[currentIndex - 1] : null;
  const nextStep =
    currentIndex >= 0 && currentIndex < MICRO_TOUR_ORDER.length - 1
      ? MICRO_TOUR_ORDER[currentIndex + 1]
      : null;

  const handleFinishOrSkip = () => {
    markMicroTourSeen();
    onClose();
  };

  const pointerLeftClass =
    mainStep === 1
      ? "left-[12.5%]"
      : mainStep === 2
        ? "left-[37.5%]"
        : mainStep === 3
          ? "left-[62.5%]"
          : "left-[87.5%]";

  const stepLabel =
    step === "1a"
      ? "Paso 1 / 4 · 1A"
      : step === "1b"
        ? "Paso 1 / 4 · 1B"
        : `Paso ${mainStep} / 4`;

  return (
    <div
      className="fixed inset-x-0 bottom-[70px] z-[45] px-2.5 sm:px-3 pointer-events-none"
      role="region"
      aria-label="Guía rápida interactiva de VillaConecta"
    >
      <div className="relative max-w-lg mx-auto pointer-events-auto">
        <div className="rounded-3xl bg-white/98 backdrop-blur-md border-2 border-[#18A878]/85 shadow-[0_12px_36px_rgba(11,28,56,0.22)] overflow-hidden flex flex-col max-h-[60dvh]">
          {/* Compact header: step badge + 4 progress dots + Omitir */}
          <div className="px-4 py-2.5 bg-gradient-to-r from-[#0B1C38] to-[#13325f] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="rounded-full bg-[#18A878] text-white px-2.5 py-0.5 text-[10px] font-extrabold shrink-0">
                {stepLabel}
              </span>
              <div className="flex items-center gap-1" aria-hidden="true">
                {([1, 2, 3, 4] as const).map((num) => {
                  const target: MicroTourStepId =
                    num === 1
                      ? "1a"
                      : num === 2
                        ? "2"
                        : num === 3
                          ? "3"
                          : "4";
                  const active = num === mainStep;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => onStepChange(target)}
                      aria-label={`Ir al paso ${num}`}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        active
                          ? "w-5 bg-emerald-300"
                          : "w-1.5 bg-white/35 hover:bg-white/60"
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleFinishOrSkip}
              className="rounded-full bg-white/15 hover:bg-white/25 text-white px-2.5 py-1 text-[11px] font-bold transition shrink-0 cursor-pointer"
            >
              Omitir
            </button>
          </div>

          {/* Scrollable compact step body */}
          <div className="px-4 py-3 overflow-y-auto space-y-2.5">
            {/* SUB-STEP 1A: SELECT CATEGORY ON MAP */}
            {step === "1a" && (
              <>
                <div className="flex items-start gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 text-[#12855F] flex items-center justify-center shrink-0">
                    <MapPinSvgIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1C38] leading-snug">
                      MapasConecta · Elige qué quieres reportar
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      Toca{" "}
                      <strong className="text-[#0B1C38]">
                        &ldquo;Alumbrado y Ruta&rdquo;
                      </strong>{" "}
                      o{" "}
                      <strong className="text-[#12855F]">
                        &ldquo;Canecas y Basuras&rdquo;
                      </strong>{" "}
                      arriba. En Canecas puedes filtrar pines por tipo
                      (escombros, reciclaje, orgánico/desechos o mixto).
                    </p>
                  </div>
                </div>

                {/* Mini visual 3-step sub-progress indicator */}
                <div className="rounded-2xl bg-emerald-50/75 border border-emerald-200/90 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold text-[#12855F] uppercase tracking-wide">
                    <span className="inline-flex items-center gap-1">
                      <CompassDirectionIcon className="w-3 h-3" />
                      Tutorial interactivo · 1A de 1C
                    </span>
                    <span className="rounded-full bg-[#18A878] text-white px-2 py-0.2">
                      Toca arriba
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-[11px] text-[#0B1C38]">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2 py-0.5 font-bold">
                      <StreetLampIcon className="w-3.5 h-3.5 text-[#0B1C38]" />
                      Alumbrado y Ruta
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2 py-0.5 font-bold">
                      <RecycleTriangleIcon className="w-3.5 h-3.5 text-[#12855F]" />
                      Canecas y Basuras
                    </span>
                  </div>
                </div>
              </>
            )}

            {/* SUB-STEP 1B: TAP FLOATING REPORT BUTTON */}
            {step === "1b" && (
              <>
                <div className="flex items-start gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-[#0B1C38]/8 border border-[#0B1C38]/15 text-[#0B1C38] flex items-center justify-center shrink-0">
                    {activeMapMode === "alumbrado" ? (
                      <StreetLampIcon className="w-4 h-4" />
                    ) : (
                      <TrashBinLidIcon className="w-4 h-4 text-[#12855F]" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1C38] leading-snug">
                      Abre el formulario de reporte
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      Pulsa el botón resaltado en el mapa para ver el formulario
                      por dentro: al abrirse toma automáticamente tu GPS actual
                      (no necesitas cuenta en esta demo).
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-emerald-50/75 border border-emerald-200/90 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold text-[#12855F] uppercase tracking-wide">
                    <span>Tutorial interactivo · 1B de 1C</span>
                    <span className="rounded-full bg-[#18A878] text-white px-2 py-0.2">
                      Pulsa en el mapa
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[#0B1C38]">
                    {activeMapMode === "alumbrado" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0B1C38] text-white px-2.5 py-1 text-[11px] font-bold">
                        <StreetLampIcon className="w-3.5 h-3.5" />
                        Reportar falta de luz
                      </span>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#18A878] text-white px-2.5 py-1 text-[10.5px] font-bold">
                          <TrashBinLidIcon className="w-3 h-3" />
                          Registrar nuevo bote
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#0B1C38] text-white px-2.5 py-1 text-[10.5px] font-bold">
                          <DebrisBricksIcon className="w-3 h-3" />
                          Registrar escombros o basura
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* STEP 2: VECICONECTA & ACTIVE NEIGHBOR RANK */}
            {step === "2" && (
              <div className="space-y-2">
                <div className="flex items-start gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 flex items-center justify-center shrink-0">
                    <CommunityChatIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1C38] leading-snug">
                      VeciConecta y tu rango vecinal
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      Conversa en tiempo real con residentes en los canales{" "}
                      <strong>General</strong>,{" "}
                      <strong>Parques y Basuras</strong> y{" "}
                      <strong>Civismo y JAC</strong> para compartir avisos
                      rápidos y apoyarnos entre vecinos.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-[#0B1C38]">
                    <ShieldRankSvgIcon className="w-3.5 h-3.5 text-[#12855F] shrink-0" />
                    <span>Tu rango vecinal activo</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2 py-0.5">
                      Vecino Nuevo
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="rounded-full bg-cyan-50 border border-cyan-300 text-sky-900 px-2 py-0.5">
                      Colaborador
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="rounded-full bg-amber-50 border border-amber-300 text-orange-900 px-2 py-0.5">
                      Vigilante
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="rounded-full bg-purple-100 border border-purple-300 text-purple-950 px-2 py-0.5">
                      Líder
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    Sumas <strong>+50 pts</strong> por reporte aprobado y{" "}
                    <strong>+100 pts</strong> por recolección propia aprobada.
                    Junto a tu nombre{" "}
                    <strong>solo se muestra tu rango activo actual</strong>.
                  </p>
                </div>
              </div>
            )}

            {/* STEP 3: VILLANOTICIAS & PUSH ALERTS */}
            {step === "3" && (
              <div className="space-y-2">
                <div className="flex items-start gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center justify-center shrink-0">
                    <NewspaperSvgIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1C38] leading-snug">
                      VillaNoticias y alertas al instante
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      Consulta aquí los eventos comunitarios, campañas en el
                      parque, avisos de movilidad o cortes programados del
                      sector, ordenados mostrando primero lo que está{" "}
                      <strong>En curso</strong>.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-2.5 flex items-start gap-2">
                  <BellSvgIcon className="w-4 h-4 text-amber-900 shrink-0 mt-0.5" />
                  <p className="text-[11px] text-amber-950 leading-snug">
                    Pulsa{" "}
                    <strong>
                      &ldquo;Activar notificaciones de eventos&rdquo;
                    </strong>{" "}
                    en esta pestaña (o en tu Perfil) para recibir avisos push
                    directo en tu celular apenas se publique o inicie un evento
                    en Villa Carolina.
                  </p>
                </div>
              </div>
            )}

            {/* STEP 4: PUNTOS, VIDEO RECOLECCIÓN, BENEFICIOS Y BUZÓN */}
            {step === "4" && (
              <div className="space-y-2">
                <div className="flex items-start gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-purple-50 border border-purple-200 text-purple-900 flex items-center justify-center shrink-0">
                    <GiftSvgIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1C38] leading-snug">
                      Puntos, Recolección con Video y Buzón
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      Canjea tus puntos en <strong>Beneficios</strong> por bonos
                      en comercios de Villa Carolina:
                    </p>
                  </div>
                </div>

                {/* Points & Video Collection quick summary */}
                <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-2.5 space-y-1.5 text-[11px] text-[#0B1C38] leading-snug">
                  <div className="flex items-start gap-1.5">
                    <StarSvgIcon className="w-3.5 h-3.5 text-[#12855F] shrink-0 mt-0.5" />
                    <span>
                      <strong>+50 pts</strong> por cada reporte aprobado en el
                      mapa (alumbrado, bote o escombros).
                    </span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <VideoCameraSvgIcon className="w-3.5 h-3.5 text-[#12855F] shrink-0 mt-0.5" />
                    <span>
                      <strong>+100 pts</strong> al marcar basura/escombros como{" "}
                      <strong>&ldquo;Ya está recogida&rdquo;</strong> eligiendo{" "}
                      <strong>&ldquo;La recogí yo&rdquo;</strong> con un{" "}
                      <strong>video corto de prueba</strong> y pasar a{" "}
                      <strong>Resuelto</strong>.
                    </span>
                  </div>
                </div>

                {/* Top-right Inbox + Emergencies quick pointer */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-2.5 space-y-1.5 text-[11px] text-slate-700 leading-snug">
                  <div className="flex items-start gap-1.5">
                    <MailboxSvgIcon className="w-3.5 h-3.5 text-[#0B1C38] shrink-0 mt-0.5" />
                    <span>
                      <strong>Buzón (arriba a la derecha):</strong> recibe
                      avisos automáticos cuando te aprueban una solicitud con
                      tus puntos ganados, o el motivo si fue rechazada.
                    </span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="inline-flex items-center gap-0.5 shrink-0 mt-0.5">
                      <SirenBeaconIcon className="w-3.5 h-3.5 text-red-600" />
                      <SignalOffIcon className="w-3.5 h-3.5 text-amber-800" />
                    </span>
                    <span>
                      <strong>Cuadrante</strong> y <strong>Sin señal</strong>{" "}
                      (barra superior): emergencias policiales, GPS y mapa
                      offline ante apagones.
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer controls: Anterior / Siguiente / Listo */}
          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={!prevStep}
              onClick={() => prevStep && onStepChange(prevStep)}
              className="rounded-xl bg-white hover:bg-slate-100 border border-slate-200 disabled:opacity-40 text-[#0B1C38] px-3 py-2 text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed"
            >
              ← Anterior
            </button>

            {nextStep ? (
              <button
                type="button"
                onClick={() => onStepChange(nextStep)}
                className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2 px-4 text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                {step === "1b" ? "Ver formulario demo →" : "Siguiente →"}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinishOrSkip}
                className="flex-1 rounded-xl bg-[#18A878] hover:bg-[#12855F] text-white py-2 px-4 text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                ✓ Listo
              </button>
            )}
          </div>
        </div>

        {/* Subtle downward arrow pointing to the active tab in BottomNav */}
        <div
          aria-hidden="true"
          className={`absolute -bottom-1.5 -translate-x-1/2 w-3.5 h-3.5 rotate-45 bg-slate-50 border-r-2 border-b-2 border-[#18A878]/85 transition-all duration-300 ${pointerLeftClass}`}
        />
      </div>
    </div>
  );
}
