from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.workos import AuthContext, get_auth_context
from app.core.config import Settings, get_settings
from app.core.rate_limit import enforce_upload_rate_limit
from app.core.upload_limits import assert_upload_content_length
from app.db.session import get_db_session
from app.schemas import (
    MediaType,
    PresignedUpload,
    QueueTaskOut,
    TaskCompleteRequest,
    TaskCreate,
    TaskCreateResponse,
    TaskOut,
)
from app.services.r2 import (
    assert_tenant_owns_file_url,
    assert_tenant_owns_object_key,
    create_presigned_get,
    create_presigned_upload,
    extract_object_key_from_file_url,
    put_object_bytes,
)

router = APIRouter(prefix="/tasks", tags=["tasks"])

RISK_PRIORITY_SQL = """
  CASE z.risk_level::text
    WHEN 'CRITICAL' THEN 1
    WHEN 'HIGH' THEN 2
    WHEN 'STANDARD' THEN 3
    WHEN 'LOW' THEN 4
    ELSE 9
  END
"""


def lifecycle_from_status(status_value: str) -> str:
    return {
        "OPEN": "PENDING",
        "ASSIGNED": "ACCEPTED",
        "IN_PROGRESS": "IN_PROGRESS",
        "AWAITING_DWELL": "IN_PROGRESS",
        "COMPLETED": "COMPLETED",
        "CANCELLED": "COMPLETED",
    }.get(status_value, "PENDING")


def priority_label(risk: str) -> str:
    return {
        "CRITICAL": "CRITICAL",
        "HIGH": "HIGH",
        "STANDARD": "MEDIUM",
        "LOW": "LOW",
    }.get(risk, "LOW")


def row_to_task_out(row: Any) -> TaskOut:
    return TaskOut(
        id=row["id"],
        tenantId=row["tenant_id"],
        zoneId=row["zone_id"],
        reportedByUserId=row.get("reported_by_user_id"),
        assignedToUserId=row.get("assigned_to_user_id"),
        status=row["status"],
        anomalyDetected=row.get("anomaly_detected"),
        aiConfidenceScore=float(row["ai_confidence_score"])
        if row.get("ai_confidence_score") is not None
        else None,
        createdAt=row["created_at"],
        acceptedAt=row.get("accepted_at"),
        completedAt=row.get("completed_at"),
        dwellTimeSeconds=row.get("dwell_time_seconds"),
        resolutionTimeSeconds=row.get("resolution_time_seconds"),
    )


async def enrich_before_photo(
    settings: Settings, file_url: str | None
) -> tuple[str | None, str | None]:
    if not file_url:
        return None, None
    key = extract_object_key_from_file_url(file_url, settings.r2_bucket_name)
    if not key:
        return file_url, None
    try:
        signed = await create_presigned_get(settings=settings, object_key=key)
        return signed, key
    except Exception:
        return file_url, key


@router.get("/presigned-url", response_model=PresignedUpload)
async def get_presigned_url(
    request: Request,
    contentType: str = Query(default="image/jpeg", alias="contentType"),
    mediaType: MediaType = Query(default="BEFORE", alias="mediaType"),
    contentLength: int = Query(..., alias="contentLength", ge=1),
    auth: AuthContext = Depends(get_auth_context),
    _: None = Depends(enforce_upload_rate_limit),
    settings: Settings = Depends(get_settings),
) -> PresignedUpload:
    assert_upload_content_length(contentLength)
    api_base = str(request.base_url).rstrip("/")
    return await create_presigned_upload(
        settings=settings,
        tenant_id=str(auth.tenant_id),
        content_type=contentType,
        media_type=mediaType,
        api_base_url=api_base,
        content_length=contentLength,
    )


@router.put("/r2-upload/{object_key:path}")
async def proxy_r2_upload(
    object_key: str,
    request: Request,
    auth: AuthContext = Depends(get_auth_context),
    settings: Settings = Depends(get_settings),
) -> JSONResponse:
    assert_tenant_owns_object_key(str(auth.tenant_id), object_key)
    body = await request.body()
    content_type = request.headers.get("content-type", "image/jpeg").split(";")[0].strip()
    await put_object_bytes(
        settings=settings,
        object_key=object_key,
        body=body,
        content_type=content_type or "image/jpeg",
    )
    return JSONResponse({"ok": True, "objectKey": object_key, "bytes": len(body)})


@router.get("/queue", response_model=list[QueueTaskOut])
async def get_cleaner_queue(
    auth: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> list[QueueTaskOut]:
    """
    Active cleaner queue for the authenticated tenant.
    Priority: CRITICAL → HIGH → STANDARD(MEDIUM) → LOW, then FIFO by created_at.
    Excludes COMPLETED and CANCELLED (rejected).
    """
    if not auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Cleaner user record required to view the queue",
        )

    result = await session.execute(
        text(
            f"""
            SELECT
              t.id,
              t.tenant_id,
              t.zone_id,
              t.status::text AS status,
              t.anomaly_detected::text AS anomaly_detected,
              t.created_at,
              t.accepted_at,
              t.assigned_to_user_id,
              z.building_name,
              z.floor_level,
              z.room_identifier,
              z.risk_level::text AS risk_level,
              (
                SELECT tm.file_url
                FROM task_media tm
                WHERE tm.task_id = t.id AND tm.media_type = 'BEFORE'
                ORDER BY tm.captured_at ASC
                LIMIT 1
              ) AS before_file_url
            FROM tasks t
            JOIN zones z ON z.id = t.zone_id
            WHERE t.status::text NOT IN ('COMPLETED', 'CANCELLED')
              AND (
                t.status::text = 'OPEN'
                OR t.assigned_to_user_id = CAST(:user_id AS uuid)
              )
            ORDER BY {RISK_PRIORITY_SQL} ASC, t.created_at ASC
            """
        ),
        {"user_id": str(auth.user_id)},
    )

    items: list[QueueTaskOut] = []
    for row in result.mappings().all():
        before_url, before_key = await enrich_before_photo(settings, row["before_file_url"])
        risk = row["risk_level"]
        items.append(
            QueueTaskOut(
                id=row["id"],
                tenantId=row["tenant_id"],
                zoneId=row["zone_id"],
                status=row["status"],
                lifecycle=lifecycle_from_status(row["status"]),  # type: ignore[arg-type]
                anomalyDetected=row["anomaly_detected"],
                createdAt=row["created_at"],
                acceptedAt=row["accepted_at"],
                assignedToUserId=row["assigned_to_user_id"],
                buildingName=row["building_name"],
                floorLevel=row["floor_level"],
                roomIdentifier=row["room_identifier"],
                riskLevel=risk,
                priorityLabel=priority_label(risk),  # type: ignore[arg-type]
                beforePhotoUrl=before_url,
                beforePhotoObjectKey=before_key,
            )
        )
    return items


@router.post("/{task_id}/accept", response_model=TaskOut)
async def accept_task(
    task_id: UUID,
    auth: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db_session),
) -> TaskOut:
    """PENDING(OPEN) → ACCEPTED(ASSIGNED), locked to this cleaner."""
    if not auth.user_id:
        raise HTTPException(status_code=403, detail="Cleaner user record required to accept tasks")

    result = await session.execute(
        text(
            """
            UPDATE tasks
            SET
              status = 'ASSIGNED',
              assigned_to_user_id = :user_id,
              accepted_at = NOW()
            WHERE id = :task_id
              AND status = 'OPEN'
              AND assigned_to_user_id IS NULL
            RETURNING
              id, tenant_id, zone_id, reported_by_user_id, assigned_to_user_id,
              status::text, anomaly_detected::text, ai_confidence_score,
              created_at, accepted_at, completed_at,
              dwell_time_seconds, resolution_time_seconds
            """
        ),
        {"task_id": str(task_id), "user_id": str(auth.user_id)},
    )
    row = result.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Task is not available to accept (already taken or missing)",
        )
    return row_to_task_out(row)


@router.post("/{task_id}/start", response_model=TaskOut)
async def start_task(
    task_id: UUID,
    auth: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db_session),
) -> TaskOut:
    """ACCEPTED(ASSIGNED) → IN_PROGRESS (dwell timer running)."""
    if not auth.user_id:
        raise HTTPException(status_code=403, detail="Cleaner user record required")

    result = await session.execute(
        text(
            """
            UPDATE tasks
            SET status = 'IN_PROGRESS'
            WHERE id = :task_id
              AND status IN ('ASSIGNED', 'IN_PROGRESS')
              AND assigned_to_user_id = :user_id
            RETURNING
              id, tenant_id, zone_id, reported_by_user_id, assigned_to_user_id,
              status::text, anomaly_detected::text, ai_confidence_score,
              created_at, accepted_at, completed_at,
              dwell_time_seconds, resolution_time_seconds
            """
        ),
        {"task_id": str(task_id), "user_id": str(auth.user_id)},
    )
    row = result.mappings().first()
    if not row:
        raise HTTPException(status_code=409, detail="Task cannot be started")
    return row_to_task_out(row)


@router.post("/{task_id}/complete", response_model=TaskOut)
async def complete_task(
    task_id: UUID,
    body: TaskCompleteRequest,
    auth: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db_session),
) -> TaskOut:
    """
    IN_PROGRESS/ASSIGNED → COMPLETED with compulsory AFTER photo.
    Computes resolution_time_seconds and dwell_time_seconds.
    """
    if not auth.user_id:
        raise HTTPException(status_code=403, detail="Cleaner user record required")

    assert_tenant_owns_object_key(str(auth.tenant_id), body.afterMediaObjectKey)
    assert_tenant_owns_file_url(str(auth.tenant_id), body.afterMediaFileUrl)

    current = await session.execute(
        text(
            """
            SELECT id, created_at, accepted_at, status::text AS status, assigned_to_user_id
            FROM tasks
            WHERE id = :task_id
            LIMIT 1
            """
        ),
        {"task_id": str(task_id)},
    )
    existing = current.mappings().first()
    if not existing:
        raise HTTPException(status_code=404, detail="Task not found")
    if existing["assigned_to_user_id"] != auth.user_id:
        raise HTTPException(status_code=403, detail="Task is not assigned to you")
    if existing["status"] not in ("ASSIGNED", "IN_PROGRESS", "AWAITING_DWELL"):
        raise HTTPException(status_code=409, detail="Task is not in a completable state")

    now = datetime.now(timezone.utc)
    created_at = existing["created_at"]
    accepted_at = existing["accepted_at"] or created_at
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    if accepted_at.tzinfo is None:
        accepted_at = accepted_at.replace(tzinfo=timezone.utc)

    resolution = max(0, int((now - created_at).total_seconds()))
    dwell = (
        body.dwellTimeSeconds
        if body.dwellTimeSeconds is not None
        else max(0, int((now - accepted_at).total_seconds()))
    )

    await session.execute(
        text(
            """
            INSERT INTO task_media (
              id, tenant_id, task_id, media_type, file_url, captured_by_user_id
            )
            VALUES (
              :id, :tenant_id, :task_id, 'AFTER', :file_url, :captured_by
            )
            """
        ),
        {
            "id": str(uuid4()),
            "tenant_id": str(auth.tenant_id),
            "task_id": str(task_id),
            "file_url": body.afterMediaFileUrl,
            "captured_by": str(auth.user_id),
        },
    )

    result = await session.execute(
        text(
            """
            UPDATE tasks
            SET
              status = 'COMPLETED',
              completed_at = NOW(),
              dwell_time_seconds = :dwell,
              resolution_time_seconds = :resolution
            WHERE id = :task_id
            RETURNING
              id, tenant_id, zone_id, reported_by_user_id, assigned_to_user_id,
              status::text, anomaly_detected::text, ai_confidence_score,
              created_at, accepted_at, completed_at,
              dwell_time_seconds, resolution_time_seconds
            """
        ),
        {
            "task_id": str(task_id),
            "dwell": dwell,
            "resolution": resolution,
        },
    )
    row = result.mappings().one()
    return row_to_task_out(row)


@router.post("", response_model=TaskCreateResponse, status_code=status.HTTP_201_CREATED)
async def create_task(
    body: TaskCreate,
    auth: AuthContext = Depends(get_auth_context),
    _: None = Depends(enforce_upload_rate_limit),
    session: AsyncSession = Depends(get_db_session),
) -> TaskCreateResponse:
    assert_tenant_owns_object_key(str(auth.tenant_id), body.beforeMediaObjectKey)
    assert_tenant_owns_file_url(str(auth.tenant_id), body.beforeMediaFileUrl)

    zone = await session.execute(
        text("SELECT id FROM zones WHERE id = :zone_id LIMIT 1"),
        {"zone_id": str(body.zoneId)},
    )
    if zone.first() is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Zone not found")

    task_id = uuid4()
    result = await session.execute(
        text(
            """
            INSERT INTO tasks (
              id, tenant_id, zone_id, reported_by_user_id, status,
              anomaly_detected, ai_confidence_score
            )
            VALUES (
              :id, :tenant_id, :zone_id, :reported_by,
              'OPEN', CAST(:anomaly AS anomaly_type), :confidence
            )
            RETURNING
              id, tenant_id, zone_id, reported_by_user_id, assigned_to_user_id,
              status::text, anomaly_detected::text, ai_confidence_score,
              created_at, accepted_at, completed_at,
              dwell_time_seconds, resolution_time_seconds
            """
        ),
        {
            "id": str(task_id),
            "tenant_id": str(auth.tenant_id),
            "zone_id": str(body.zoneId),
            "reported_by": str(auth.user_id) if auth.user_id else None,
            "anomaly": body.anomalyDetected,
            "confidence": body.aiConfidenceScore,
        },
    )
    row = result.mappings().one()

    await session.execute(
        text(
            """
            INSERT INTO task_media (
              id, tenant_id, task_id, media_type, file_url, captured_by_user_id
            )
            VALUES (
              :id, :tenant_id, :task_id, 'BEFORE', :file_url, :captured_by
            )
            """
        ),
        {
            "id": str(uuid4()),
            "tenant_id": str(auth.tenant_id),
            "task_id": str(task_id),
            "file_url": body.beforeMediaFileUrl,
            "captured_by": str(auth.user_id) if auth.user_id else None,
        },
    )

    return TaskCreateResponse(task=row_to_task_out(row))
