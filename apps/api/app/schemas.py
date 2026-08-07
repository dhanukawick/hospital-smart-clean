from pydantic import BaseModel, Field
from typing import Literal, Optional
from datetime import datetime
from uuid import UUID


AnomalyEnum = Literal[
    "liquid_spill",
    "debris",
    "blood_spill",
    "biohazard",
    "overflowing_trash",
    "other",
]

RiskLevel = Literal["CRITICAL", "HIGH", "STANDARD", "LOW"]
TaskStatus = Literal[
    "OPEN",
    "ASSIGNED",
    "IN_PROGRESS",
    "AWAITING_DWELL",
    "COMPLETED",
    "CANCELLED",
]
MediaType = Literal["BEFORE", "AFTER"]

# Cleaner-facing lifecycle labels (DB: OPEN→ASSIGNED→IN_PROGRESS→COMPLETED)
CleanerLifecycle = Literal["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED"]


class ZoneOut(BaseModel):
    id: UUID
    tenantId: UUID
    buildingName: str
    floorLevel: str
    roomIdentifier: str
    riskLevel: RiskLevel
    qrAssetCode: str
    baselinePhotoUrl: Optional[str] = None


class TaskOut(BaseModel):
    id: UUID
    tenantId: UUID
    zoneId: UUID
    reportedByUserId: Optional[UUID] = None
    assignedToUserId: Optional[UUID] = None
    status: TaskStatus
    anomalyDetected: Optional[AnomalyEnum] = None
    aiConfidenceScore: Optional[float] = None
    createdAt: datetime
    acceptedAt: Optional[datetime] = None
    completedAt: Optional[datetime] = None
    dwellTimeSeconds: Optional[int] = None
    resolutionTimeSeconds: Optional[int] = None


class TaskCreate(BaseModel):
    zoneId: UUID
    anomalyDetected: AnomalyEnum
    aiConfidenceScore: Optional[float] = Field(default=None, ge=0, le=1)
    beforeMediaFileUrl: str
    beforeMediaObjectKey: str


class PresignedUpload(BaseModel):
    uploadUrl: str
    fileUrl: str
    objectKey: str
    headers: dict[str, str] = Field(default_factory=dict)
    expiresInSeconds: int = 300
    method: Literal["PUT", "POST"] = "PUT"
    fields: dict[str, str] = Field(default_factory=dict)
    contentLengthMin: int = 1024
    contentLengthMax: int = 1_572_864


class TaskCreateResponse(BaseModel):
    task: TaskOut


class QueueTaskOut(BaseModel):
    id: UUID
    tenantId: UUID
    zoneId: UUID
    status: TaskStatus
    lifecycle: CleanerLifecycle
    anomalyDetected: Optional[AnomalyEnum] = None
    createdAt: datetime
    acceptedAt: Optional[datetime] = None
    assignedToUserId: Optional[UUID] = None
    buildingName: str
    floorLevel: str
    roomIdentifier: str
    riskLevel: RiskLevel
    """STANDARD maps to MEDIUM in cleaner UI priority copy."""
    priorityLabel: Literal["CRITICAL", "HIGH", "MEDIUM", "LOW"]
    beforePhotoUrl: Optional[str] = None
    beforePhotoObjectKey: Optional[str] = None


class TaskCompleteRequest(BaseModel):
    afterMediaFileUrl: str
    afterMediaObjectKey: str
    """Optional explicit dwell seconds; otherwise derived from accepted_at → now."""
    dwellTimeSeconds: Optional[int] = Field(default=None, ge=0)


class HealthOut(BaseModel):
    status: str
    postgres: str
    redis: str
    authMode: str
    r2Mode: str
