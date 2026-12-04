import type { PaperWidth, ReceiptData } from "./receipt-builder";

export interface ThermalLogoRaster {
  bytesPerRow: number;
  height: number;
  data: Uint8Array;
}

function loadBrowserImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("/")) {
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Convert a logo URL / base64 data URI into a 1-bit MSB raster bitmap
 * compatible with ESC/POS `GS v 0 0` thermal printers (matches Android PosScreen).
 */
export async function loadThermalLogoRaster(logoSrc?: string | null): Promise<ThermalLogoRaster | null> {
  if (!logoSrc) return null;
  const img = await loadBrowserImage(logoSrc);
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;

  const maxWidth = 160;
  const maxHeight = 96;
  const ratio = Math.min(1, maxWidth / img.naturalWidth, maxHeight / img.naturalHeight);
  const rawWidth = Math.max(8, Math.round(img.naturalWidth * ratio));
  const targetWidth = Math.ceil(rawWidth / 8) * 8;
  const targetHeight = Math.max(1, Math.round(img.naturalHeight * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  const offsetX = Math.floor((targetWidth - rawWidth) / 2);
  ctx.drawImage(img, offsetX, 0, rawWidth, targetHeight);

  let pixels: Uint8ClampedArray;
  try {
    pixels = ctx.getImageData(0, 0, targetWidth, targetHeight).data;
  } catch {
    return null;
  }

  const bytesPerRow = targetWidth / 8;
  const raster = new Uint8Array(bytesPerRow * targetHeight);

  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      const idx = (y * targetWidth + x) * 4;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const a = pixels[idx + 3];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      if (a > 96 && luminance < 185) {
        const byteIdx = y * bytesPerRow + Math.floor(x / 8);
        raster[byteIdx] |= 0x80 >> (x % 8);
      }
    }
  }

  return { bytesPerRow, height: targetHeight, data: raster };
}

function formatRp(amount: number): string {
  return "Rp " + Math.round(amount).toLocaleString("id-ID");
}

function formatDateTime(d: Date): string {
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Render a thermal-style receipt (including business logo) directly onto an HTML5 Canvas
 * and return a PNG data URL for instant download / sharing.
 */
export async function renderReceiptToPngDataUrl(
  data: ReceiptData & { logoSrc?: string | null },
  paperWidth: PaperWidth = 58
): Promise<string | null> {
  if (typeof window === "undefined") return null;

  const logicalWidth = paperWidth === 58 ? 420 : 540;
  const paddingX = 28;
  const contentWidth = logicalWidth - paddingX * 2;
  const scale = 2;

  const logoImg =
    data.showLogo !== false && data.logoSrc ? await loadBrowserImage(data.logoSrc) : null;

  // Measure height pass
  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");
  if (!mCtx) return null;

  const titleLine = data.header1 || data.businessName;
  const showAddress = data.showAddress !== false;
  const showPhone = data.showPhone !== false;
  const showKasir = data.showKasir !== false;
  const addressLine = showAddress ? (data.header2 || data.address || "") : "";
  const phoneLine = showPhone ? (data.phone || "") : "";
  const header3Line = data.header3 || "";
  const thankYouLine = data.thankYou ?? "Terima kasih atas kunjungan Anda!";
  const footerLine = data.footer || "";

  type DrawCommand = (ctx: CanvasRenderingContext2D, y: number) => number;
  const commands: DrawCommand[] = [];

  const addCenteredWrapped = (
    text: string,
    font: string,
    color: string,
    lineHeight: number
  ) => {
    if (!text.trim()) return;
    mCtx.font = font;
    const lines = wrapText(mCtx, text, contentWidth);
    commands.push((ctx, y) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      let cy = y;
      for (const line of lines) {
        ctx.fillText(line, logicalWidth / 2, cy);
        cy += lineHeight;
      }
      ctx.textAlign = "left";
      return cy;
    });
  };

  const addDivider = (style: "dashed" | "dotted" = "dashed") => {
    commands.push((ctx, y) => {
      ctx.save();
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.setLineDash(style === "dashed" ? [5, 4] : [2, 3]);
      ctx.beginPath();
      ctx.moveTo(paddingX, y + 6);
      ctx.lineTo(logicalWidth - paddingX, y + 6);
      ctx.stroke();
      ctx.restore();
      return y + 16;
    });
  };

  const addKeyValueRow = (
    left: string,
    right: string,
    font: string,
    leftColor: string,
    rightColor: string,
    lineHeight: number
  ) => {
    commands.push((ctx, y) => {
      ctx.font = font;
      ctx.fillStyle = leftColor;
      ctx.textAlign = "left";
      ctx.fillText(left, paddingX, y);
      ctx.fillStyle = rightColor;
      ctx.textAlign = "right";
      ctx.fillText(right, logicalWidth - paddingX, y);
      ctx.textAlign = "left";
      return y + lineHeight;
    });
  };

  // Logo
  if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
    const maxLogoW = 96;
    const maxLogoH = 64;
    const ratio = Math.min(1, maxLogoW / logoImg.naturalWidth, maxLogoH / logoImg.naturalHeight);
    const drawW = Math.round(logoImg.naturalWidth * ratio);
    const drawH = Math.round(logoImg.naturalHeight * ratio);
    commands.push((ctx, y) => {
      ctx.save();
      ctx.filter = "grayscale(100%)";
      ctx.drawImage(logoImg, (logicalWidth - drawW) / 2, y - 4, drawW, drawH);
      ctx.restore();
      return y + drawH + 14;
    });
  }

  // Header
  addCenteredWrapped(titleLine.toUpperCase(), "700 17px monospace", "#0f172a", 22);
  if (addressLine) addCenteredWrapped(addressLine, "400 12px monospace", "#64748b", 17);
  if (phoneLine) addCenteredWrapped(phoneLine, "400 12px monospace", "#64748b", 17);
  if (header3Line) addCenteredWrapped(header3Line, "400 12px monospace", "#64748b", 17);

  addDivider("dashed");

  // Order metadata
  addKeyValueRow("Order:", data.orderNumber, "600 12px monospace", "#64748b", "#1e293b", 18);
  addKeyValueRow("Waktu:", formatDateTime(data.createdAt), "400 12px monospace", "#64748b", "#1e293b", 18);
  const tipeLabel = `${data.orderType === "DINE_IN" ? "DINE IN" : "TAKEAWAY"}${
    data.tableName ? ` | ${data.tableName}` : ""
  }`;
  addKeyValueRow("Tipe:", tipeLabel, "600 12px monospace", "#64748b", "#1e293b", 18);
  if (showKasir) {
    addKeyValueRow("Kasir:", data.cashierName, "400 12px monospace", "#64748b", "#1e293b", 18);
  }

  addDivider("dashed");

  // Items
  for (const item of data.items) {
    const label = item.variantName ? `${item.name} (${item.variantName})` : item.name;
    addKeyValueRow(label, formatRp(item.subtotal), "700 12px monospace", "#0f172a", "#0f172a", 17);
    addKeyValueRow(
      `  ${item.quantity} x ${formatRp(item.price)}`,
      item.notes ? `(${item.notes})` : "",
      "400 11px monospace",
      "#64748b",
      "#b45309",
      16
    );
    if (item.toppings) {
      for (const t of item.toppings) {
        addKeyValueRow(`  + ${t}`, "", "400 11px monospace", "#64748b", "#64748b", 15);
      }
    }
    commands.push((_, y) => y + 4);
  }

  addDivider("dashed");

  // Totals
  addKeyValueRow("Subtotal:", formatRp(data.subtotal), "400 12px monospace", "#475569", "#475569", 18);
  if (data.discountAmount > 0) {
    addKeyValueRow("Diskon:", `-${formatRp(data.discountAmount)}`, "400 12px monospace", "#047857", "#047857", 18);
  }
  if (data.taxAmount > 0) {
    addKeyValueRow(
      `Pajak${data.taxRate ? ` (${data.taxRate}%)` : ""}:`,
      formatRp(data.taxAmount),
      "400 12px monospace",
      "#475569",
      "#475569",
      18
    );
  }
  if (data.serviceAmount > 0) {
    addKeyValueRow(
      `Service${data.serviceRate ? ` (${data.serviceRate}%)` : ""}:`,
      formatRp(data.serviceAmount),
      "400 12px monospace",
      "#475569",
      "#475569",
      18
    );
  }

  addDivider("dotted");
  addKeyValueRow("TOTAL AKHIR:", formatRp(data.totalAmount), "800 14px monospace", "#0f172a", "#047857", 20);
  addDivider("dashed");

  // Payment
  addKeyValueRow("Tipe Bayar:", data.paymentMethod, "700 12px monospace", "#64748b", "#1e293b", 18);
  if (data.cashEntered != null) {
    addKeyValueRow("Uang Masuk:", formatRp(data.cashEntered), "400 12px monospace", "#64748b", "#1e293b", 18);
  }
  if (data.changeAmount != null) {
    addKeyValueRow("Kembalian:", formatRp(data.changeAmount), "700 12px monospace", "#1e293b", "#1e293b", 18);
  }

  addDivider("dashed");
  if (thankYouLine) addCenteredWrapped(thankYouLine, "600 12px monospace", "#475569", 17);
  if (footerLine) addCenteredWrapped(footerLine, "400 11px monospace", "#64748b", 16);

  // Measure total height
  let totalHeight = 32;
  for (const cmd of commands) {
    totalHeight = cmd(mCtx, totalHeight);
  }
  totalHeight += 18;

  const canvas = document.createElement("canvas");
  canvas.width = logicalWidth * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.scale(scale, scale);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, logicalWidth, totalHeight);

  let cy = 32;
  for (const cmd of commands) {
    cy = cmd(ctx, cy);
  }

  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}
