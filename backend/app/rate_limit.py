"""Simple in-memory per-IP rate limiter to protect the shared free AI quota.

Note: In-memory limits reset on server restart and do not share state across
multiple serverless instances. When scaling beyond a single instance, switch
this check to a free distributed store such as Upstash Redis (free tier).
"""

from collections import defaultdict, deque
import math
import time

from fastapi import HTTPException, Request, status


class InMemoryRateLimiter:
    """Sliding-window rate limiter keyed by client IP address."""

    MAX_TRACKED_IPS = 2000

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._requests_by_ip: dict[str, deque[float]] = defaultdict(deque)

    def _prune_stale_ips(self, cutoff: float) -> None:
        """Remove inactive IP buckets so spoofed headers cannot exhaust memory."""
        stale = [
            ip
            for ip, q in self._requests_by_ip.items()
            if not q or q[-1] <= cutoff
        ]
        for ip in stale:
            del self._requests_by_ip[ip]

    def check(self, client_ip: str) -> tuple[bool, int]:
        """Record a request if under the limit; otherwise return (False, retry_after_sec)."""
        now = time.monotonic()
        cutoff = now - self.window_seconds

        if len(self._requests_by_ip) >= self.MAX_TRACKED_IPS:
            self._prune_stale_ips(cutoff)

        timestamps = self._requests_by_ip[client_ip]

        # Drop timestamps older than the sliding window.
        while timestamps and timestamps[0] <= cutoff:
            timestamps.popleft()

        if len(timestamps) >= self.max_requests:
            retry_after = max(1, math.ceil(timestamps[0] + self.window_seconds - now))
            return False, retry_after

        timestamps.append(now)
        return True, 0

    def reset(self) -> None:
        """Clear recorded request timestamps (useful in unit tests)."""
        self._requests_by_ip.clear()


def get_client_ip(request: Request) -> str:
    """Extract the caller's IP address, respecting proxy headers when deployed."""
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def enforce_rate_limit(request: Request, limiter: InMemoryRateLimiter) -> None:
    """Raise a friendly HTTP 429 error if the client IP exceeded the rate limit."""
    client_ip = get_client_ip(request)
    allowed, retry_after = limiter.check(client_ip)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"WhatsThat is busy right now — you reached the free limit of "
                f"{limiter.max_requests} requests per {limiter.window_seconds} seconds. "
                f"Please wait {retry_after} seconds and try again."
            ),
            headers={"Retry-After": str(retry_after)},
        )
