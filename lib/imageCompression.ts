/**
 * Compresses and resizes an image File client-side using HTML5 Canvas.
 * - Scales proportionally so the longest side is at most `maxDimension` px (default 1280px).
 * - Exports as `image/jpeg` with quality `0.78`, turning multi-MB phone photos into ~150-300KB.
 */
export async function compressImage(
  file: File,
  maxDimension = 1280,
  quality = 0.78
): Promise<File> {
  if (typeof window === "undefined") {
    return file;
  }
  if (file.type && !file.type.startsWith("image/")) {
    return file;
  }

  const baseName = file.name.replace(/\.[^/.]+$/, "") || "foto";
  const outputName = `${baseName}.jpg`;

  const renderToJpeg = async (
    source: CanvasImageSource,
    srcWidth: number,
    srcHeight: number
  ): Promise<File> => {
    const longest = Math.max(srcWidth, srcHeight);
    const scale = longest > maxDimension ? maxDimension / longest : 1;
    const targetW = Math.max(1, Math.round(srcWidth * scale));
    const targetH = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    // White background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );

    if (!blob) return file;

    // If somehow the re-encoded file is larger than an already tiny original JPEG, keep smaller
    if (file.type === "image/jpeg" && blob.size >= file.size && scale === 1) {
      return file;
    }

    return new File([blob], outputName, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  };

  // Prefer createImageBitmap (respects EXIF orientation on modern iOS/Android browsers)
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return await renderToJpeg(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  // Fallback using HTMLImageElement
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo leer la imagen."));
      el.src = objectUrl;
    });

    return await renderToJpeg(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height
    );
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Center-crops and resizes a profile avatar image client-side to at most
 * `maxSize x maxSize` px (default 256x256) as a lightweight JPEG (~15-30 KB).
 */
export async function compressAvatarImage(
  file: File,
  maxSize = 256,
  quality = 0.82
): Promise<File> {
  if (typeof window === "undefined") return file;
  if (file.type && !file.type.startsWith("image/")) return file;

  const renderSquare = async (
    source: CanvasImageSource,
    srcW: number,
    srcH: number
  ): Promise<File> => {
    const side = Math.min(srcW, srcH);
    const sx = Math.max(0, Math.floor((srcW - side) / 2));
    const sy = Math.max(0, Math.floor((srcH - side) / 2));
    const target = Math.max(1, Math.min(maxSize, side));

    const canvas = document.createElement("canvas");
    canvas.width = target;
    canvas.height = target;

    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, target, target);
    ctx.drawImage(source, sx, sy, side, side, 0, 0, target, target);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );
    if (!blob) return file;

    return new File([blob], "avatar.jpg", {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  };

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return await renderSquare(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo leer la foto de perfil."));
      el.src = objectUrl;
    });

    return await renderSquare(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height
    );
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
