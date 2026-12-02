"use client";

import { useRef } from "react";
import { formatFileSize } from "@/lib/imageCompression";
import { MAX_COLLECTION_VIDEO_MB } from "@/lib/mapReports";
import {
  FilmUploadSvgIcon,
  VideoCameraSvgIcon,
} from "@/components/icons/VillaIcons";

interface VideoPickerFieldProps {
  label: string;
  helperText?: string;
  required?: boolean;
  file: File | null;
  previewUrl: string;
  disabled?: boolean;
  onChange: (file: File | null, previewUrl: string) => void;
  onError?: (msg: string | null) => void;
}

const MAX_VIDEO_BYTES = MAX_COLLECTION_VIDEO_MB * 1024 * 1024;

export function isValidVideoFile(file: File): boolean {
  if (file.type) {
    return file.type.startsWith("video/");
  }
  return /\.(mp4|webm|mov|m4v|3gp|ogv|ogg)$/i.test(file.name);
}

export function VideoPickerField({
  label,
  helperText = `Máx. 15 s · Límite ${MAX_COLLECTION_VIDEO_MB} MB (recomendado: clip corto de 5–10 s)`,
  required = false,
  file,
  previewUrl,
  disabled = false,
  onChange,
  onError,
}: VideoPickerFieldProps) {
  const recordInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const clearInputs = () => {
    if (recordInputRef.current) recordInputRef.current.value = "";
    if (uploadInputRef.current) uploadInputRef.current.value = "";
  };

  const handleSelectVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0] ?? null;
    clearInputs();
    if (!raw) return;

    if (!isValidVideoFile(raw)) {
      onError?.(
        "Selecciona un archivo de video válido (MP4, MOV o WebM)."
      );
      return;
    }

    if (raw.size > MAX_VIDEO_BYTES) {
      onError?.(
        `El video pesa ${formatFileSize(raw.size)} y supera el límite de ${MAX_COLLECTION_VIDEO_MB} MB. Graba un clip corto de 5 a 10 segundos y vuelve a intentarlo.`
      );
      return;
    }

    onError?.(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const nextPreview = URL.createObjectURL(raw);
    onChange(raw, nextPreview);
  };

  const handleRemove = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearInputs();
    onChange(null, "");
    onError?.(null);
  };

  return (
    <div className="space-y-2">
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="block text-xs font-bold text-[#0B1C38]">
            {label} {required && <span className="text-red-600">*</span>}
          </span>
          {file && (
            <span className="rounded-full bg-emerald-50 border border-emerald-200 text-[#12855F] px-2 py-0.5 text-[10px] font-bold shrink-0">
              ✓ {formatFileSize(file.size)}
            </span>
          )}
        </div>
        {helperText && (
          <p className="text-[10.5px] text-slate-500 leading-snug">
            {helperText}
          </p>
        )}
      </div>

      {/* Hidden inputs: rear camera video recorder vs file picker */}
      <input
        ref={recordInputRef}
        type="file"
        accept="video/*"
        capture="environment"
        onChange={handleSelectVideo}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="video/*"
        onChange={handleSelectVideo}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {/* Two independent mobile-friendly buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => recordInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] active:scale-[0.99] disabled:opacity-50 text-white py-2.5 px-3 text-xs font-bold shadow-xs transition cursor-pointer"
        >
          <VideoCameraSvgIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{file ? "Grabar otro" : "Grabar video"}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => uploadInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.99] disabled:opacity-50 text-[#0B1C38] border border-slate-200 py-2.5 px-3 text-xs font-bold transition cursor-pointer"
        >
          <FilmUploadSvgIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{file ? "Cambiar video" : "Subir video"}</span>
        </button>
      </div>

      {previewUrl && (
        <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-black">
          <video
            src={previewUrl}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-52 object-contain bg-black"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={handleRemove}
            aria-label="Quitar video"
            className="absolute top-2 right-2 rounded-full bg-red-600/95 hover:bg-red-700 text-white px-2.5 py-1 text-[11px] font-extrabold shadow-md transition cursor-pointer"
          >
            ✕ Quitar
          </button>
        </div>
      )}
    </div>
  );
}
