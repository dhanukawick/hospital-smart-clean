"""
One-shot: configure Cloudflare R2 bucket CORS for local browser PUTs.
Run: apps/api/.venv/Scripts/python.exe packages/db/configure_r2_cors.py
"""

from __future__ import annotations

import os
from pathlib import Path

import boto3
from botocore.config import Config
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "apps" / "api" / ".env", override=True)


def main() -> None:
    account = os.environ["R2_ACCOUNT_ID"]
    endpoint = os.environ.get("R2_ENDPOINT") or f"https://{account}.r2.cloudflarestorage.com"
    bucket = os.environ["R2_BUCKET_NAME"]

    client = boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
        config=Config(signature_version="s3v4"),
    )

    cors = {
        "CORSRules": [
            {
                "AllowedOrigins": [
                    "http://localhost:3000",
                    "http://127.0.0.1:3000",
                ],
                "AllowedMethods": ["GET", "PUT", "HEAD"],
                "AllowedHeaders": ["*"],
                "ExposeHeaders": ["ETag", "Content-Type"],
                "MaxAgeSeconds": 3600,
            }
        ]
    }
    client.put_bucket_cors(Bucket=bucket, CORSConfiguration=cors)
    print(f"CORS applied to bucket '{bucket}' for localhost:3000 PUT/GET/HEAD")


if __name__ == "__main__":
    main()
