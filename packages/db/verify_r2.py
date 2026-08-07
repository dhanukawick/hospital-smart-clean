"""Smoke-test R2 credentials: list bucket + generate a presigned PUT URL."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
from uuid import uuid4

import aioboto3
from botocore.config import Config
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "apps" / "api" / ".env", override=True)


async def main() -> None:
    account = os.environ["R2_ACCOUNT_ID"]
    endpoint = os.environ.get("R2_ENDPOINT") or f"https://{account}.r2.cloudflarestorage.com"
    bucket = os.environ["R2_BUCKET_NAME"]
    key = f"tenants/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/proofs/BEFORE/{uuid4()}.jpg"

    session = aioboto3.Session()
    async with session.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
        config=Config(signature_version="s3v4"),
    ) as s3:
        listed = await s3.list_objects_v2(Bucket=bucket, MaxKeys=1)
        print(f"BUCKET_OK={bucket} key_count_hint={listed.get('KeyCount', 0)}")
        url = await s3.generate_presigned_url(
            ClientMethod="put_object",
            Params={"Bucket": bucket, "Key": key, "ContentType": "image/jpeg"},
            ExpiresIn=300,
        )
        print(f"PRESIGN_OK prefix={url[:80]}...")
        print(f"OBJECT_KEY={key}")


if __name__ == "__main__":
    asyncio.run(main())
