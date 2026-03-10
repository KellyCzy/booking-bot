#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [[ -z "${TOCK_FIRST_NAME:-}" || -z "${TOCK_LAST_NAME:-}" || -z "${TOCK_EMAIL:-}" || -z "${TOCK_PHONE:-}" ]]; then
  echo "Please export TOCK_FIRST_NAME TOCK_LAST_NAME TOCK_EMAIL TOCK_PHONE first."
  exit 1
fi

echo "Starting 2026-03-24 bot..."
BOT_CONFIG=./config.tock.2026-03-24.json npm run start > bot-2026-03-24.log 2>&1 &
PID1=$!

echo "Starting 2026-03-25 bot..."
BOT_CONFIG=./config.tock.2026-03-25.json npm run start > bot-2026-03-25.log 2>&1 &
PID2=$!

echo "Running. PIDs: $PID1 $PID2"
echo "Logs: bot-2026-03-24.log / bot-2026-03-25.log"
echo "To stop: kill $PID1 $PID2"

wait
