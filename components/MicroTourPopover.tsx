"use client";

import { useEffect, useState } from "react";
import type { AppTab } from "@/components/BottomNav";

export const MICRO_TOUR_SEEN_KEY = "villaconecta_micro_tour_seen_v1";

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

type TourStepIndex = 0 | 1 | 2 | 3;

const STEP_TABS: Record<TourStepIndex, AppTab> = {
  0: "mapas",
  1: "chat",
  2: "noticias",
  3: "beneficios",
};

interface MicroTourPopoverProps {
  open: boolean;
  onClose: () => void;
  onChangeTab: (tab: AppTab) => void;
}

export function MicroTourPopover({
  open,
  onClose,
  onChangeTab,
}: MicroTourPopoverProps) {
  const [step, setStep] = useState<TourStepIndex>(0);

  // Reset to step 0 and sync tab when opened
  useEffect(() => {
    if (!open) return;
    const resetTimer = window.setTimeout(() => {
      setStep(0);
      onChangeTab("mapas");
    }, 0);
    return () => window.clearTimeout(resetTimer);
  }, [open, onChangeTab]);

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

  if (!open) return null;

  const goToStep = (next: TourStepIndex) => {
    setStep(next);
    onChangeTab(STEP_TABS[next]);
  };

  const handleFinishOrSkip = () => {
    markMicroTourSeen();
    onClose();
  };

  // Pointer indicator aligns neatly above the 4 BottomNav columns
  const pointerLeftClass =
    step === 0
      ? "left-[12.5%]"
      : step === 1
        ? "left-[37.5%]"
        : step === 2
          ? "left-[62.5%]"
          : "left-[87.5%]";

  return (
    <div
      className="fixed inset-x-0 bottom-[70px] z-[45] px-2.5 sm:px-3 pointer-events-none"
      role="region"
      aria-label="Guía rápida interactiva de VillaConecta"
    >
      <div className="relative max-w-lg mx-auto pointer-events-auto">
        <div className="rounded-3xl bg-white/98 backdrop-blur-md border-2 border-[#18A878]/80 shadow-[0_12px_36px_rgba(11,28,56,0.22)] overflow-hidden flex flex-col max-h-[64dvh]">
          {/* Compact header: step badge + progress dots + Omitir */}
          <div className="px-4 py-2.5 bg-gradient-to-r from-[#0B1C38] to-[#13325f] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="rounded-full bg-[#18A878] text-white px-2 py-0.5 text-[10px] font-extrabold shrink-0">
                Paso {step + 1} / 4
              </span>
              <div className="flex items-center gap-1" aria-hidden="true">
                {([0, 1, 2, 3] as TourStepIndex[]).map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => goToStep(idx)}
                    aria-label={`Ir al paso ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === step
                        ? "w-5 bg-emerald-300"
                        : "w-1.5 bg-white/35 hover:bg-white/60"
                    }`}
                  />
                ))}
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
            {/* STEP 1: MAPASCONECTA + HOW TO REPORT (3 STEPS) */}
            {step === 0 && (
              <>
                <div className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-base shrink-0"
                  >
                    🗺️
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1C38] leading-snug">
                      MapasConecta (el corazón del barrio)
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      Cambia entre <strong>Alumbrado y Ruta</strong> y{" "}
                      <strong>Canecas y Basuras</strong>. Toca cualquier pin
                      para ver su detalle y foto; el check verde (
                      <strong className="text-[#12855F]">✓</strong>) indica que
                      el reporte ya fue aprobado. Usa{" "}
                      <strong>Ruta Segura</strong> para caminar evitando zonas
                      oscuras y <strong>Centrar en Villa Carolina</strong> para
                      volver a ver todo el sector.
                    </p>
                  </div>
                </div>

                {/* Compact 3-step reporting mini-guide */}
                <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/90 p-2.5 space-y-1.5">
                  <div className="text-[10.5px] font-extrabold text-[#12855F] uppercase tracking-wide">
                    📌 Cómo reportar en 3 pasos
                  </div>
                  <ol className="space-y-1 text-[11px] text-[#0B1C38] leading-snug">
                    <li className="flex items-start gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-[#0B1C38] text-white text-[9px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Elige la pestaña (<strong>Alumbrado y Ruta</strong> para
                        falta de luz, o <strong>Canecas y Basuras</strong> para
                        botes/escombros).
                      </span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-[#0B1C38] text-white text-[9px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span>
                        Pulsa el botón de reporte (
                        <strong>&ldquo;Reportar falta de luz&rdquo;</strong>,{" "}
                        <strong>&ldquo;Registrar nuevo bote&rdquo;</strong> o{" "}
                        <strong>
                          &ldquo;Registrar escombros o basura&rdquo;
                        </strong>
                        ) y marca el punto exacto dentro del contorno de Villa
                        Carolina.
                      </span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-[#0B1C38] text-white text-[9px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <span>
                        Agrega una foto o descripción corta y envía; cuando sea
                        validado mostrará el check verde (
                        <strong className="text-[#12855F]">✓</strong>).
                      </span>
                    </li>
                  </ol>
                </div>
              </>
            )}

            {/* STEP 2: VECICONECTA & ACTIVE NEIGHBOR RANK */}
            {step === 1 && (
              <div className="space-y-2">
                <div className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center text-base shrink-0"
                  >
                    💬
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
                  <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2 py-0.5">
                      🌱 Vecino Nuevo
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="rounded-full bg-cyan-50 border border-cyan-300 text-sky-900 px-2 py-0.5">
                      🤝 Colaborador
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="rounded-full bg-amber-50 border border-amber-300 text-orange-900 px-2 py-0.5">
                      🛡️ Vigilante
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="rounded-full bg-purple-100 border border-purple-300 text-purple-950 px-2 py-0.5">
                      🏆 Líder
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    Al sumar puntos por reportes aprobados subes de nivel
                    automáticamente. Junto a tu nombre{" "}
                    <strong>solo se muestra tu rango activo actual</strong>,
                    reemplazando siempre el anterior.
                  </p>
                </div>
              </div>
            )}

            {/* STEP 3: VILLANOTICIAS & PUSH ALERTS */}
            {step === 2 && (
              <div className="space-y-2">
                <div className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-base shrink-0"
                  >
                    📰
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
                  <span aria-hidden="true" className="text-base shrink-0">
                    🔔
                  </span>
                  <p className="text-[11px] text-amber-950 leading-snug">
                    Pulsa{" "}
                    <strong>&ldquo;Activar notificaciones de eventos&rdquo;</strong>{" "}
                    en esta pestaña (o en tu Perfil) para recibir avisos push
                    directo en tu celular apenas se publique o inicie un evento
                    en Villa Carolina.
                  </p>
                </div>
              </div>
            )}

            {/* STEP 4: BENEFICIOS, INGRESAR & CUADRANTE */}
            {step === 3 && (
              <div className="space-y-2">
                <div className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-base shrink-0"
                  >
                    🎁
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1C38] leading-snug">
                      Beneficios, Ingresar y Cuadrante
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      En <strong>Beneficios</strong> canjeas los puntos que
                      ganas (+50 pts por reporte aprobado) por bonos y
                      descuentos en comercios locales de Villa Carolina, y
                      guardas tus códigos en <strong>Mis Cupones</strong>.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-2.5 space-y-1 text-[11px] text-slate-700 leading-snug">
                  <div>
                    👤 <strong>Ingresar / Cuenta</strong> (arriba a la derecha):
                    crea tu cuenta para reportar, chatear y acumular puntos.
                  </div>
                  <div>
                    🚨 <strong>Cuadrante</strong> y ⚡ <strong>Sin señal</strong>{" "}
                    (en la barra superior): acceso directo a teléfonos
                    policiales, tu GPS y mapa offline ante apagones o
                    emergencias.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer controls: Anterior / Siguiente / Listo */}
          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => goToStep((step - 1) as TourStepIndex)}
              className="rounded-xl bg-white hover:bg-slate-100 border border-slate-200 disabled:opacity-40 text-[#0B1C38] px-3 py-2 text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed"
            >
              ← Anterior
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={() => goToStep((step + 1) as TourStepIndex)}
                className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] text-white py-2 px-4 text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                Siguiente →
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
          className={`absolute -bottom-1.5 -translate-x-1/2 w-3.5 h-3.5 rotate-45 bg-slate-50 border-r-2 border-b-2 border-[#18A878]/80 transition-all duration-300 ${pointerLeftClass}`}
        />
      </div>
    </div>
  );
}
