#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PORT="${CHAMELEON_STUDIO_PORT:-8765}"
echo "Starting Chameleon Studio at http://127.0.0.1:${PORT} ..."
(sleep 1 && open "http://127.0.0.1:${PORT}" >/dev/null 2>&1 || true) &
exec python3 studio/server.py --host 127.0.0.1 --port "$PORT"
