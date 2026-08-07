from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.workos import AuthContext, get_auth_context
from app.db.session import get_db_session
from app.schemas import ZoneOut

router = APIRouter(prefix="/zones", tags=["zones"])


@router.get("/by-qr/{code}", response_model=ZoneOut)
async def get_zone_by_qr(
    code: str,
    auth: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db_session),
) -> ZoneOut:
    """
    Resolve a location QR asset within the authenticated tenant (RLS enforced).
    """
    result = await session.execute(
        text(
            """
            SELECT
              id,
              tenant_id,
              building_name,
              floor_level,
              room_identifier,
              risk_level::text,
              qr_asset_code,
              baseline_photo_url
            FROM zones
            WHERE qr_asset_code = :code
            LIMIT 1
            """
        ),
        {"code": code},
    )
    row = result.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Zone not found for QR code '{code}'",
        )

    return ZoneOut(
        id=row["id"],
        tenantId=row["tenant_id"],
        buildingName=row["building_name"],
        floorLevel=row["floor_level"],
        roomIdentifier=row["room_identifier"],
        riskLevel=row["risk_level"],
        qrAssetCode=row["qr_asset_code"],
        baselinePhotoUrl=row["baseline_photo_url"],
    )
