export interface CompressImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  targetMaxBytes?: number;
}

export interface CompressImageResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  wasCompressed: boolean;
}

function loadHtmlImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function replaceExtension(filename: string, ext: string): string {
  const base = filename.replace(/\.[^/.]+$/, "") || "nota";
  return `${base}.${ext}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Compresses an image file on the client using HTMLCanvasElement before uploading.
 * Keeps dimensions within maxWidth/maxHeight and steps quality down if still larger than targetMaxBytes.
 */
export async function compressImageFile(
  file: File,
  options: CompressImageOptions = {},
): Promise<CompressImageResult> {
  const {
    maxWidth = 1280,
    maxHeight = 1280,
    quality = 0.78,
    targetMaxBytes = 350 * 1024,
  } = options;

  const originalSize = file.size;

  if (typeof window === "undefined" || !file.type.startsWith("image/")) {
    return { file, originalSize, compressedSize: originalSize, wasCompressed: false };
  }

  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let cleanupBitmap: (() => void) | undefined;

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      cleanupBitmap = () => bitmap.close();
    } catch {
      const img = await loadHtmlImage(file);
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
    }
  } else {
    const img = await loadHtmlImage(file);
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
    drawSource = img;
  }

  try {
    if (!width || !height) {
      return { file, originalSize, compressedSize: originalSize, wasCompressed: false };
    }

    const scale = Math.min(1, maxWidth / width, maxHeight / height);
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { file, originalSize, compressedSize: originalSize, wasCompressed: false };
    }

    // Fill white background so transparent PNGs convert cleanly to JPEG if WebP is unavailable
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);

    const outputMime = "image/webp";
    let bestBlob = await canvasToBlob(canvas, outputMime, quality);
    let actualMime = bestBlob?.type === outputMime ? outputMime : "image/jpeg";

    if (!bestBlob || bestBlob.type !== outputMime) {
      bestBlob = await canvasToBlob(canvas, "image/jpeg", quality);
      actualMime = "image/jpeg";
    }

    // Step down quality if file is still larger than targetMaxBytes
    let currentQuality = quality;
    while (bestBlob && bestBlob.size > targetMaxBytes && currentQuality > 0.42) {
      currentQuality = Math.max(0.4, currentQuality - 0.12);
      const nextBlob = await canvasToBlob(canvas, actualMime, currentQuality);
      if (!nextBlob || nextBlob.size >= bestBlob.size) break;
      bestBlob = nextBlob;
    }

    if (!bestBlob) {
      return { file, originalSize, compressedSize: originalSize, wasCompressed: false };
    }

    // If compression didn't reduce size and dimensions didn't shrink, keep original file
    if (bestBlob.size >= originalSize && scale === 1) {
      return { file, originalSize, compressedSize: originalSize, wasCompressed: false };
    }

    const ext = actualMime === "image/webp" ? "webp" : "jpg";
    const compressedFile = new File([bestBlob], replaceExtension(file.name, ext), {
      type: actualMime,
      lastModified: Date.now(),
    });

    return {
      file: compressedFile,
      originalSize,
      compressedSize: compressedFile.size,
      wasCompressed: true,
    };
  } finally {
    cleanupBitmap?.();
  }
}
