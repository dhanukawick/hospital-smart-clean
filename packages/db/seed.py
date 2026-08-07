"""
Apply demo seed SQL against DATABASE_URL_SYNC.

Usage: python packages/db/seed.py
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
SEED = Path(__file__).resolve().parent / "migrations" / "004_seed.sql"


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
    try:
        with conn.cursor() as cur:
            cur.execute(SEED.read_text(encoding="utf-8"))
        conn.commit()
        print("Seed applied: Demo Regional Medical Center (demo-hospital.com)")
        print("Sample QR codes: QR-ER-01, QR-ICU-04, QR-MS-214, QR-LOBBY-A")
        print("Sample staff: nurse@demo-hospital.com")
    finally:
        conn.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Seed failed: {exc}", file=sys.stderr)
        raise
