/**
 * High-performance CV overlay renderer for the staff scanner.
 * Draws only on a transparent canvas above <video> — never touches the video frame buffer.
 *
 * Coordinates are normalized 0–1 relative to the source frame (ONNX-friendly).
 */

import type { AnomalyLabel } from "@/lib/cv/detector";

export type NormalizedBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type DrawableDetection = {
  label: AnomalyLabel;
  confidence: number;
  box: NormalizedBox;
};

export type RenderTheme = {
  /** Tenant primary / accent hex, e.g. #0B6E4F */
  primaryColor: string;
};

const LABEL_COLORS: Partial<Record<AnomalyLabel, string>> = {
  blood_spill: "#B91C1C",
  biohazard: "#7C2D12",
  liquid_spill: "#0B6E4F",
  debris: "#B45309",
  overflowing_trash: "#A16207",
  other: "#334155",
};

function colorFor(label: AnomalyLabel, theme: RenderTheme): string {
  if (label === "blood_spill" || label === "biohazard") {
    return LABEL_COLORS[label] ?? "#B91C1C";
  }
  return LABEL_COLORS[label] ?? theme.primaryColor;
}

/** Sync canvas backing store to the displayed video box (devicePixelRatio aware). */
export function syncOverlayCanvas(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement
): { width: number; height: number; dpr: number } {
  const rect = video.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(rect.width * dpr));
  const height = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  canvas.style.width = `${rect.width}px`;
  canvas.style.height = `${rect.height}px`;
  return { width, height, dpr };
}

export function clearOverlay(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

/**
 * Draw stylized bounding boxes + class/confidence labels.
 * Designed for ~30fps redraws (clear + stroke only).
 */
export function drawDetections(
  canvas: HTMLCanvasElement,
  detections: DrawableDetection[],
  theme: RenderTheme = { primaryColor: "#0B6E4F" }
) {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (!detections.length) return;

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.textBaseline = "top";

  for (const det of detections) {
    const color = colorFor(det.label, theme);
    const x = det.box.x * width;
    const y = det.box.y * height;
    const w = det.box.width * width;
    const h = det.box.height * height;

    // Soft fill
    ctx.fillStyle = hexToRgba(color, 0.12);
    ctx.fillRect(x, y, w, h);

    // Bright stroke
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, width * 0.006);
    ctx.strokeRect(x, y, w, h);

    // Corner accents
    const corner = Math.min(w, h) * 0.18;
    ctx.beginPath();
    ctx.moveTo(x, y + corner);
    ctx.lineTo(x, y);
    ctx.lineTo(x + corner, y);
    ctx.moveTo(x + w - corner, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + corner);
    ctx.moveTo(x + w, y + h - corner);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w - corner, y + h);
    ctx.moveTo(x + corner, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + h - corner);
    ctx.stroke();

    const pct = Math.round(det.confidence * 100);
    const text = `${det.label}: ${pct}%`;
    const fontSize = Math.max(12, Math.round(width * 0.035));
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    const padX = 8;
    const padY = 5;
    const metrics = ctx.measureText(text);
    const labelW = metrics.width + padX * 2;
    const labelH = fontSize + padY * 2;
    let labelY = y - labelH - 4;
    if (labelY < 0) labelY = y + 4;

    ctx.fillStyle = color;
    ctx.fillRect(x, labelY, labelW, labelH);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(text, x + padX, labelY + padY);
  }
}

/**
 * Circular scanning ring + optional verifying arc (confidence climb).
 * `phase` is milliseconds (performance.now()) for animation.
 * `verifyProgress` 0–1 when AI is climbing toward threshold.
 */
export function drawScanningRing(
  canvas: HTMLCanvasElement,
  phaseMs: number,
  verifyProgress: number | null
) {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  const { width, height } = canvas;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.28;
  const t = phaseMs / 1000;

  ctx.save();

  // Outer dashed ring rotating
  ctx.beginPath();
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = Math.max(2, width * 0.004);
  ctx.setLineDash([width * 0.04, width * 0.03]);
  ctx.lineDashOffset = -t * 40;
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner pulse
  const pulse = 0.5 + 0.5 * Math.sin(t * 3);
  ctx.beginPath();
  ctx.strokeStyle = `rgba(11, 110, 79, ${0.25 + pulse * 0.35})`;
  ctx.lineWidth = Math.max(3, width * 0.008);
  ctx.arc(cx, cy, radius * (0.92 + pulse * 0.04), 0, Math.PI * 2);
  ctx.stroke();

  // Verifying progress arc
  if (verifyProgress != null && verifyProgress > 0) {
    const p = Math.min(1, Math.max(0, verifyProgress));
    ctx.beginPath();
    ctx.strokeStyle = "#34D399";
    ctx.lineWidth = Math.max(4, width * 0.01);
    ctx.lineCap = "round";
    ctx.arc(cx, cy, radius * 1.08, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

/** Full overlay frame: boxes then ring (ring drawn under boxes if you call boxes second — we call ring first). */
export function renderOverlayFrame(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  detections: DrawableDetection[],
  options: {
    theme?: RenderTheme;
    phaseMs: number;
    /** 0–1 when verifying; null when idle scanning */
    verifyProgress: number | null;
    showRing?: boolean;
  }
) {
  syncOverlayCanvas(canvas, video);
  const theme = options.theme ?? { primaryColor: "#0B6E4F" };

  // Clear + ring first, then boxes on top
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (options.showRing !== false) {
    drawScanningRing(canvas, options.phaseMs, options.verifyProgress);
  }
  if (detections.length) {
    // Re-draw boxes without clearing ring: composite manually
    drawDetectionsOnto(ctx, canvas.width, canvas.height, detections, theme);
  }
}

function drawDetectionsOnto(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  detections: DrawableDetection[],
  theme: RenderTheme
) {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.textBaseline = "top";

  for (const det of detections) {
    const color = colorFor(det.label, theme);
    const x = det.box.x * width;
    const y = det.box.y * height;
    const w = det.box.width * width;
    const h = det.box.height * height;

    ctx.fillStyle = hexToRgba(color, 0.12);
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, width * 0.006);
    ctx.strokeRect(x, y, w, h);

    const corner = Math.min(w, h) * 0.18;
    ctx.beginPath();
    ctx.moveTo(x, y + corner);
    ctx.lineTo(x, y);
    ctx.lineTo(x + corner, y);
    ctx.moveTo(x + w - corner, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + corner);
    ctx.moveTo(x + w, y + h - corner);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w - corner, y + h);
    ctx.moveTo(x + corner, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + h - corner);
    ctx.stroke();

    const pct = Math.round(det.confidence * 100);
    const text = `${det.label}: ${pct}%`;
    const fontSize = Math.max(12, Math.round(width * 0.035));
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    const padX = 8;
    const padY = 5;
    const labelW = ctx.measureText(text).width + padX * 2;
    const labelH = fontSize + padY * 2;
    let labelY = y - labelH - 4;
    if (labelY < 0) labelY = y + 4;

    ctx.fillStyle = color;
    ctx.fillRect(x, labelY, labelW, labelH);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(text, x + padX, labelY + padY);
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const raw = hex.replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  const n = parseInt(full, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}
