/**
 * Letterbox + NCHW float32 preprocess for YOLOv11 (imgsz=640).
 */

export const YOLO_INPUT_SIZE = 640;

export type LetterboxMeta = {
  /** Scale applied to original frame */
  ratio: number;
  /** Padding left (px) on the 640 canvas */
  padX: number;
  /** Padding top (px) on the 640 canvas */
  padY: number;
  sourceWidth: number;
  sourceHeight: number;
};

export type PreprocessResult = {
  /** Float32 CHW planar RGB in [0,1], length 3*640*640 */
  tensor: Float32Array;
  meta: LetterboxMeta;
};

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function getScratch() {
  if (typeof document === "undefined") {
    throw new Error("YOLO preprocess requires a browser DOM");
  }
  if (!scratchCanvas) {
    scratchCanvas = document.createElement("canvas");
    scratchCanvas.width = YOLO_INPUT_SIZE;
    scratchCanvas.height = YOLO_INPUT_SIZE;
    scratchCtx = scratchCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (!scratchCtx) throw new Error("Could not create 2d context for YOLO preprocess");
  return { canvas: scratchCanvas, ctx: scratchCtx };
}

export function preprocessVideoFrame(
  video: HTMLVideoElement,
  inputSize = YOLO_INPUT_SIZE
): PreprocessResult {
  const sourceWidth = video.videoWidth || video.clientWidth;
  const sourceHeight = video.videoHeight || video.clientHeight;
  if (!sourceWidth || !sourceHeight) {
    throw new Error("Video frame has zero dimensions");
  }

  const { canvas, ctx } = getScratch();
  if (canvas.width !== inputSize || canvas.height !== inputSize) {
    canvas.width = inputSize;
    canvas.height = inputSize;
  }

  const ratio = Math.min(inputSize / sourceWidth, inputSize / sourceHeight);
  const newW = Math.round(sourceWidth * ratio);
  const newH = Math.round(sourceHeight * ratio);
  const padX = Math.floor((inputSize - newW) / 2);
  const padY = Math.floor((inputSize - newH) / 2);

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, inputSize, inputSize);
  ctx.drawImage(video, padX, padY, newW, newH);

  const { data } = ctx.getImageData(0, 0, inputSize, inputSize);
  const tensor = new Float32Array(3 * inputSize * inputSize);
  const plane = inputSize * inputSize;

  // HWC RGBA → CHW RGB float32 [0,1]
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    tensor[p] = data[i] / 255;
    tensor[p + plane] = data[i + 1] / 255;
    tensor[p + plane * 2] = data[i + 2] / 255;
  }

  return {
    tensor,
    meta: { ratio, padX, padY, sourceWidth, sourceHeight },
  };
}

/** Map a box from letterboxed 640 space back to normalized source video coords. */
export function letterboxBoxToNormalized(
  cx: number,
  cy: number,
  w: number,
  h: number,
  meta: LetterboxMeta,
  inputSize = YOLO_INPUT_SIZE
): { x: number; y: number; width: number; height: number } {
  // YOLO outputs are typically in pixel space of the 640 letterbox (cxcywh)
  const x1 = (cx - w / 2 - meta.padX) / meta.ratio;
  const y1 = (cy - h / 2 - meta.padY) / meta.ratio;
  const x2 = (cx + w / 2 - meta.padX) / meta.ratio;
  const y2 = (cy + h / 2 - meta.padY) / meta.ratio;

  const nx1 = clamp01(x1 / meta.sourceWidth);
  const ny1 = clamp01(y1 / meta.sourceHeight);
  const nx2 = clamp01(x2 / meta.sourceWidth);
  const ny2 = clamp01(y2 / meta.sourceHeight);

  void inputSize;
  return {
    x: nx1,
    y: ny1,
    width: Math.max(0, nx2 - nx1),
    height: Math.max(0, ny2 - ny1),
  };
}

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}
