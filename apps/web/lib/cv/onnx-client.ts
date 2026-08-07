/**
 * ONNX Runtime Web session loader for YOLOv11-nano.
 * Tries WebGPU → WASM. Falls back to null when the model asset is missing.
 */

"use client";

export const YOLO_MODEL_URL = "/models/yolov11-nano.onnx";
export const YOLO_INPUT_NAME_CANDIDATES = ["images", "input", "input0"];

export type OnnxEngineKind = "onnx-webgpu" | "onnx-wasm";

export type OnnxSessionState = {
  session: import("onnxruntime-web").InferenceSession;
  engine: OnnxEngineKind;
  inputName: string;
};

let sessionPromise: Promise<OnnxSessionState | null> | null = null;
let resolvedSession: OnnxSessionState | null = null;
let modelMissingLogged = false;

async function modelExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-store" });
    if (res.ok) return true;
    // Some hosts reject HEAD — try a ranged GET
    const get = await fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-0" },
      cache: "no-store",
    });
    return get.ok || get.status === 206;
  } catch {
    return false;
  }
}

function pickInputName(session: import("onnxruntime-web").InferenceSession): string {
  const names = session.inputNames;
  for (const candidate of YOLO_INPUT_NAME_CANDIDATES) {
    if (names.includes(candidate)) return candidate;
  }
  return names[0] ?? "images";
}

async function createSessionWithProviders(
  ort: typeof import("onnxruntime-web"),
  modelUrl: string
): Promise<OnnxSessionState> {
  // Point ORT at the package WASM binaries served from node_modules via Next.
  // Using the CDN-free local path keeps hospital offline/cache-friendly builds possible.
  ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.27.0/dist/";
  ort.env.wasm.numThreads = Math.min(4, typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 1);
  ort.env.wasm.simd = true;

  const attempts: Array<{ providers: string[]; engine: OnnxEngineKind }> = [
    { providers: ["webgpu", "wasm"], engine: "onnx-webgpu" },
    { providers: ["wasm"], engine: "onnx-wasm" },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const session = await ort.InferenceSession.create(modelUrl, {
        executionProviders: attempt.providers,
        graphOptimizationLevel: "all",
      });
      console.info(
        `[cv/onnx] Session ready (${attempt.engine}) via providers=${attempt.providers.join(",")}`
      );
      return {
        session,
        engine: attempt.engine,
        inputName: pickInputName(session),
      };
    } catch (err) {
      lastError = err;
      console.warn(
        `[cv/onnx] Failed providers=${attempt.providers.join(",")}:`,
        err
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Unable to create ONNX InferenceSession");
}

/**
 * Ensure a singleton ONNX session is available.
 * Returns `null` when the model file is absent or session creation fails —
 * callers must fall back to the Phase A mock detector.
 */
export async function ensureOnnxSession(
  modelUrl = YOLO_MODEL_URL
): Promise<OnnxSessionState | null> {
  if (typeof window === "undefined") return null;
  if (resolvedSession) return resolvedSession;
  if (sessionPromise) return sessionPromise;

  sessionPromise = (async () => {
    const exists = await modelExists(modelUrl);
    if (!exists) {
      if (!modelMissingLogged) {
        modelMissingLogged = true;
        console.info(
          `[cv/onnx] Model not found at ${modelUrl}. ` +
            `Place YOLOv11-nano weights at apps/web/public/models/yolov11-nano.onnx ` +
            `to enable on-device inference. Using Phase A mock detector.`
        );
      }
      return null;
    }

    try {
      const ort = await import("onnxruntime-web");
      const state = await createSessionWithProviders(ort, modelUrl);
      resolvedSession = state;
      return state;
    } catch (err) {
      console.warn(
        "[cv/onnx] Session init failed — reverting to mock detector.",
        err
      );
      return null;
    }
  })();

  const result = await sessionPromise;
  if (!result) {
    // Allow retry after teammate drops the model file without full reload.
    sessionPromise = null;
  }
  return result;
}

export function getResolvedOnnxSession(): OnnxSessionState | null {
  return resolvedSession;
}

/** Test helper / hot-swap: clear cached session so the next ensure reloads. */
export function resetOnnxSessionCache() {
  sessionPromise = null;
  resolvedSession = null;
  modelMissingLogged = false;
}
