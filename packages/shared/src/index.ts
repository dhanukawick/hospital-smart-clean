import { z } from "zod";

/**
 * Canonical anomaly labels — keep in parity with PostgreSQL anomaly_type
 * and FastAPI Pydantic AnomalyEnum (apps/api/app/schemas.py).
 */
export const AnomalyEnum = z.enum([
  "liquid_spill",
  "debris",
  "blood_spill",
  "biohazard",
  "overflowing_trash",
  "other",
]);
export type Anomaly = z.infer<typeof AnomalyEnum>;

export const RiskLevelEnum = z.enum(["CRITICAL", "HIGH", "STANDARD", "LOW"]);
export type RiskLevel = z.infer<typeof RiskLevelEnum>;

export const TaskStatusEnum = z.enum([
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "AWAITING_DWELL",
  "COMPLETED",
  "CANCELLED",
]);
export type TaskStatus = z.infer<typeof TaskStatusEnum>;

export const MediaTypeEnum = z.enum(["BEFORE", "AFTER"]);
export type MediaType = z.infer<typeof MediaTypeEnum>;

export const UserRoleEnum = z.enum(["staff", "cleaner", "admin", "auditor"]);
export type UserRole = z.infer<typeof UserRoleEnum>;

export const ZoneSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  buildingName: z.string().min(1),
  floorLevel: z.string().min(1),
  roomIdentifier: z.string().min(1),
  riskLevel: RiskLevelEnum,
  qrAssetCode: z.string().min(1),
  baselinePhotoUrl: z.string().url().nullable().optional(),
});
export type Zone = z.infer<typeof ZoneSchema>;

export const TaskSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  zoneId: z.string().uuid(),
  reportedByUserId: z.string().uuid().nullable().optional(),
  assignedToUserId: z.string().uuid().nullable().optional(),
  status: TaskStatusEnum,
  anomalyDetected: AnomalyEnum.nullable().optional(),
  aiConfidenceScore: z.number().min(0).max(1).nullable().optional(),
  createdAt: z.string(),
  acceptedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
  dwellTimeSeconds: z.number().int().nullable().optional(),
  resolutionTimeSeconds: z.number().int().nullable().optional(),
});
export type Task = z.infer<typeof TaskSchema>;

/** Request a temporary R2 upload URL before uploading binary from the browser. */
export const PresignedUploadRequestSchema = z.object({
  contentType: z.string().default("image/jpeg"),
  mediaType: MediaTypeEnum.default("BEFORE"),
  /** Declared payload size — must be within 1KB…1.5MB hard cap. */
  contentLength: z.number().int().positive(),
});
export type PresignedUploadRequest = z.infer<typeof PresignedUploadRequestSchema>;

export const PresignedUploadSchema = z.object({
  uploadUrl: z.string().url(),
  fileUrl: z.string().url(),
  objectKey: z.string().min(1),
  headers: z.record(z.string()).optional(),
  expiresInSeconds: z.number().int().positive(),
  method: z.enum(["PUT", "POST"]).default("PUT"),
  fields: z.record(z.string()).optional(),
  contentLengthMin: z.number().int().positive().optional(),
  contentLengthMax: z.number().int().positive().optional(),
});
export type PresignedUpload = z.infer<typeof PresignedUploadSchema>;

/** Create task only after the browser has finished the R2 PUT. */
export const TaskCreateSchema = z.object({
  zoneId: z.string().uuid(),
  anomalyDetected: AnomalyEnum,
  aiConfidenceScore: z.number().min(0).max(1).optional(),
  beforeMediaFileUrl: z.string().url(),
  beforeMediaObjectKey: z.string().min(1),
});
export type TaskCreate = z.infer<typeof TaskCreateSchema>;

export const TaskCreateResponseSchema = z.object({
  task: TaskSchema,
});
export type TaskCreateResponse = z.infer<typeof TaskCreateResponseSchema>;

export const CleanerLifecycleEnum = z.enum([
  "PENDING",
  "ACCEPTED",
  "IN_PROGRESS",
  "COMPLETED",
]);
export type CleanerLifecycle = z.infer<typeof CleanerLifecycleEnum>;

export const PriorityLabelEnum = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
export type PriorityLabel = z.infer<typeof PriorityLabelEnum>;

export const QueueTaskSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  zoneId: z.string().uuid(),
  status: TaskStatusEnum,
  lifecycle: CleanerLifecycleEnum,
  anomalyDetected: AnomalyEnum.nullable().optional(),
  createdAt: z.string(),
  acceptedAt: z.string().nullable().optional(),
  assignedToUserId: z.string().uuid().nullable().optional(),
  buildingName: z.string(),
  floorLevel: z.string(),
  roomIdentifier: z.string(),
  riskLevel: RiskLevelEnum,
  priorityLabel: PriorityLabelEnum,
  beforePhotoUrl: z.string().nullable().optional(),
  beforePhotoObjectKey: z.string().nullable().optional(),
});
export type QueueTask = z.infer<typeof QueueTaskSchema>;

export const TaskCompleteSchema = z.object({
  afterMediaFileUrl: z.string().url(),
  afterMediaObjectKey: z.string().min(1),
  dwellTimeSeconds: z.number().int().nonnegative().optional(),
});
export type TaskComplete = z.infer<typeof TaskCompleteSchema>;

export const MttrByRiskSchema = z.object({
  riskLevel: RiskLevelEnum,
  completedCount: z.number().int(),
  mttrSeconds: z.number().nullable().optional(),
  mttrMinutes: z.number().nullable().optional(),
});

export const DailyComplianceSchema = z.object({
  date: z.string(),
  completedCount: z.number().int(),
  withinSlaCount: z.number().int(),
  complianceScorePct: z.number().nullable().optional(),
});

export const HotZoneRowSchema = z.object({
  zoneId: z.string().uuid(),
  buildingName: z.string(),
  floorLevel: z.string(),
  roomIdentifier: z.string(),
  riskLevel: RiskLevelEnum,
  openTaskCount: z.number().int(),
  oldestOpenAt: z.string().nullable().optional(),
  topAnomaly: z.string().nullable().optional(),
});

export const AdminAnalyticsOverviewSchema = z.object({
  tenantId: z.string().uuid(),
  generatedAt: z.string(),
  mttrByRisk: z.array(MttrByRiskSchema),
  todayCompliance: DailyComplianceSchema,
  overallMttrSeconds: z.number().nullable().optional(),
  overallMttrMinutes: z.number().nullable().optional(),
  activeTaskCount: z.number().int(),
  pendingCount: z.number().int(),
  inProgressCount: z.number().int(),
  hotZones: z.array(HotZoneRowSchema),
});
export type AdminAnalyticsOverview = z.infer<typeof AdminAnalyticsOverviewSchema>;

export const AdminPdfExportSchema = z.object({
  status: z.literal("not_implemented"),
  message: z.string(),
  tenantId: z.string().uuid(),
  requestedAt: z.string(),
  preview: AdminAnalyticsOverviewSchema,
});
export type AdminPdfExport = z.infer<typeof AdminPdfExportSchema>;
