"use client";

import { useRef, useState } from "react";
import { compressImage, formatFileSize } from "@/lib/imageCompression";
import {
  CameraSvgIcon,
  GalleryImageSvgIcon,
} from "@/components/icons/VillaIcons";

interface ImagePickerFieldProps {
  label: string;
  required?: boolean;
  file: File | null;
  previewUrl: string;
  disabled?: boolean;
  onChange: (file: File | null, previewUrl: string) => void;
  onError?: (msg: string | null) => void;
}

const MAX_RAW_MB = 25;

export function ImagePickerField({
  label,
  required = false,
  file,
  previewUrl,
  disabled = false,
  onChange,
  onError,
}: ImagePickerFieldProps) {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [compressing, setCompressing] = useState(false);

  const clearInputs = () => {
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  };

  const handleSelectRawFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const raw = e.target.files?.[0] ?? null;
    clearInputs();
    if (!raw) return;

    const isImage = raw.type
      ? raw.type.startsWith("image/")
      : /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/i.test(raw.name);

    if (!isImage) {
      onError?.("Selecciona un archivo de imagen válido.");
      return;
    }

    if (raw.size > MAX_RAW_MB * 1024 * 1024) {
      onError?.(`La imagen seleccionada supera ${MAX_RAW_MB} MB.`);
      return;
    }

    onError?.(null);
    setCompressing(true);

    try {
      const compressed = await compressImage(raw, 1280, 0.78);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const nextPreview = URL.createObjectURL(compressed);
      onChange(compressed, nextPreview);
    } catch {
      onError?.("No se pudo procesar la imagen. Intenta con otra foto.");
    } finally {
      setCompressing(false);
    }
  };

  const handleRemove = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearInputs();
    onChange(null, "");
    onError?.(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-xs font-bold text-[#0B1C38]">
          {label} {required && <span className="text-red-600">*</span>}
        </span>
        {file && (
          <span className="rounded-full bg-emerald-50 border border-emerald-200 text-[#12855F] px-2 py-0.5 text-[10px] font-bold">
            ✓ {formatFileSize(file.size)}
          </span>
        )}
      </div>

      {/* Hidden inputs: rear camera vs gallery/files */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handleSelectRawFile(e)}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleSelectRawFile(e)}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {/* Two independent mobile-friendly buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => cameraInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1C38] hover:bg-[#142e59] active:scale-[0.99] disabled:opacity-50 text-white py-2.5 px-3 text-xs font-bold shadow-xs transition cursor-pointer"
        >
          <CameraSvgIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{file ? "Tomar otra" : "Tomar foto"}</span>
        </button>

        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => galleryInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.99] disabled:opacity-50 text-[#0B1C38] border border-slate-200 py-2.5 px-3 text-xs font-bold transition cursor-pointer"
        >
          <GalleryImageSvgIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{file ? "Cambiar imagen" : "Subir imagen"}</span>
        </button>
      </div>

      {compressing && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex items-center gap-2">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-[#18A878] border-t-transparent animate-spin shrink-0" />
          <span>Optimizando imagen para carga rápida...</span>
        </div>
      )}

      {previewUrl && !compressing && (
        <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Vista previa de imagen seleccionada"
            className="w-full max-h-44 object-cover"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={handleRemove}
            aria-label="Quitar imagen"
            className="absolute top-2 right-2 rounded-full bg-red-600/95 hover:bg-red-700 text-white px-2.5 py-1 text-[11px] font-extrabold shadow-md transition cursor-pointer"
          >
            ✕ Quitar
          </button>
        </div>
      )}
    </div>
  );
}
