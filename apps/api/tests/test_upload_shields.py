"""Unit tests for interim upload size + rate-limit shields (no live DB/R2)."""

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.rate_limit import SlidingWindowRateLimiter, upload_rate_limiter
from app.core.upload_limits import (
    UPLOAD_MAX_BYTES,
    UPLOAD_MIN_BYTES,
    assert_upload_content_length,
)
from app.main import app


def test_content_length_accepts_bounds():
    assert_upload_content_length(UPLOAD_MIN_BYTES)
    assert_upload_content_length(UPLOAD_MAX_BYTES)
    assert_upload_content_length(50_000)


def test_content_length_rejects_too_small():
    with pytest.raises(HTTPException) as exc:
        assert_upload_content_length(UPLOAD_MIN_BYTES - 1)
    assert exc.value.status_code == 400


def test_content_length_rejects_too_large():
    with pytest.raises(HTTPException) as exc:
        assert_upload_content_length(UPLOAD_MAX_BYTES + 1)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_rate_limiter_trips_after_three_hits():
    limiter = SlidingWindowRateLimiter(max_requests=3, window_seconds=60)
    await limiter.hit("1.2.3.4")
    await limiter.hit("1.2.3.4")
    await limiter.hit("1.2.3.4")
    with pytest.raises(HTTPException) as exc:
        await limiter.hit("1.2.3.4")
    assert exc.value.status_code == 429


@pytest.mark.asyncio
async def test_rate_limiter_is_per_key():
    limiter = SlidingWindowRateLimiter(max_requests=1, window_seconds=60)
    await limiter.hit("a")
    await limiter.hit("b")
    with pytest.raises(HTTPException):
        await limiter.hit("a")


def test_presigned_url_still_requires_auth():
    upload_rate_limiter.reset()
    client = TestClient(app)
    res = client.get(
        "/tasks/presigned-url",
        params={"contentLength": 50_000},
    )
    assert res.status_code == 401
