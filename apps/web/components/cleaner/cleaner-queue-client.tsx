"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PriorityLabel, QueueTask } from "@evs/shared";
import { Button } from "@/components/ui/button";
import {
  acceptTask,
  completeTask,
  fetchCleanerQueue,
  requestPresignedUpload,
  startTask,
  uploadProofPhoto,
} from "@/lib/api";

type View = "queue" | "detail" | "active" | "done";

function riskStyles(priority: PriorityLabel) {
  switch (priority) {
    case "CRITICAL":
      return {
        border: "border-l-[10px] border-l-hospital-critical",
        badge: "bg-hospital-critical text-white",
        glow: "shadow-[0_0_0_1px_rgba(185,28,28,0.25)]",
      };
    case "HIGH":
      return {
        border: "border-l-[10px] border-l-hospital-warn",
        badge: "bg-hospital-warn text-white",
        glow: "shadow-[0_0_0_1px_rgba(180,83,9,0.2)]",
      };
    case "MEDIUM":
      return {
        border: "border-l-[10px] border-l-amber-400",
        badge: "bg-amber-500 text-white",
        glow: "",
      };
    default:
      return {
        border: "border-l-[10px] border-l-slate-400",
        badge: "bg-slate-500 text-white",
        glow: "",
      };
  }
}

function formatElapsed(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}

function anomalyLabel(value: string | null | undefined) {
  if (!value) return "Unknown";
  return value.replaceAll("_", " ");
}

export function CleanerQueueClient() {
  const [tasks, setTasks] = useState<QueueTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("queue");
  const [selected, setSelected] = useState<QueueTask | null>(null);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [completedSummary, setCompletedSummary] = useState<{
    dwell: number;
    resolution: number;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadQueue = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchCleanerQueue();
      setTasks(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load queue");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Defer so the effect itself does not synchronously setState (lint/React guidance).
    const boot = Promise.resolve().then(() => loadQueue());
    const id = setInterval(() => void loadQueue(), 15000);
    return () => {
      void boot;
      clearInterval(id);
    };
  }, [loadQueue]);

  useEffect(() => {
    if (view !== "active") {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      return;
    }

    timerRef.current = setInterval(() => setElapsed((v) => v + 1), 1000);

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch {
        // File fallback still available
      }
    })();

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [view]);

  const myActive = useMemo(
    () => tasks.find((t) => t.lifecycle === "ACCEPTED" || t.lifecycle === "IN_PROGRESS"),
    [tasks]
  );

  const onAccept = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await acceptTask(selected.id);
      await startTask(selected.id);
      setElapsed(0);
      setView("active");
      await loadQueue();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Accept failed");
    } finally {
      setBusy(false);
    }
  };

  const resumeActive = async (task: QueueTask) => {
    setSelected(task);
    setBusy(true);
    try {
      if (task.lifecycle === "ACCEPTED") {
        await startTask(task.id);
      }
      setElapsed(0);
      setView("active");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not resume task");
    } finally {
      setBusy(false);
    }
  };

  const captureAndComplete = async (blob: Blob) => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const contentType = "image/jpeg";
      const presigned = await requestPresignedUpload(
        { contentType, mediaType: "AFTER", contentLength: blob.size },
        "cleaner"
      );
      await uploadProofPhoto(
        presigned.uploadUrl,
        blob,
        contentType,
        "cleaner",
        presigned.headers,
        { method: presigned.method ?? "PUT", fields: presigned.fields }
      );
      const done = await completeTask(selected.id, {
        afterMediaFileUrl: presigned.fileUrl,
        afterMediaObjectKey: presigned.objectKey,
        dwellTimeSeconds: elapsed,
      });
      setCompletedSummary({
        dwell: done.dwellTimeSeconds ?? elapsed,
        resolution: done.resolutionTimeSeconds ?? 0,
      });
      setView("done");
      await loadQueue();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Complete failed");
    } finally {
      setBusy(false);
    }
  };

  const onTakeAfterPhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) {
      fileInputRef.current?.click();
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) void captureAndComplete(blob);
      },
      "image/jpeg",
      0.92
    );
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pb-10 pt-5">
      <header className="mb-5">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-hospital-accent">
          EVS Cleaner
        </p>
        <h1 className="font-display text-3xl text-hospital-ink">Task queue</h1>
        <p className="mt-1 text-sm text-hospital-muted">
          Critical wards first · gloves-friendly taps
        </p>
      </header>

      {error && (
        <div className="mb-4 rounded-2xl bg-hospital-critical/10 px-4 py-3 text-sm text-hospital-critical">
          {error}
        </div>
      )}

      {view === "queue" && (
        <>
          {myActive && (
            <button
              type="button"
              onClick={() => void resumeActive(myActive)}
              className="mb-4 w-full rounded-2xl bg-hospital-accent px-4 py-5 text-left text-white"
            >
              <p className="text-xs font-bold uppercase tracking-wide text-white/80">Active job</p>
              <p className="text-xl font-semibold">{myActive.roomIdentifier}</p>
              <p className="text-sm text-white/90">Tap to resume dwell timer & after photo</p>
            </button>
          )}

          {loading && <p className="text-hospital-muted">Loading queue…</p>}

          {!loading && tasks.filter((t) => t.lifecycle === "PENDING").length === 0 && (
            <div className="rounded-2xl bg-white p-6 text-center ring-1 ring-black/5">
              <p className="font-display text-2xl text-hospital-ink">Queue clear</p>
              <p className="mt-2 text-sm text-hospital-muted">No open jobs right now.</p>
              <Button className="mt-4 w-full" variant="secondary" onClick={() => void loadQueue()}>
                Refresh
              </Button>
            </div>
          )}

          <div className="flex flex-col gap-3">
            {tasks
              .filter((t) => t.lifecycle === "PENDING")
              .map((task) => {
                const styles = riskStyles(task.priorityLabel);
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => {
                      setSelected(task);
                      setView("detail");
                    }}
                    className={`min-h-[96px] w-full rounded-2xl bg-white p-4 text-left ring-1 ring-black/5 ${styles.border} ${styles.glow}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm text-hospital-muted">
                          {task.buildingName} · Fl {task.floorLevel}
                        </p>
                        <p className="text-2xl font-semibold leading-tight text-hospital-ink">
                          {task.roomIdentifier}
                        </p>
                        <p className="mt-1 text-sm capitalize text-hospital-muted">
                          {anomalyLabel(task.anomalyDetected)}
                        </p>
                      </div>
                      <span
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-black tracking-wide ${styles.badge}`}
                      >
                        {task.priorityLabel}
                      </span>
                    </div>
                  </button>
                );
              })}
          </div>
        </>
      )}

      {view === "detail" && selected && (
        <div className="flex flex-1 flex-col gap-4">
          <div className="rounded-2xl bg-white p-4 ring-1 ring-black/5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-hospital-muted">
                  {selected.buildingName} · Floor {selected.floorLevel}
                </p>
                <h2 className="font-display text-3xl text-hospital-ink">
                  {selected.roomIdentifier}
                </h2>
              </div>
              <span
                className={`rounded-lg px-2.5 py-1.5 text-xs font-black ${riskStyles(selected.priorityLabel).badge}`}
              >
                {selected.priorityLabel}
              </span>
            </div>
            <p className="mt-3 capitalize text-hospital-muted">
              Reported: {anomalyLabel(selected.anomalyDetected)}
            </p>
          </div>

          <div className="overflow-hidden rounded-2xl bg-black">
            {selected.beforePhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={selected.beforePhotoUrl}
                alt="Before photo from nurse report"
                className="aspect-[4/3] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center text-sm text-white/70">
                No before photo available
              </div>
            )}
            <p className="bg-black/80 px-3 py-2 text-xs text-white/80">Nurse before photo</p>
          </div>

          <Button size="lg" className="min-h-16 text-lg" disabled={busy} onClick={() => void onAccept()}>
            {busy ? "Accepting…" : "Accept job"}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="min-h-14"
            onClick={() => {
              setSelected(null);
              setView("queue");
            }}
          >
            Back to queue
          </Button>
        </div>
      )}

      {view === "active" && selected && (
        <div className="flex flex-1 flex-col gap-4">
          <div className="rounded-2xl bg-hospital-ink px-4 py-5 text-white">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">
              Dwell / elapsed
            </p>
            <p className="font-display text-5xl tabular-nums tracking-tight">
              {formatElapsed(elapsed)}
            </p>
            <p className="mt-1 text-sm text-white/80">
              {selected.roomIdentifier} · keep disinfectant contact time
            </p>
          </div>

          <div className="overflow-hidden rounded-2xl bg-black">
            <video ref={videoRef} className="aspect-[3/4] w-full object-cover" playsInline muted autoPlay />
            <canvas ref={canvasRef} className="hidden" />
          </div>

          <Button
            size="lg"
            className="min-h-16 text-lg"
            disabled={busy}
            onClick={onTakeAfterPhoto}
          >
            {busy ? "Uploading…" : "Take after photo & close task"}
          </Button>

          <Button
            variant="secondary"
            size="lg"
            className="min-h-16 text-base"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            Upload after photo from device
          </Button>
          <p className="text-center text-xs text-hospital-muted">
            Camera unavailable? Pick a photo from your gallery or files.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void captureAndComplete(file);
            }}
          />
          <Button variant="secondary" size="lg" className="min-h-14" onClick={() => setView("queue")}>
            Hide (job stays assigned)
          </Button>
        </div>
      )}

      {view === "done" && (
        <div className="rounded-2xl bg-white p-6 ring-1 ring-black/5">
          <h2 className="font-display text-3xl text-hospital-ink">Task closed</h2>
          <p className="mt-2 text-hospital-muted">After photo saved · compliance logged</p>
          {completedSummary && (
            <dl className="mt-5 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-hospital-muted">Dwell time</dt>
                <dd className="font-semibold">{formatElapsed(completedSummary.dwell)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-hospital-muted">Resolution (MTTR)</dt>
                <dd className="font-semibold">{formatElapsed(completedSummary.resolution)}</dd>
              </div>
            </dl>
          )}
          <Button
            className="mt-6 w-full"
            size="lg"
            onClick={() => {
              setSelected(null);
              setCompletedSummary(null);
              setView("queue");
              void loadQueue();
            }}
          >
            Back to queue
          </Button>
        </div>
      )}
    </div>
  );
}
