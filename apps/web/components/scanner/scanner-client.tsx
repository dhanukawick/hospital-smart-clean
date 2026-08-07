"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Anomaly, Zone } from "@evs/shared";
import { AnomalyEnum } from "@evs/shared";
import { Button } from "@/components/ui/button";
import { createTask, fetchZoneByQr, requestPresignedUpload, uploadProofPhoto } from "@/lib/api";
import {
  startDetectionLoop,
  warmDetector,
  type DetectionResult,
} from "@/lib/cv/detector";
import { renderOverlayFrame } from "@/lib/cv/renderer";

type Props = {
  qrCode: string;
};

type Phase = "loading" | "ready" | "preview" | "submitting" | "done" | "error";

const ANOMALY_OPTIONS = AnomalyEnum.options;
const TARGET_FPS = 30;
const FRAME_MS = 1000 / TARGET_FPS;

function riskClass(risk: Zone["riskLevel"]) {
  switch (risk) {
    case "CRITICAL":
      return "bg-hospital-critical/10 text-hospital-critical";
    case "HIGH":
      return "bg-hospital-warn/15 text-hospital-warn";
    default:
      return "bg-hospital-accent/10 text-hospital-accent";
  }
}

export function ScannerClient({ qrCode }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const snapshotCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectionRef = useRef<DetectionResult | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);

  const [zone, setZone] = useState<Zone | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [snapshotBlob, setSnapshotBlob] = useState<Blob | null>(null);
  const [anomaly, setAnomaly] = useState<Anomaly>("liquid_spill");
  const [detection, setDetection] = useState<DetectionResult | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [cvEngine, setCvEngine] = useState<"mock" | "onnx-webgpu" | "onnx-wasm">("mock");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const z = await fetchZoneByQr(qrCode);
        if (!cancelled) {
          setZone(z);
          setPhase("ready");
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load zone");
          setPhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [qrCode]);

  // Warm ONNX session (or confirm mock fallback) when scanner mounts
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve()
      .then(() => warmDetector())
      .then((engine) => {
        if (!cancelled) setCvEngine(engine);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Camera + detection loop
  useEffect(() => {
    if (!zone) return;

    let stopLoop: (() => void) | undefined;
    let active = true;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
          stopLoop = startDetectionLoop(video, (result) => {
            detectionRef.current = result;
            setDetection(result);
            setCvEngine(result.engine);
            if (result.anomaly) {
              setAnomaly(result.anomaly);
            }
          });
        }
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : "Camera permission denied. You can still attach a file below."
        );
      }
    })();

    return () => {
      active = false;
      stopLoop?.();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [zone]);

  // ~30fps overlay render loop (boxes + scanning ring)
  useEffect(() => {
    if (phase !== "ready") {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return;
    }

    const primaryColor = "#0B6E4F";

    const paint = (now: number) => {
      rafRef.current = requestAnimationFrame(paint);
      if (now - lastFrameRef.current < FRAME_MS) return;
      lastFrameRef.current = now;

      const video = videoRef.current;
      const overlay = overlayRef.current;
      if (!video || !overlay || video.readyState < 2) return;

      const det = detectionRef.current;
      renderOverlayFrame(overlay, video, det?.boxes ?? [], {
        theme: { primaryColor },
        phaseMs: now,
        verifyProgress: det?.verifyProgress ?? null,
        showRing: true,
      });
    };

    rafRef.current = requestAnimationFrame(paint);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [phase]);

  const captureSnapshot = useCallback(() => {
    const video = videoRef.current;
    const canvas = snapshotCanvasRef.current;
    if (!video || !canvas) return;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) {
      setError("Camera frame not ready — wait a moment and try Capture again");
      return;
    }
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size < 100) {
          setError("Snapshot failed — try again or use the file fallback");
          return;
        }
        setError(null);
        setSnapshotBlob(blob);
        setSnapshotUrl(URL.createObjectURL(blob));
        setPhase("preview");
      },
      "image/jpeg",
      0.92
    );
  }, []);

  const onFileFallback = (file: File | null) => {
    if (!file) return;
    setSnapshotBlob(file);
    setSnapshotUrl(URL.createObjectURL(file));
    setPhase("preview");
  };

  const submit = async () => {
    if (!zone || !snapshotBlob) return;
    setPhase("submitting");
    setError(null);
    try {
      const contentType = "image/jpeg";
      const presigned = await requestPresignedUpload({
        contentType,
        mediaType: "BEFORE",
        contentLength: snapshotBlob.size,
      });
      await uploadProofPhoto(
        presigned.uploadUrl,
        snapshotBlob,
        contentType,
        "staff",
        presigned.headers,
        { method: presigned.method ?? "PUT", fields: presigned.fields }
      );
      const created = await createTask({
        zoneId: zone.id,
        anomalyDetected: anomaly,
        aiConfidenceScore: detection?.confidence || undefined,
        beforeMediaFileUrl: presigned.fileUrl,
        beforeMediaObjectKey: presigned.objectKey,
      });
      setTaskId(created.task.id);
      setPhase("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Submit failed");
      setPhase("preview");
    }
  };

  const verifyPct = detection?.verifyProgress != null
    ? Math.round(detection.verifyProgress * 100)
    : 0;
  const confPct = detection ? Math.round(detection.confidence * 100) : 0;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pb-8 pt-5">
      <header className="mb-4">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-hospital-accent">
          Hospital EVS
        </p>
        <h1 className="font-display text-3xl text-hospital-ink">Report disruption</h1>
        <p className="mt-1 text-sm text-hospital-muted">QR {qrCode}</p>
      </header>

      {zone && (
        <div className="mb-4 rounded-2xl bg-hospital-panel p-4 shadow-sm ring-1 ring-black/5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-hospital-muted">
                {zone.buildingName} · Floor {zone.floorLevel}
              </p>
              <p className="text-lg font-semibold text-hospital-ink">{zone.roomIdentifier}</p>
            </div>
            <span className={`rounded-lg px-2.5 py-1 text-xs font-bold ${riskClass(zone.riskLevel)}`}>
              {zone.riskLevel}
            </span>
          </div>
        </div>
      )}

      {phase === "loading" && <p className="text-hospital-muted">Loading zone…</p>}

      {phase === "error" && (
        <div className="rounded-2xl bg-hospital-critical/10 p-4 text-sm text-hospital-critical">
          {error}
        </div>
      )}

      {(phase === "ready" || phase === "preview" || phase === "submitting") && (
        <>
          <div className="relative overflow-hidden rounded-2xl bg-black shadow-lg">
            <div className="relative aspect-[3/4] w-full">
              <video
                ref={videoRef}
                className={`absolute inset-0 h-full w-full object-cover ${phase === "preview" ? "hidden" : "block"}`}
                playsInline
                muted
                autoPlay
              />
              {/* Transparent CV overlay — sized to the video box */}
              <canvas
                ref={overlayRef}
                className={`pointer-events-none absolute inset-0 h-full w-full ${phase === "preview" ? "hidden" : "block"}`}
                aria-hidden
              />
              {snapshotUrl && phase !== "ready" && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={snapshotUrl}
                  alt="Captured disruption"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
            </div>

            {phase === "ready" && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 space-y-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-3 pt-10">
                {detection?.verifyProgress != null && detection.verifyProgress < 1 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-medium text-emerald-200">
                      <span>Verifying spill…</span>
                      <span>{confPct}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-[width] duration-150 ease-out"
                        style={{ width: `${verifyPct}%` }}
                      />
                    </div>
                  </div>
                )}
                <p className="text-xs text-white/90">
                  Engine: {detection?.engine ?? cvEngine}
                  {detection?.anomaly
                    ? ` · ${detection.anomaly} (${confPct}%)`
                    : " · scanning…"}
                </p>
              </div>
            )}
          </div>
          <canvas ref={snapshotCanvasRef} className="hidden" />

          {phase === "ready" && (
            <div className="mt-4 flex flex-col gap-3">
              <Button size="lg" onClick={captureSnapshot}>
                Capture snapshot
              </Button>
              <label className="text-center text-sm text-hospital-muted">
                Manual file fallback
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="mt-2 block w-full text-sm"
                  onChange={(e) => onFileFallback(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          )}

          {(phase === "preview" || phase === "submitting") && (
            <div className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-hospital-ink">
                Anomaly
                <select
                  className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-3"
                  value={anomaly}
                  onChange={(e) => setAnomaly(e.target.value as Anomaly)}
                >
                  {ANOMALY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
              {error && <p className="text-sm text-hospital-critical">{error}</p>}
              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant="secondary"
                  disabled={phase === "submitting"}
                  onClick={() => {
                    setSnapshotUrl(null);
                    setSnapshotBlob(null);
                    setPhase("ready");
                  }}
                >
                  Retake
                </Button>
                <Button disabled={phase === "submitting"} onClick={submit}>
                  {phase === "submitting" ? "Submitting…" : "Confirm & submit"}
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {phase === "done" && (
        <div className="mt-6 rounded-2xl bg-hospital-panel p-5 ring-1 ring-black/5">
          <h2 className="font-display text-2xl text-hospital-ink">Ticket submitted</h2>
          <p className="mt-2 text-sm text-hospital-muted">
            Cleaning staff will be notified by room risk priority.
          </p>
          {taskId && (
            <p className="mt-3 break-all font-mono text-xs text-hospital-accent">Task {taskId}</p>
          )}
          <Button
            className="mt-5 w-full"
            variant="secondary"
            onClick={() => {
              setTaskId(null);
              setSnapshotUrl(null);
              setSnapshotBlob(null);
              setPhase("ready");
            }}
          >
            Report another
          </Button>
        </div>
      )}
    </div>
  );
}
