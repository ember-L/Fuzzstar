"""Create and version the media bucket for local development.

Run after starting a local S3-compatible service (moto server or MinIO):

    python -m scripts.dev_media_setup

Reads MEDIA_S3_* straight from backend/.env (no app imports), so it can run in
the same throwaway interpreter that serves moto. Idempotent: an existing bucket
keeps its versioning state.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import boto3
from botocore.exceptions import BotoCoreError, ClientError

ENV_FILE = Path(__file__).resolve().parents[1] / '.env'
KEYS = ('MEDIA_S3_ENDPOINT', 'MEDIA_S3_BUCKET', 'MEDIA_S3_ACCESS_KEY',
        'MEDIA_S3_SECRET_KEY', 'MEDIA_S3_REGION')


def read_env() -> dict[str, str]:
    values: dict[str, str] = {}
    if ENV_FILE.exists():
        for raw in ENV_FILE.read_text(encoding='utf-8').splitlines():
            line = raw.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            name, _, value = line.partition('=')
            values[name.strip()] = value.strip().strip('"').strip("'")
    for key in KEYS:
        if os.environ.get(key):
            values[key] = os.environ[key]
    return values


def main() -> int:
    env = read_env()
    bucket = env.get('MEDIA_S3_BUCKET', '')
    required = [env.get(k, '') for k in ('MEDIA_S3_ENDPOINT', 'MEDIA_S3_BUCKET',
                                         'MEDIA_S3_ACCESS_KEY', 'MEDIA_S3_SECRET_KEY')]
    if not all(required):
        print('MEDIA_S3_* is not configured; nothing to set up.', file=sys.stderr)
        return 1
    client = boto3.client(
        's3',
        endpoint_url=env['MEDIA_S3_ENDPOINT'],
        aws_access_key_id=env['MEDIA_S3_ACCESS_KEY'],
        aws_secret_access_key=env['MEDIA_S3_SECRET_KEY'],
        region_name=env.get('MEDIA_S3_REGION') or 'us-east-1',
    )
    try:
        client.create_bucket(Bucket=bucket)
        print(f'created bucket {bucket}')
    except ClientError as exc:
        code = exc.response.get('Error', {}).get('Code', '')
        if code not in ('BucketAlreadyOwnedByYou', 'BucketAlreadyExists'):
            print(f'create_bucket failed: {code or exc}', file=sys.stderr)
            return 1
        print(f'bucket {bucket} already exists')
    try:
        client.put_bucket_versioning(Bucket=bucket,
                                     VersioningConfiguration={'Status': 'Enabled'})
        versioning = client.get_bucket_versioning(Bucket=bucket)
    except (BotoCoreError, ClientError) as exc:
        print(f'versioning setup failed: {exc}', file=sys.stderr)
        return 1
    state = versioning.get('Status')
    print(f'versioning: {state}')
    return 0 if state == 'Enabled' else 1


if __name__ == '__main__':
    raise SystemExit(main())
