"use client";

import { useEffect, useRef, useState } from "react";
import { ImageOff, Loader2, RefreshCw, Trash2, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";
import { compressImageFile, formatFileSize } from "@/lib/image-compress";
import { resolvePreviewImageUrl } from "@/lib/image-url";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_RAW_COMPRESS_SIZE_BYTES = 20 * 1024 * 1024;

interface DropifyUploadProps {
  name?: string;
  value: string;
  onChange: (url: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
  compress?: boolean;
  label?: string;
  hint?: string;
  previewAlt?: string;
  className?: string;
}

function extractFileName(url: string): string {
  if (!url) return "";
  try {
    const cleanPath = url.split("?")[0];
    const base = cleanPath.split("/").pop() || cleanPath;
    // Strip `<timestamp>-<uuid>-` prefix produced by /api/upload when present
    const stripped = base.replace(/^\d+-[0-9a-fA-F-]{36}-/, "");
    return decodeURIComponent(stripped || base);
  } catch {
    return url;
  }
}

export function DropifyUpload({
  name,
  value,
  onChange,
  onUploadingChange,
  disabled = false,
  compress = false,
  label = "Seret & lepas gambar di sini, atau klik untuk pilih file",
  hint = "Format JPG, PNG, atau WEBP (maks. 5MB)",
  previewAlt = "Preview gambar",
  className,
}: DropifyUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [compressionInfo, setCompressionInfo] = useState<string | null>(null);

  useEffect(() => {
    setPreviewError(false);
    if (!value) {
      setCompressionInfo(null);
    }
  }, [value]);

  function setUploadingState(next: boolean) {
    setIsUploading(next);
    onUploadingChange?.(next);
  }

  function openFilePicker() {
    if (disabled || isUploading) return;
    inputRef.current?.click();
  }

  async function processFile(file: File) {
    if (disabled || isUploading) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Format file harus JPG, PNG, atau WEBP.");
      return;
    }

    const rawLimit = compress ? MAX_RAW_COMPRESS_SIZE_BYTES : MAX_UPLOAD_SIZE_BYTES;
    if (file.size > rawLimit) {
      setError(compress ? "Ukuran file awal maksimal 20MB." : "Ukuran file maksimal 5MB.");
      return;
    }

    setError(null);
    setUploadingState(true);

    try {
      let fileToUpload = file;
      let nextCompressionInfo: string | null = null;

      if (compress) {
        const compressed = await compressImageFile(file);
        fileToUpload = compressed.file;
        if (compressed.wasCompressed) {
          nextCompressionInfo = `Terkompresi ${formatFileSize(compressed.originalSize)} → ${formatFileSize(compressed.compressedSize)}`;
        } else {
          nextCompressionInfo = `Ukuran ${formatFileSize(compressed.compressedSize)}`;
        }
      }

      if (fileToUpload.size > MAX_UPLOAD_SIZE_BYTES) {
        setError("Ukuran file setelah kompresi masih melebihi 5MB.");
        return;
      }

      const formData = new FormData();
      formData.append("file", fileToUpload);

      const res = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      const data = (await res.json()) as {
        success?: boolean;
        url?: string;
        error?: string;
      };

      if (!res.ok || !data.url) {
        setError(data.error ?? "Gagal mengunggah gambar.");
        return;
      }

      setUploadedFileName(fileToUpload.name);
      setCompressionInfo(nextCompressionInfo);
      setPreviewError(false);
      onChange(data.url);
    } catch {
      setError("Terjadi kesalahan saat mengunggah gambar.");
    } finally {
      setUploadingState(false);
    }
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void processFile(file);
    }
  }

  function handleDragEnter(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading) {
      setIsDragging(true);
    }
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading && !isDragging) {
      setIsDragging(true);
    }
  }

  function handleDragLeave(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    const related = e.relatedTarget as Node | null;
    if (!related || !e.currentTarget.contains(related)) {
      setIsDragging(false);
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (disabled || isUploading) return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  }

  function handleRemove(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (disabled || isUploading) return;
    setError(null);
    setPreviewError(false);
    setUploadedFileName(null);
    setCompressionInfo(null);
    onChange("");
  }

  const displayName = uploadedFileName || extractFileName(value);
  const previewSrc = resolvePreviewImageUrl(value);

  return (
    <div className={cn("space-y-2", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || isUploading}
        onClick={openFilePicker}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openFilePicker();
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "group relative flex min-h-[210px] w-full flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed transition-all outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40",
          value
            ? "border-slate-200 bg-slate-50/70 hover:border-indigo-300"
            : "border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30",
          isDragging && "border-indigo-500 bg-indigo-50/70 ring-4 ring-indigo-500/10",
          disabled || isUploading ? "cursor-not-allowed opacity-70" : "cursor-pointer",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled || isUploading}
          onChange={handleInputChange}
          className="hidden"
        />

        {isUploading ? (
          <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
            <p className="text-sm font-medium text-slate-700">Mengunggah gambar...</p>
            <p className="text-xs text-slate-400">Mohon tunggu sebentar</p>
          </div>
        ) : value ? (
          <>
            <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFilePicker();
                }}
                disabled={disabled}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm backdrop-blur-sm transition-colors hover:border-indigo-300 hover:text-indigo-600"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Ganti
              </button>
              <button
                type="button"
                onClick={handleRemove}
                disabled={disabled}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-red-600 shadow-sm backdrop-blur-sm transition-colors hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus
              </button>
            </div>

            <div className="flex w-full flex-col items-center justify-center p-5 pt-12 pb-10">
              {previewError ? (
                <div className="flex flex-col items-center gap-2 py-6 text-center text-slate-400">
                  <ImageOff className="h-9 w-9 text-slate-300" />
                  <p className="text-xs font-medium text-slate-500">
                    Gambar tidak dapat dimuat
                  </p>
                  <p className="text-xs text-slate-400">
                    Klik atau seret gambar baru untuk mengganti
                  </p>
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewSrc ?? value}
                  alt={previewAlt}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewError(true)}
                  className="max-h-48 max-w-full rounded-xl bg-white p-1.5 object-contain shadow-sm ring-1 ring-slate-200/80"
                />
              )}
            </div>

            <div
              className={cn(
                "absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 border-t border-slate-200/80 bg-white/90 px-4 py-2 text-xs backdrop-blur-sm transition-colors",
                isDragging ? "bg-indigo-50/95 text-indigo-700" : "text-slate-500",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium text-slate-700">
                  {displayName || "Gambar tersimpan"}
                </span>
                {compressionInfo ? (
                  <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    {compressionInfo}
                  </span>
                ) : null}
              </div>
              <span className="shrink-0 text-slate-400 group-hover:text-indigo-600">
                {isDragging ? "Lepas untuk mengganti" : "Seret atau klik untuk ganti"}
              </span>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center px-6 py-8 text-center">
            <div
              className={cn(
                "mb-3 flex h-12 w-12 items-center justify-center rounded-2xl transition-colors",
                isDragging
                  ? "bg-indigo-100 text-indigo-600"
                  : "bg-slate-100 text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-600",
              )}
            >
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-slate-700">
              {isDragging ? "Lepaskan file gambar di sini" : label}
            </p>
            <p className="mt-1 text-xs text-slate-400">{hint}</p>
          </div>
        )}
      </div>

      {error && <p className="text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
