"""
Sprint 3 — Hospital admin / auditor analytics (tenant-scoped via RLS).
"""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.workos import AuthContext, get_auth_context
from app.db.session import get_db_session
from app.schemas_admin import (
    AdminAnalyticsOverview,
    AdminPdfExportPlaceholder,
    DailyCompliance,
    HotZoneRow,
    MttrByRisk,
)

router = APIRouter(prefix="/admin", tags=["admin"])

ADMIN_ROLES = frozenset({"admin", "auditor"})


def require_admin(auth: AuthContext = Depends(get_auth_context)) -> AuthContext:
    if auth.role not in ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or auditor role required",
        )
    return auth


async def build_analytics_overview(
    session: AsyncSession, tenant_id: UUID
) -> AdminAnalyticsOverview:
    """
    Aggregate MTTR + today's SLA compliance for the RLS-active tenant.
    Queries hit security_invoker views so app.current_tenant_id still applies.
    """
    mttr_rows = await session.execute(
        text(
            """
            SELECT
              risk_level::text AS risk_level,
              completed_count,
              mttr_seconds,
              mttr_minutes
            FROM v_mttr_by_risk
            ORDER BY
              CASE risk_level::text
                WHEN 'CRITICAL' THEN 1
                WHEN 'HIGH' THEN 2
                WHEN 'STANDARD' THEN 3
                WHEN 'LOW' THEN 4
                ELSE 9
              END
            """
        )
    )
    mttr_by_risk: list[MttrByRisk] = []
    weighted_sum = 0.0
    weighted_n = 0
    for row in mttr_rows.mappings().all():
        mttr_by_risk.append(
            MttrByRisk(
                riskLevel=row["risk_level"],
                completedCount=int(row["completed_count"] or 0),
                mttrSeconds=float(row["mttr_seconds"])
                if row["mttr_seconds"] is not None
                else None,
                mttrMinutes=float(row["mttr_minutes"])
                if row["mttr_minutes"] is not None
                else None,
            )
        )
        if row["mttr_seconds"] is not None and row["completed_count"]:
            weighted_sum += float(row["mttr_seconds"]) * int(row["completed_count"])
            weighted_n += int(row["completed_count"])

    today = await session.execute(
        text(
            """
            SELECT
              compliance_date,
              completed_count,
              within_sla_count,
              compliance_score_pct
            FROM v_daily_compliance
            WHERE compliance_date = (NOW() AT TIME ZONE 'UTC')::date
            LIMIT 1
            """
        )
    )
    day = today.mappings().first()
    today_iso = datetime.now(timezone.utc).date().isoformat()
    if day:
        today_compliance = DailyCompliance(
            date=day["compliance_date"].isoformat(),
            completedCount=int(day["completed_count"] or 0),
            withinSlaCount=int(day["within_sla_count"] or 0),
            complianceScorePct=float(day["compliance_score_pct"])
            if day["compliance_score_pct"] is not None
            else None,
        )
    else:
        today_compliance = DailyCompliance(
            date=today_iso,
            completedCount=0,
            withinSlaCount=0,
            complianceScorePct=None,
        )

    overall_seconds = (weighted_sum / weighted_n) if weighted_n else None

    active = await session.execute(
        text(
            """
            SELECT
              COUNT(*) FILTER (
                WHERE status::text IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_DWELL')
              )::int AS active_count,
              COUNT(*) FILTER (WHERE status::text = 'OPEN')::int AS pending_count,
              COUNT(*) FILTER (
                WHERE status::text IN ('ASSIGNED', 'IN_PROGRESS', 'AWAITING_DWELL')
              )::int AS in_progress_count
            FROM tasks
            """
        )
    )
    load = active.mappings().one()

    zones = await session.execute(
        text(
            """
            SELECT
              z.id AS zone_id,
              z.building_name,
              z.floor_level,
              z.room_identifier,
              z.risk_level::text AS risk_level,
              COUNT(t.id)::int AS open_task_count,
              MIN(t.created_at) AS oldest_open_at,
              (
                SELECT t2.anomaly_detected::text
                FROM tasks t2
                WHERE t2.zone_id = z.id
                  AND t2.status::text NOT IN ('COMPLETED', 'CANCELLED')
                ORDER BY t2.created_at ASC
                LIMIT 1
              ) AS top_anomaly
            FROM zones z
            LEFT JOIN tasks t
              ON t.zone_id = z.id
             AND t.status::text NOT IN ('COMPLETED', 'CANCELLED')
            GROUP BY z.id, z.building_name, z.floor_level, z.room_identifier, z.risk_level
            ORDER BY
              COUNT(t.id) DESC,
              CASE z.risk_level::text
                WHEN 'CRITICAL' THEN 1
                WHEN 'HIGH' THEN 2
                WHEN 'STANDARD' THEN 3
                WHEN 'LOW' THEN 4
                ELSE 9
              END ASC,
              z.building_name ASC,
              z.room_identifier ASC
            """
        )
    )
    hot_zones = [
        HotZoneRow(
            zoneId=row["zone_id"],
            buildingName=row["building_name"],
            floorLevel=row["floor_level"],
            roomIdentifier=row["room_identifier"],
            riskLevel=row["risk_level"],
            openTaskCount=int(row["open_task_count"] or 0),
            oldestOpenAt=row["oldest_open_at"],
            topAnomaly=row["top_anomaly"],
        )
        for row in zones.mappings().all()
    ]

    return AdminAnalyticsOverview(
        tenantId=tenant_id,
        generatedAt=datetime.now(timezone.utc),
        mttrByRisk=mttr_by_risk,
        todayCompliance=today_compliance,
        overallMttrSeconds=round(overall_seconds, 2) if overall_seconds is not None else None,
        overallMttrMinutes=round(overall_seconds / 60.0, 2)
        if overall_seconds is not None
        else None,
        activeTaskCount=int(load["active_count"] or 0),
        pendingCount=int(load["pending_count"] or 0),
        inProgressCount=int(load["in_progress_count"] or 0),
        hotZones=hot_zones,
    )


@router.get("/analytics/overview", response_model=AdminAnalyticsOverview)
async def analytics_overview(
    auth: AuthContext = Depends(require_admin),
    session: AsyncSession = Depends(get_db_session),
) -> AdminAnalyticsOverview:
    """
    MTTR by risk level + today's SLA compliance score for the authenticated tenant.
    """
    return await build_analytics_overview(session, auth.tenant_id)


@router.get("/analytics/export-pdf", response_model=AdminPdfExportPlaceholder)
async def analytics_export_pdf(
    auth: AuthContext = Depends(require_admin),
    session: AsyncSession = Depends(get_db_session),
) -> AdminPdfExportPlaceholder:
    """
    Placeholder for signed federal/hospital audit PDF export.
    Returns the analytics preview payload until the report compiler lands.
    """
    preview = await build_analytics_overview(session, auth.tenant_id)
    return AdminPdfExportPlaceholder(
        tenantId=auth.tenant_id,
        requestedAt=datetime.now(timezone.utc),
        preview=preview,
    )
