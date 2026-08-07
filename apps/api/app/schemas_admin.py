from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class MttrByRisk(BaseModel):
    riskLevel: Literal["CRITICAL", "HIGH", "STANDARD", "LOW"]
    completedCount: int
    mttrSeconds: Optional[float] = None
    mttrMinutes: Optional[float] = None


class DailyCompliance(BaseModel):
    date: str
    completedCount: int
    withinSlaCount: int
    complianceScorePct: Optional[float] = None


class HotZoneRow(BaseModel):
    zoneId: UUID
    buildingName: str
    floorLevel: str
    roomIdentifier: str
    riskLevel: Literal["CRITICAL", "HIGH", "STANDARD", "LOW"]
    openTaskCount: int
    oldestOpenAt: Optional[datetime] = None
    topAnomaly: Optional[str] = None


class AdminAnalyticsOverview(BaseModel):
    tenantId: UUID
    generatedAt: datetime
    mttrByRisk: list[MttrByRisk]
    todayCompliance: DailyCompliance
    overallMttrSeconds: Optional[float] = Field(
        default=None, description="Overall MTTR across all completed tasks (seconds)"
    )
    overallMttrMinutes: Optional[float] = None
    activeTaskCount: int = Field(default=0, description="OPEN + ASSIGNED + IN_PROGRESS + AWAITING_DWELL")
    pendingCount: int = 0
    inProgressCount: int = 0
    hotZones: list[HotZoneRow] = Field(default_factory=list)


class AdminPdfExportPlaceholder(BaseModel):
    status: Literal["not_implemented"] = "not_implemented"
    message: str = (
        "PDF compliance export will compile MTTR + SLA analytics into a signed report."
    )
    tenantId: UUID
    requestedAt: datetime
    preview: AdminAnalyticsOverview
