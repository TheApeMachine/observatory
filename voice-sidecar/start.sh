#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_PY="${SCRIPT_DIR}/.venv/bin/python"

if [[ ! -x "${VENV_PY}" ]]; then
  echo "[voice-sidecar] Creating Python 3.12 virtualenv via uv..."
  uv venv --python 3.12 "${SCRIPT_DIR}/.venv"
  uv pip install --python "${VENV_PY}" -r "${SCRIPT_DIR}/requirements.txt"
fi

export VOICE_HOST="${VOICE_HOST:-127.0.0.1}"
export VOICE_PORT="${VOICE_PORT:-8765}"
export ASR_BACKEND="${ASR_BACKEND:-auto}"
export ASR_MODEL="${ASR_MODEL:-mlx-community/parakeet-tdt-0.6b-v3}"
export MASTER_TTS_BACKEND="${MASTER_TTS_BACKEND:-qwen3}"
export MASTER_TTS_MODEL="${MASTER_TTS_MODEL:-mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit}"
export MASTER_TTS_VOICE="${MASTER_TTS_VOICE:-Vivian}"
export MASTER_TTS_INSTRUCT="${MASTER_TTS_INSTRUCT:-Warm, calm, perceptive, natural conversational cadence.}"
export KOKORO_HF_REPO="${KOKORO_HF_REPO:-mlx-community/Kokoro-82M-bf16}"

exec "${VENV_PY}" "${SCRIPT_DIR}/server.py" "$@"
