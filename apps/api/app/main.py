from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import get_settings
from app.core.upload_limits import assert_upload_content_length
from app.routers import admin, health, tasks, zones

settings = get_settings()

app = FastAPI(
    title="Hospital EVS API",
    version="0.1.0",
    description="Multi-tenant Environmental Services API (Increment 1)",
)

# Browser origins allowed to call this API. Sourced from ALLOWED_ORIGINS
# (comma-separated). Empty / unknown origins are rejected by the CORS middleware.
_allowed = settings.cors_origin_list
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With"],
)

uploads_dir = Path("uploads")
uploads_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads/files", StaticFiles(directory=str(uploads_dir)), name="uploads")

app.include_router(health.router)
app.include_router(zones.router)
app.include_router(tasks.router)
app.include_router(admin.router)


@app.put("/uploads/mock/{object_path:path}")
async def mock_r2_upload(object_path: str, request: Request) -> JSONResponse:
    """Local stand-in for Cloudflare R2 PUT when USE_MOCK_R2=true."""
    body = await request.body()
    assert_upload_content_length(len(body))
    dest = uploads_dir / object_path
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(body)
    return JSONResponse({"ok": True, "path": object_path})
