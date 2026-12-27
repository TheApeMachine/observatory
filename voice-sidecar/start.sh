#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="${SCRIPT_DIR}/.venv"
VENV_PY="${VENV_DIR}/bin/python"
REQ_FILE="${SCRIPT_DIR}/requirements.txt"
REQ_HASH_FILE="${VENV_DIR}/.req.sha256"

if [[ ! -x "${VENV_PY}" ]]; then
  echo "[voice-sidecar] Creating Python 3.12 virtualenv via uv..."
  uv venv --python 3.12 "${VENV_DIR}"
fi

REQ_HASH="$(shasum -a 256 "${REQ_FILE}" | awk '{print $1}')"
INSTALLED_HASH=""
if [[ -f "${REQ_HASH_FILE}" ]]; then
  INSTALLED_HASH="$(cat "${REQ_HASH_FILE}")"
fi

if [[ "${REQ_HASH}" != "${INSTALLED_HASH}" ]]; then
  echo "[voice-sidecar] Syncing Pipecat + Pocket TTS + faster-whisper dependencies..."
  uv pip install --python "${VENV_PY}" -r "${REQ_FILE}"
  echo "${REQ_HASH}" > "${REQ_HASH_FILE}"
fi

export VOICE_HOST="${VOICE_HOST:-127.0.0.1}"
export VOICE_PORT="${VOICE_PORT:-8765}"
export OBSERVATORY_VOICE_MODELS_DIR="${OBSERVATORY_VOICE_MODELS_DIR:-${HOME}/.cache/observatory-voice/models}"
export OBSERVATORY_VOICE_DEFAULT="${OBSERVATORY_VOICE_DEFAULT:-alba}"
export OBSERVATORY_VOICE_STT_THREADS="${OBSERVATORY_VOICE_STT_THREADS:-}"

exec "${VENV_PY}" "${SCRIPT_DIR}/server.py" "$@"
