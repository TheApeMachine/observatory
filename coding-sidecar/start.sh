#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

export CODING_HOST="${CODING_HOST:-127.0.0.1}"
export CODING_PORT="${CODING_PORT:-8766}"
export OBSERVATORY_REPO_ROOT="${OBSERVATORY_REPO_ROOT:-$REPO_ROOT}"

exec node "$SCRIPT_DIR/server.mjs" "$@"
