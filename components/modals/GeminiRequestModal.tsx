"use client";

import { useEffect, useState } from "react";
import type { MapReport } from "@/lib/mapReports";
import { ClipboardSvgIcon, SparklesSvgIcon } from "@/components/icons/VillaIcons";

interface GeminiRequestModalProps {
  open: boolean;
  report: MapReport | null;
  supportsCount: number;
  onClose: () => void;
}

export function GeminiRequestModal({
  open,
  report,
  supportsCount,
  onClose,
}: GeminiRequestModalProps) {
  const [generatedText, setGeneratedText] = useState("");
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [regenTick, setRegenTick] = useState(0);

  useEffect(() => {
    if (!open || !report) return;
    let active = true;

    const run = async () => {
      setLoading(true);
      setErrorMsg(null);
      setCopied(false);

      try {
        const res = await fetch("/api/generate-request", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reportType: report.report_type,
            title: report.title,
            description: report.description ?? "",
            lat: report.lat,
            lng: report.lng,
            supportsCount: Math.max(1, supportsCount),
            wasteType: report.waste_type,
            createdAt: report.created_at,
          }),
        });

        const data = (await res.json()) as {
          text?: string;
          model?: string;
          error?: string;
        };

        if (!active) return;

        if (!res.ok || !data.text) {
          setErrorMsg(
            data.error ?? "No se pudo redactar la solicitud formal con IA."
          );
          setGeneratedText("");
        } else {
          setGeneratedText(data.text);
          setModelUsed(data.model ?? null);
        }
      } catch {
        if (active) {
          setErrorMsg(
            "Error de red al conectar con /api/generate-request. Verifica tu conexión."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [open, report, supportsCount, regenTick]);

  if (!open || !report) return null;

  const handleCopy = async () => {
    if (!generatedText) return;
    try {
      await navigator.clipboard.writeText(generatedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1C38]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gemini-request-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 px-2.5 py-0.5 text-[10px] font-bold mb-1">
              <SparklesSvgIcon className="w-3 h-3 shrink-0" />
              <span>Gemini API · Solicitud formal ciudadana</span>
            </span>
            <h3
              id="gemini-request-title"
              className="text-base font-extrabold text-[#0B1C38]"
            >
              Radicado para Alcaldía / Entidad
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Respaldo incluido: <strong>{Math.max(1, supportsCount)}</strong>{" "}
              vecino(s) afectado(s)
              {modelUsed ? ` · ${modelUsed}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar solicitud"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 min-h-[200px] overflow-y-auto">
          {loading && (
            <div className="h-52 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-2.5 text-xs text-slate-600">
              <span className="w-6 h-6 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin" />
              <span>Redactando solicitud formal con Gemini API...</span>
            </div>
          )}

          {!loading && errorMsg && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs text-red-900 space-y-2">
              <p className="font-bold">No se pudo generar el borrador.</p>
              <p className="text-[11px]">{errorMsg}</p>
            </div>
          )}

          {!loading && generatedText && (
            <textarea
              value={generatedText}
              onChange={(e) => setGeneratedText(e.target.value)}
              rows={12}
              aria-label="Texto de la solicitud formal generada"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-[#0B1C38] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#18A878]"
            />
          )}
        </div>

        <div className="flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRegenTick((t) => t + 1)}
            disabled={loading}
            className="rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-[#0B1C38] py-3 px-3.5 text-xs font-bold cursor-pointer"
          >
            ↻ Regenerar
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!generatedText || loading}
            className="flex-1 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-50 text-white py-3 px-4 text-xs font-extrabold transition cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            {copied ? (
              <span>✓ ¡Solicitud copiada!</span>
            ) : (
              <>
                <ClipboardSvgIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Copiar solicitud</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
