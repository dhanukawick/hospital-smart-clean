from __future__ import annotations

from uuid import uuid4

import aioboto3
from botocore.config import Config
from fastapi import HTTPException, status

from app.core.config import Settings
from app.core.upload_limits import (
    UPLOAD_MAX_BYTES,
    UPLOAD_MIN_BYTES,
    assert_upload_content_length,
)
from app.schemas import PresignedUpload

PRESIGN_TTL_SECONDS = 300  # 5 minutes


def _s3_config() -> Config:
    """
    R2 is S3-compatible but does not accept AWS SDK default integrity checksums
    introduced in botocore/boto3 >= 1.36 (causes opaque PutObject 500s).
    Match Cloudflare's boto3 guidance (no forced path-style addressing).
    """
    return Config(
        signature_version="s3v4",
        request_checksum_calculation="when_required",
        response_checksum_validation="when_required",
    )


def _clean(value: str) -> str:
    """Strip whitespace/quotes often introduced when pasting into Railway."""
    return (value or "").strip().strip('"').strip("'")


def _endpoint(settings: Settings) -> str:
    endpoint = _clean(settings.r2_endpoint)
    account_id = _clean(settings.r2_account_id)
    if endpoint:
        # Reject mistaken values like https://...r2.cloudflarestorage.com/bucket
        endpoint = endpoint.rstrip("/")
        if endpoint.endswith("/" + _clean(settings.r2_bucket_name)):
            endpoint = endpoint[: -(len(_clean(settings.r2_bucket_name)) + 1)]
        return endpoint
    if account_id:
        return f"https://{account_id}.r2.cloudflarestorage.com"
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="R2_ENDPOINT or R2_ACCOUNT_ID must be configured",
    )


def _assert_r2_credentials(settings: Settings) -> None:
    if not _clean(settings.r2_access_key_id) or not _clean(settings.r2_secret_access_key):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="R2 credentials missing (R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY)",
        )


def build_object_key(*, tenant_id: str, media_type: str, content_type: str) -> str:
    """Tenant-scoped, unguessable object key (UUID filename)."""
    ext = "jpg"
    if "png" in content_type:
        ext = "png"
    elif "webp" in content_type:
        ext = "webp"
    media = media_type.upper()
    return f"tenants/{tenant_id}/proofs/{media}/{uuid4()}.{ext}"


def public_file_url(settings: Settings, object_key: str) -> str:
    base = (settings.r2_public_base_url or "").rstrip("/")
    if base:
        return f"{base}/{object_key}"
    # Canonical reference when no public CDN domain is configured yet
    endpoint = _endpoint(settings)
    return f"{endpoint}/{settings.r2_bucket_name}/{object_key}"


def assert_tenant_owns_object_key(tenant_id: str, object_key: str) -> None:
    prefix = f"tenants/{tenant_id}/"
    if not object_key.startswith(prefix):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Media object key is not scoped to the authenticated tenant",
        )


def assert_tenant_owns_file_url(tenant_id: str, file_url: str) -> None:
    """Reject cross-tenant URL injection on task create."""
    marker = f"tenants/{tenant_id}/"
    if marker not in file_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Media file URL is not scoped to the authenticated tenant",
        )


def extract_object_key_from_file_url(file_url: str, bucket: str) -> str | None:
    """Best-effort parse of tenants/... key from a stored file URL."""
    marker = "tenants/"
    idx = file_url.find(marker)
    if idx >= 0:
        return file_url[idx:].split("?")[0]
    prefix = f"/{bucket}/"
    if prefix in file_url:
        return file_url.split(prefix, 1)[1].split("?")[0]
    return None


async def create_presigned_get(
    *,
    settings: Settings,
    object_key: str,
    expires_in: int = 900,
) -> str:
    """Temporary signed GET so cleaners can view private R2 proofs in <img>."""
    if settings.use_mock_r2:
        return f"http://127.0.0.1:{settings.api_port}/uploads/files/{object_key}"

    _assert_r2_credentials(settings)
    endpoint = _endpoint(settings)
    session = aioboto3.Session()
    async with session.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=_clean(settings.r2_access_key_id),
        aws_secret_access_key=_clean(settings.r2_secret_access_key),
        region_name="auto",
        config=_s3_config(),
    ) as s3:
        return await s3.generate_presigned_url(
            ClientMethod="get_object",
            Params={"Bucket": _clean(settings.r2_bucket_name), "Key": object_key},
            ExpiresIn=expires_in,
        )


async def put_object_bytes(
    *,
    settings: Settings,
    object_key: str,
    body: bytes,
    content_type: str,
) -> None:
    """Server-side PutObject into Cloudflare R2 (used by authenticated upload proxy)."""
    assert_upload_content_length(len(body))
    # Basic JPEG / PNG magic-byte guard against corrupt uploads
    is_jpeg = body[:2] == b"\xff\xd8"
    is_png = body[:8] == b"\x89PNG\r\n\x1a\n"
    if not (is_jpeg or is_png):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payload is not a valid JPEG/PNG image",
        )

    if settings.use_mock_r2:
        from pathlib import Path

        dest = Path("uploads") / object_key
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(body)
        return

    _assert_r2_credentials(settings)
    endpoint = _endpoint(settings)
    access_key = _clean(settings.r2_access_key_id)
    secret_key = _clean(settings.r2_secret_access_key)
    bucket = _clean(settings.r2_bucket_name) or "hospital-evs-proofs"
    session = aioboto3.Session()
    try:
        async with session.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            region_name="auto",
            config=_s3_config(),
        ) as s3:
            await s3.put_object(
                Bucket=bucket,
                Key=object_key,
                Body=body,
                ContentType=content_type,
            )
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 — surface R2 failures as JSON 502
        msg = str(exc)
        if "SignatureDoesNotMatch" in msg:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=(
                    "R2 SignatureDoesNotMatch — Railway R2_ACCESS_KEY_ID / "
                    "R2_SECRET_ACCESS_KEY / R2_ENDPOINT do not match the Cloudflare token. "
                    "Re-paste them exactly (no quotes/spaces) and redeploy."
                ),
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"R2 upload failed: {exc.__class__.__name__}: {exc}",
        ) from exc


async def create_presigned_upload(
    *,
    settings: Settings,
    tenant_id: str,
    content_type: str,
    media_type: str = "BEFORE",
    api_base_url: str = "http://127.0.0.1:8000",
    content_length: int | None = None,
) -> PresignedUpload:
    """
    Allocate a tenant-scoped object key and return an upload URL.

    By default (`R2_BROWSER_DIRECT_UPLOAD=false`) the upload URL points at our
    authenticated API proxy, which streams bytes into R2 — this avoids browser↔R2
    CORS failures (common cause of "Failed to fetch" + corrupt objects).

    When `content_length` is provided it must fall within the hard 1KB–1.5MB cap.
    Direct browser→R2 mode uses a POST policy with `content-length-range`.
    """
    if content_length is not None:
        assert_upload_content_length(content_length)

    object_key = build_object_key(
        tenant_id=tenant_id, media_type=media_type, content_type=content_type
    )
    base = api_base_url.rstrip("/")
    # Only echo-safe request headers belong here. Size caps are exposed via
    # contentLengthMin/Max — do NOT put X-Upload-* here or browsers CORS-fail the PUT.
    length_headers = {
        "Content-Type": content_type,
    }

    if settings.use_mock_r2:
        file_url = (
            f"{settings.r2_public_base_url.rstrip('/')}/{object_key}"
            if settings.r2_public_base_url
            else f"{base}/uploads/files/{object_key}"
        )
        return PresignedUpload(
            uploadUrl=f"{base}/uploads/mock/{object_key}",
            fileUrl=file_url,
            objectKey=object_key,
            headers=length_headers,
            expiresInSeconds=PRESIGN_TTL_SECONDS,
            method="PUT",
            contentLengthMin=UPLOAD_MIN_BYTES,
            contentLengthMax=UPLOAD_MAX_BYTES,
        )

    _assert_r2_credentials(settings)
    file_url = public_file_url(settings, object_key)

    if not settings.r2_browser_direct_upload:
        return PresignedUpload(
            uploadUrl=f"{base}/tasks/r2-upload/{object_key}",
            fileUrl=file_url,
            objectKey=object_key,
            headers=length_headers,
            expiresInSeconds=PRESIGN_TTL_SECONDS,
            method="PUT",
            contentLengthMin=UPLOAD_MIN_BYTES,
            contentLengthMax=UPLOAD_MAX_BYTES,
        )

    endpoint = _endpoint(settings)
    session = aioboto3.Session()
    async with session.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=_clean(settings.r2_access_key_id),
        aws_secret_access_key=_clean(settings.r2_secret_access_key),
        region_name="auto",
        config=_s3_config(),
    ) as s3:
        # POST policy is required to enforce content-length-range on the object store.
        post = await s3.generate_presigned_post(
            Bucket=_clean(settings.r2_bucket_name),
            Key=object_key,
            Fields={"Content-Type": content_type},
            Conditions=[
                {"Content-Type": content_type},
                ["content-length-range", UPLOAD_MIN_BYTES, UPLOAD_MAX_BYTES],
            ],
            ExpiresIn=PRESIGN_TTL_SECONDS,
        )

    fields = {str(k): str(v) for k, v in (post.get("fields") or {}).items()}
    return PresignedUpload(
        uploadUrl=str(post["url"]),
        fileUrl=file_url,
        objectKey=object_key,
        headers=length_headers,
        expiresInSeconds=PRESIGN_TTL_SECONDS,
        method="POST",
        fields=fields,
        contentLengthMin=UPLOAD_MIN_BYTES,
        contentLengthMax=UPLOAD_MAX_BYTES,
    )
