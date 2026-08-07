"""Lightweight in-memory sliding-window rate limiter (per-process)."""

from __future__ import annotations

import asyncio
import time
from collections import defaultdict

from fastapi import HTTPException, Request, status

# 3 upload-related actions per IP per 60 seconds
UPLOAD_RATE_MAX = 3
UPLOAD_RATE_WINDOW_SECONDS = 60.0


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip() or "unknown"
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class SlidingWindowRateLimiter:
    def __init__(self, *, max_requests: int, window_seconds: float) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, list[float]] = defaultdict(list)
        self._lock = asyncio.Lock()

    async def hit(self, key: str) -> None:
        async with self._lock:
            now = time.monotonic()
            window_start = now - self.window_seconds
            recent = [t for t in self._hits[key] if t >= window_start]
            if len(recent) >= self.max_requests:
                self._hits[key] = recent
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"Rate limit exceeded: max {self.max_requests} uploads "
                        f"per {int(self.window_seconds)} seconds"
                    ),
                    headers={"Retry-After": str(int(self.window_seconds))},
                )
            recent.append(now)
            self._hits[key] = recent

    def reset(self) -> None:
        self._hits.clear()


upload_rate_limiter = SlidingWindowRateLimiter(
    max_requests=UPLOAD_RATE_MAX,
    window_seconds=UPLOAD_RATE_WINDOW_SECONDS,
)


async def enforce_upload_rate_limit(request: Request) -> None:
    await upload_rate_limiter.hit(client_ip(request))
