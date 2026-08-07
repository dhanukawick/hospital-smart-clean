import asyncio
import os
from pathlib import Path

from dotenv import load_dotenv
import asyncpg

load_dotenv(Path(__file__).resolve().parents[2] / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / "api" / ".env", override=True)


async def main() -> None:
    url = os.environ["DATABASE_URL"].replace("postgresql+asyncpg://", "postgresql://")
    conn = await asyncpg.connect(url, timeout=30)
    tenant = await conn.fetchval(
        "SELECT name FROM tenants WHERE corporate_domain = $1",
        "demo-hospital.com",
    )
    zones = await conn.fetchval("SELECT count(*) FROM zones")
    qr = await conn.fetchval(
        "SELECT room_identifier FROM zones WHERE qr_asset_code = $1",
        "QR-ER-01",
    )
    print(f"TENANT={tenant}")
    print(f"ZONES={zones}")
    print(f"QR-ER-01={qr}")
    await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
