"""Root FastAPI entrypoint for cloud deployments (e.g., Vercel Services)."""

from app.main import app

__all__ = ["app"]
