/**
 * Browser CV detector — Sprint 2 Phase B.
 * Uses ONNX Runtime Web (WebGPU → WASM) when yolov11-nano.onnx is present;
 * otherwise falls back to the Phase A mock simulator (never crashes the scanner).
 */

import {
  ensureOnnxSession,
  getResolvedOnnxSession,
  type OnnxEngineKind,
} from "@/lib/cv/onnx-client";
import {
  letterboxBoxToNormalized,
  preprocessVideoFrame,
  YOLO_INPUT_SIZE,
  type LetterboxMeta,
} from "@/lib/cv/preprocess";
import { labelForClassId } from "@/lib/cv/yolo-labels";

export type AnomalyLabel =
  | "liquid_spill"
  | "debris"
  | "blood_spill"
  | "biohazard"
  | "overflowing_trash"
  | "other";

/** Normalized bounding box (0–1) relative to the video frame. */
export type BoundingBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type DetectionBox = {
  label: AnomalyLabel;
  confidence: number;
  box: BoundingBox;
};

export type DetectionResult = {
  anomaly: AnomalyLabel | null;
  confidence: number;
  boxes: DetectionBox[];
  shouldAutoCapture: boolean;
  engine: "mock" | OnnxEngineKind;
  verifyProgress: number | null;
};

export type DetectorFrame =
  | ImageBitmap
  | HTMLVideoElement
  | HTMLCanvasElement
  | ImageData;

const AUTO_CAPTURE_THRESHOLD = 0.85;
const SCORE_THRESHOLD = 0.35;
const MOCK_CLASS_ROTATE_MS = 3000;

const MOCK_CLASSES: AnomalyLabel[] = [
  "liquid_spill",
  "debris",
  "blood_spill",
  "biohazard",
  "overflowing_trash",
];

const MOCK_BOX_PRESETS: BoundingBox[] = [
  { x: 0.22, y: 0.28, width: 0.42, height: 0.26 },
  { x: 0.18, y: 0.42, width: 0.5, height: 0.22 },
  { x: 0.3, y: 0.2, width: 0.38, height: 0.34 },
  { x: 0.15, y: 0.35, width: 0.55, height: 0.28 },
  { x: 0.25, y: 0.45, width: 0.4, height: 0.24 },
];

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

function mockDetectAnomalies(): DetectionResult {
  const now = performance.now();
  const slot = Math.floor(now / MOCK_CLASS_ROTATE_MS);
  const label = MOCK_CLASSES[slot % MOCK_CLASSES.length];
  const box = MOCK_BOX_PRESETS[slot % MOCK_BOX_PRESETS.length];
  const t = (now % MOCK_CLASS_ROTATE_MS) / MOCK_CLASS_ROTATE_MS;
  const confidence = 0.55 + t * 0.37;
  const verifyProgress = Math.min(1, confidence / AUTO_CAPTURE_THRESHOLD);
  const drift = Math.sin(now / 700) * 0.015;

  return {
    anomaly: label,
    confidence,
    boxes: [
      {
        label,
        confidence,
        box: {
          x: clamp01(box.x + drift),
          y: clamp01(box.y - drift * 0.5),
          width: clamp01(box.width),
          height: clamp01(box.height),
        },
      },
    ],
    shouldAutoCapture: confidence >= AUTO_CAPTURE_THRESHOLD,
    engine: "mock",
    verifyProgress,
  };
}

/**
 * Ultralytics YOLOv8/v11 ONNX typically outputs [1, 4+nc, num_anchors]
 * (channels-first features). We also accept [1, num_anchors, 4+nc].
 */
function postprocessYoloOutput(
  data: Float32Array,
  dims: readonly number[],
  meta: LetterboxMeta
): DetectionBox[] {
  if (dims.length < 2) return [];

  // Drop batch dim if present
  let d1 = dims[0];
  let d2 = dims[1];
  let d3 = dims[2];
  let flat = data;

  if (dims.length === 3 && d1 === 1) {
    // [1, A, B]
    const a = d2;
    const b = d3;
    // Prefer channels-first when one side is small (4+nc ~ 10)
    if (a < b && a <= 64) {
      // [1, 4+nc, anchors] → iterate anchors
      return decodeChannelsFirst(flat, a, b, meta);
    }
    // [1, anchors, 4+nc]
    return decodeChannelsLast(flat, b, a, meta);
  }

  if (dims.length === 2) {
    if (d1 <= 64 && d1 < d2) return decodeChannelsFirst(flat, d1, d2, meta);
    return decodeChannelsLast(flat, d2, d1, meta);
  }

  return [];
}

function decodeChannelsFirst(
  data: Float32Array,
  channels: number,
  anchors: number,
  meta: LetterboxMeta
): DetectionBox[] {
  const numClasses = Math.max(0, channels - 4);
  const out: DetectionBox[] = [];
  for (let i = 0; i < anchors; i++) {
    const cx = data[0 * anchors + i];
    const cy = data[1 * anchors + i];
    const w = data[2 * anchors + i];
    const h = data[3 * anchors + i];
    let bestScore = 0;
    let bestCls = 0;
    for (let c = 0; c < numClasses; c++) {
      const s = data[(4 + c) * anchors + i];
      if (s > bestScore) {
        bestScore = s;
        bestCls = c;
      }
    }
    if (bestScore < SCORE_THRESHOLD) continue;
    out.push({
      label: labelForClassId(bestCls),
      confidence: clamp01(bestScore),
      box: letterboxBoxToNormalized(cx, cy, w, h, meta, YOLO_INPUT_SIZE),
    });
  }
  return out.sort((a, b) => b.confidence - a.confidence).slice(0, 8);
}

function decodeChannelsLast(
  data: Float32Array,
  stride: number,
  anchors: number,
  meta: LetterboxMeta
): DetectionBox[] {
  const numClasses = Math.max(0, stride - 4);
  const out: DetectionBox[] = [];
  for (let i = 0; i < anchors; i++) {
    const off = i * stride;
    const cx = data[off];
    const cy = data[off + 1];
    const w = data[off + 2];
    const h = data[off + 3];
    let bestScore = 0;
    let bestCls = 0;
    for (let c = 0; c < numClasses; c++) {
      const s = data[off + 4 + c];
      if (s > bestScore) {
        bestScore = s;
        bestCls = c;
      }
    }
    if (bestScore < SCORE_THRESHOLD) continue;
    out.push({
      label: labelForClassId(bestCls),
      confidence: clamp01(bestScore),
      box: letterboxBoxToNormalized(cx, cy, w, h, meta, YOLO_INPUT_SIZE),
    });
  }
  return out.sort((a, b) => b.confidence - a.confidence).slice(0, 8);
}

async function runOnnxDetect(video: HTMLVideoElement): Promise<DetectionResult | null> {
  const state = getResolvedOnnxSession() ?? (await ensureOnnxSession());
  if (!state) return null;

  const ort = await import("onnxruntime-web");
  const { tensor, meta } = preprocessVideoFrame(video, YOLO_INPUT_SIZE);
  const input = new ort.Tensor("float32", tensor, [1, 3, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE]);
  const feeds: Record<string, typeof input> = { [state.inputName]: input };
  const results = await state.session.run(feeds);

  const firstOut = results[state.session.outputNames[0]];
  if (!firstOut) return null;

  const data = firstOut.data as Float32Array;
  const dims = firstOut.dims;
  const boxes = postprocessYoloOutput(data, dims, meta);
  const top = boxes[0];

  if (!top) {
    return {
      anomaly: null,
      confidence: 0,
      boxes: [],
      shouldAutoCapture: false,
      engine: state.engine,
      verifyProgress: null,
    };
  }

  return {
    anomaly: top.label,
    confidence: top.confidence,
    boxes,
    shouldAutoCapture: top.confidence >= AUTO_CAPTURE_THRESHOLD,
    engine: state.engine,
    verifyProgress: Math.min(1, top.confidence / AUTO_CAPTURE_THRESHOLD),
  };
}

/**
 * Primary detection entrypoint used by the staff scanner loop.
 */
export async function detectAnomalies(frame: DetectorFrame): Promise<DetectionResult> {
  if (typeof HTMLVideoElement !== "undefined" && frame instanceof HTMLVideoElement) {
    try {
      const onnx = await runOnnxDetect(frame);
      if (onnx) return onnx;
    } catch (err) {
      console.warn("[cv/detector] ONNX inference failed — using mock:", err);
    }
  }
  return mockDetectAnomalies();
}

/** Warm the ONNX session on scanner mount (safe no-op when model is missing). */
export async function warmDetector(): Promise<"mock" | OnnxEngineKind> {
  const session = await ensureOnnxSession();
  return session?.engine ?? "mock";
}

/**
 * Continuously sample a video element and invoke `onResult` with detections.
 */
export function startDetectionLoop(
  video: HTMLVideoElement,
  onResult: (result: DetectionResult) => void,
  options?: { intervalMs?: number }
): () => void {
  // ~8–12 Hz for real ONNX on mobile; overlay still paints at 30fps via rAF
  const intervalMs = options?.intervalMs ?? 120;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight = false;

  const tick = async () => {
    if (cancelled) return;
    if (!inflight && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      inflight = true;
      try {
        const result = await detectAnomalies(video);
        if (!cancelled) onResult(result);
      } catch (err) {
        console.warn("[cv/detector] detectAnomalies failed", err);
      } finally {
        inflight = false;
      }
    }
    if (!cancelled) {
      timer = setTimeout(tick, intervalMs);
    }
  };

  void tick();

  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
  };
}
