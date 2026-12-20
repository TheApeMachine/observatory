#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_PY="${SCRIPT_DIR}/.venv/bin/python"

if [[ ! -x "${VENV_PY}" ]]; then
  echo "[voice-sidecar] Creating Python 3.12 virtualenv via uv..."
  uv venv --python 3.12 "${SCRIPT_DIR}/.venv"
  uv pip install --python "${VENV_PY}" -r "${SCRIPT_DIR}/requirements.txt"
fi

export MOSHI_QUANT="${MOSHI_QUANT:-8}"
export MOSHI_HF_REPO="${MOSHI_HF_REPO:-kyutai/moshiko-mlx-q8}"
export MOSHI_HOST="${MOSHI_HOST:-127.0.0.1}"
export MOSHI_PORT="${MOSHI_PORT:-8765}"

exec "${VENV_PY}" "${SCRIPT_DIR}/server.py" "$@"
