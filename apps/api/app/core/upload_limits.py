"""Hard caps for proof-photo uploads (interim storage-abuse shield)."""

from fastapi import HTTPException, status

# 1 KB … 1.5 MB
UPLOAD_MIN_BYTES = 1024
UPLOAD_MAX_BYTES = 1_572_864


def assert_upload_content_length(content_length: int) -> None:
    if content_length < UPLOAD_MIN_BYTES or content_length > UPLOAD_MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Upload size must be between {UPLOAD_MIN_BYTES} and "
                f"{UPLOAD_MAX_BYTES} bytes (got {content_length})"
            ),
        )
