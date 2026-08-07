from dataclasses import dataclass
from uuid import UUID

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.db.session import get_db_session

security = HTTPBearer(auto_error=False)


@dataclass
class AuthContext:
    email: str
    domain: str
    tenant_id: UUID
    user_id: UUID | None
    full_name: str | None
    role: str | None


def parse_mock_bearer(token: str) -> str:
    """
    Mock WorkOS bearer format for local/dev:
      Authorization: Bearer mock:<email>
    Example: Bearer mock:nurse@demo-hospital.com
    """
    if token.startswith("mock:"):
        email = token.removeprefix("mock:").strip().lower()
        if "@" not in email:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid mock token; expected mock:<email>",
            )
        return email
    # Also accept raw email for convenience in early scaffolding
    if "@" in token and " " not in token:
        return token.strip().lower()
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Unsupported bearer token. Use mock:<email> while AUTH_MODE=mock.",
    )


async def resolve_tenant_by_domain(session: AsyncSession, domain: str) -> UUID:
    result = await session.execute(
        text("SELECT id FROM tenants WHERE corporate_domain = :domain LIMIT 1"),
        {"domain": domain},
    )
    row = result.first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"No tenant mapped for domain '{domain}'",
        )
    return row[0]


async def resolve_user(
    session: AsyncSession, tenant_id: UUID, email: str
) -> tuple[UUID | None, str | None, str | None]:
    result = await session.execute(
        text(
            """
            SELECT id, full_name, role::text
            FROM users
            WHERE tenant_id = :tenant_id AND lower(email) = :email AND is_active = TRUE
            LIMIT 1
            """
        ),
        {"tenant_id": str(tenant_id), "email": email},
    )
    row = result.first()
    if not row:
        return None, None, None
    return row[0], row[1], row[2]


async def get_auth_context(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if settings.auth_mode != "mock":
        # Sprint 2+: validate real WorkOS access token / session JWT here.
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Real WorkOS validation not enabled; set AUTH_MODE=mock for Increment 1.",
        )

    email = parse_mock_bearer(credentials.credentials)
    domain = email.split("@", 1)[1]

    # Domain→tenant lookup happens WITHOUT RLS tenant GUC (tenants table is global).
    tenant_id = await resolve_tenant_by_domain(session, domain)

    # Activate RLS for the remainder of this transaction/request.
    await session.execute(
        text("SELECT set_config('app.current_tenant_id', :tid, true)"),
        {"tid": str(tenant_id)},
    )

    user_id, full_name, role = await resolve_user(session, tenant_id, email)
    return AuthContext(
        email=email,
        domain=domain,
        tenant_id=tenant_id,
        user_id=user_id,
        full_name=full_name,
        role=role,
    )
