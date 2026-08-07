import {
  AdminAnalyticsOverviewSchema,
  AdminPdfExportSchema,
  PresignedUploadSchema,
  QueueTaskSchema,
  TaskCreateResponseSchema,
  TaskSchema,
  ZoneSchema,
  type AdminAnalyticsOverview,
  type AdminPdfExport,
  type PresignedUpload,
  type QueueTask,
  type Task,
  type TaskComplete,
  type TaskCreate,
  type TaskCreateResponse,
  type Zone,
} from "@evs/shared";

/**
 * Backend base URL.
 * Production (Vercel): set NEXT_PUBLIC_API_URL to the Railway public API origin.
 * Local: falls back to the loopback FastAPI port.
 */
function resolveApiUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_API_URL?.trim();
  const base = fromEnv && fromEnv.length > 0 ? fromEnv : "http://localhost:8000";
  return base.replace(/\/+$/, "");
}

const API_URL = resolveApiUrl();

/** Staff scanner uses nurse token; cleaner queue uses cleaner token; admin dashboard uses admin. */
export type AuthPersona = "staff" | "cleaner" | "admin";

export function tokenFor(persona: AuthPersona = "staff"): string {
  if (persona === "cleaner") {
    return (
      process.env.NEXT_PUBLIC_CLEANER_AUTH_TOKEN ?? "mock:cleaner@demo-hospital.com"
    );
  }
  if (persona === "admin") {
    return (
      process.env.NEXT_PUBLIC_ADMIN_AUTH_TOKEN ?? "mock:admin@demo-hospital.com"
    );
  }
  return process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN ?? "mock:nurse@demo-hospital.com";
}

export function isAdminToken(token: string): boolean {
  const normalized = token.replace(/^Bearer\s+/i, "").trim().toLowerCase();
  const admin = tokenFor("admin").replace(/^mock:/, "").toLowerCase();
  return (
    normalized === `mock:${admin}` ||
    normalized === admin ||
    normalized.includes("admin@") ||
    normalized.includes("auditor@")
  );
}

function authHeaders(persona: AuthPersona = "staff", json = true): HeadersInit {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${tokenFor(persona)}`,
  };
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

function isLikelyCorsFailure(err: unknown): boolean {
  return err instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(err.message);
}

export async function fetchZoneByQr(qrCode: string): Promise<Zone> {
  const res = await fetch(`${API_URL}/zones/by-qr/${encodeURIComponent(qrCode)}`, {
    headers: authHeaders("staff"),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `Zone lookup failed (${res.status})`);
  }
  return ZoneSchema.parse(await res.json());
}

const UPLOAD_MIN_BYTES = 1024;
const UPLOAD_MAX_BYTES = 1_572_864;

export async function requestPresignedUpload(
  options: {
    contentType?: string;
    mediaType?: "BEFORE" | "AFTER";
    contentLength: number;
  },
  persona: AuthPersona = "staff"
): Promise<PresignedUpload> {
  const contentType = options.contentType ?? "image/jpeg";
  const mediaType = options.mediaType ?? "BEFORE";
  const contentLength = options.contentLength;
  if (contentLength < UPLOAD_MIN_BYTES || contentLength > UPLOAD_MAX_BYTES) {
    throw new Error(
      `Photo must be between 1KB and 1.5MB (got ${contentLength} bytes)`
    );
  }
  const qs = new URLSearchParams({
    contentType,
    mediaType,
    contentLength: String(contentLength),
  });
  const res = await fetch(`${API_URL}/tasks/presigned-url?${qs}`, {
    headers: authHeaders(persona, false),
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 429) {
      throw new Error("Too many uploads — wait a minute and try again");
    }
    const detail = await res.text();
    throw new Error(detail || `Presign failed (${res.status})`);
  }
  return PresignedUploadSchema.parse(await res.json());
}

function assertImageBlob(blob: Blob) {
  if (!blob || blob.size < UPLOAD_MIN_BYTES) {
    throw new Error("Captured image is too small — retake the photo and try again");
  }
  if (blob.size > UPLOAD_MAX_BYTES) {
    throw new Error("Captured image exceeds 1.5MB — retake with lower quality");
  }
}

export async function uploadProofPhoto(
  uploadUrl: string,
  blob: Blob,
  contentType: string,
  persona: AuthPersona = "staff",
  extraHeaders?: Record<string, string>,
  options?: { method?: "PUT" | "POST"; fields?: Record<string, string> }
) {
  assertImageBlob(blob);

  const method = options?.method ?? "PUT";
  const fields = options?.fields ?? {};
  const isApiProxy = uploadUrl.includes("/tasks/r2-upload/") || uploadUrl.includes("/uploads/mock/");

  const bodyBuffer = await blob.arrayBuffer();
  const head = new Uint8Array(bodyBuffer.slice(0, 8));
  const jpeg = head[0] === 0xff && head[1] === 0xd8;
  const png = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  if (!jpeg && !png) {
    throw new Error("Captured file is not a valid JPEG/PNG — retake the photo");
  }

  try {
    let res: Response;
    if (method === "POST") {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) {
        form.append(key, value);
      }
      form.append("file", new Blob([bodyBuffer], { type: contentType }), "proof.jpg");
      res = await fetch(uploadUrl, {
        method: "POST",
        body: form,
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
      });
    } else {
      // Only forward Content-Type from presign metadata. Extra keys like
      // X-Upload-* are not CORS-allowed and cause "Failed to fetch".
      const headers: Record<string, string> = {
        "Content-Type":
          (extraHeaders && extraHeaders["Content-Type"]) || contentType,
      };
      if (isApiProxy) {
        headers.Authorization = `Bearer ${tokenFor(persona)}`;
      }
      res = await fetch(uploadUrl, {
        method: "PUT",
        headers,
        body: bodyBuffer,
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
      });
    }
    if (!res.ok) {
      if (res.status === 429) {
        throw new Error("Too many uploads — wait a minute and try again");
      }
      const detail = await res.text().catch(() => "");
      throw new Error(detail || `Upload failed (${res.status})`);
    }
  } catch (err) {
    if (isLikelyCorsFailure(err) && !isApiProxy) {
      throw new Error(
        "Browser blocked the R2 upload (CORS). Keep R2_BROWSER_DIRECT_UPLOAD=false."
      );
    }
    if (isLikelyCorsFailure(err)) {
      throw new Error("Network error talking to the API during upload.");
    }
    throw err;
  }
}

/** @deprecated use uploadProofPhoto */
export async function uploadBeforePhoto(
  uploadUrl: string,
  blob: Blob,
  contentType: string,
  extraHeaders?: Record<string, string>
) {
  return uploadProofPhoto(uploadUrl, blob, contentType, "staff", extraHeaders);
}

export async function createTask(body: TaskCreate): Promise<TaskCreateResponse> {
  const res = await fetch(`${API_URL}/tasks`, {
    method: "POST",
    headers: authHeaders("staff"),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `Task create failed (${res.status})`);
  }
  return TaskCreateResponseSchema.parse(await res.json());
}

export async function fetchCleanerQueue(): Promise<QueueTask[]> {
  const res = await fetch(`${API_URL}/tasks/queue`, {
    headers: authHeaders("cleaner", false),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `Queue fetch failed (${res.status})`);
  }
  const data = await res.json();
  return QueueTaskSchema.array().parse(data);
}

export async function acceptTask(taskId: string): Promise<Task> {
  const res = await fetch(`${API_URL}/tasks/${taskId}/accept`, {
    method: "POST",
    headers: authHeaders("cleaner", false),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `Accept failed (${res.status})`);
  }
  return TaskSchema.parse(await res.json());
}

export async function startTask(taskId: string): Promise<Task> {
  const res = await fetch(`${API_URL}/tasks/${taskId}/start`, {
    method: "POST",
    headers: authHeaders("cleaner", false),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `Start failed (${res.status})`);
  }
  return TaskSchema.parse(await res.json());
}

export async function completeTask(taskId: string, body: TaskComplete): Promise<Task> {
  const res = await fetch(`${API_URL}/tasks/${taskId}/complete`, {
    method: "POST",
    headers: authHeaders("cleaner"),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `Complete failed (${res.status})`);
  }
  return TaskSchema.parse(await res.json());
}

export async function fetchAdminOverview(): Promise<AdminAnalyticsOverview> {
  const res = await fetch(`${API_URL}/admin/analytics/overview`, {
    headers: authHeaders("admin", false),
    cache: "no-store",
  });
  if (res.status === 403) {
    throw new Error("FORBIDDEN");
  }
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `Admin overview failed (${res.status})`);
  }
  return AdminAnalyticsOverviewSchema.parse(await res.json());
}

export async function exportAdminPdf(): Promise<AdminPdfExport> {
  const res = await fetch(`${API_URL}/admin/analytics/export-pdf`, {
    headers: authHeaders("admin", false),
    cache: "no-store",
  });
  if (res.status === 403) {
    throw new Error("FORBIDDEN");
  }
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || `PDF export failed (${res.status})`);
  }
  return AdminPdfExportSchema.parse(await res.json());
}
