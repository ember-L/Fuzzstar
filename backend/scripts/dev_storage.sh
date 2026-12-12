#!/usr/bin/env bash
# 本地开发用 S3 兼容存储：启动 moto、建桶并开启版本控制。
# 用法：./scripts/dev_storage.sh        （PYTHON 可指定解释器）
# 需要先安装：python -m pip install 'moto[server]'
set -euo pipefail
cd "$(dirname "$0")/.."

PY="${PYTHON:-python3}"
ENDPOINT="${MEDIA_DEV_ENDPOINT:-http://127.0.0.1:9000}"
LOG="${MEDIA_DEV_LOG:-../output/tmp/moto.log}"

if ! "$PY" -c 'import moto' 2>/dev/null; then
  echo "缺少 moto：$PY -m pip install 'moto[server]'" >&2
  exit 1
fi

if curl -fsS -o /dev/null --max-time 2 "$ENDPOINT" 2>/dev/null; then
  echo "存储已在运行：$ENDPOINT"
else
  mkdir -p "$(dirname "$LOG")"
  nohup "$PY" -m moto.server -H 127.0.0.1 -p 9000 >"$LOG" 2>&1 &
  for _ in $(seq 1 60); do
    if curl -fsS -o /dev/null --max-time 1 "$ENDPOINT" 2>/dev/null; then break; fi
    sleep 0.2
  done
  if ! curl -fsS -o /dev/null --max-time 1 "$ENDPOINT" 2>/dev/null; then
    echo "启动失败，日志：$LOG" >&2
    exit 1
  fi
  echo "已启动：${ENDPOINT}（日志 ${LOG}）"
fi

PYTHONPATH="${PYTHONPATH:-}" "$PY" -m scripts.dev_media_setup
