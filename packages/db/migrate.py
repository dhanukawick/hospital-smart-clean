"""
Apply ordered SQL migrations against DATABASE_URL_SYNC (Neon or local).

Usage (from repo root, with apps/api venv Python on PATH or via pnpm script):
  python packages/db/migrate.py
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:
    load_dotenv = None  # type: ignore

import psycopg2


ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = Path(__file__).resolve().parent / "migrations"


def connection_string() -> str:
    if load_dotenv:
        load_dotenv(ROOT / ".env")
    raw = os.environ.get("DATABASE_URL_SYNC") or os.environ.get("DATABASE_URL")
    if not raw:
        raise SystemExit("DATABASE_URL_SYNC (or DATABASE_URL) is required")
    return (
        raw.replace("postgresql+asyncpg://", "postgresql://")
        .replace("ssl=require", "sslmode=require")
    )


def main() -> None:
    dsn = connection_string()
    print("Connecting…")
    conn = psycopg2.connect(dsn, connect_timeout=30)
    conn.autocommit = False
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                  filename TEXT PRIMARY KEY,
                  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            conn.commit()

            files = sorted(p.name for p in MIGRATIONS.glob("*.sql"))
            for name in files:
                cur.execute(
                    "SELECT 1 FROM schema_migrations WHERE filename = %s", (name,)
                )
                if cur.fetchone():
                    print(f"skip  {name}")
                    continue

                sql = (MIGRATIONS / name).read_text(encoding="utf-8")
                try:
                    cur.execute(sql)
                    cur.execute(
                        "INSERT INTO schema_migrations (filename) VALUES (%s)", (name,)
                    )
                    conn.commit()
                    print(f"apply {name}")
                except Exception:
                    conn.rollback()
                    raise

        print("Migrations complete.")
    finally:
        conn.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Migrate failed: {exc}", file=sys.stderr)
        raise
