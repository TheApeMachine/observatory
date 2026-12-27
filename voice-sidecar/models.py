"""Pinned model manifest, atomic Hugging Face downloader, and Pocket TTS voice map.

All speech models run locally on CPU with zero GPU contention against local LLMs:
  - STT: Systran/faster-whisper-base.en (MIT, CTranslate2 INT8)
  - TTS: kyutai/pocket-tts-without-voice-cloning (CC-BY-4.0, English)
  - 15 Kyutai Pocket TTS voice embeddings (CC-BY-4.0 / CC0-1.0)
"""

from __future__ import annotations

import hashlib
import os
import threading
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

DEFAULT_MODELS_DIR = Path(
    os.environ.get(
        "OBSERVATORY_VOICE_MODELS_DIR",
        str(Path.home() / ".cache" / "observatory-voice" / "models"),
    )
)

DEFAULT_VOICE = os.environ.get("OBSERVATORY_VOICE_DEFAULT", "alba").strip().lower() or "alba"

STT_REPO = "Systran/faster-whisper-base.en"
STT_REV = "3d3d5dee26484f91867d81cb899cfcf72b96be6c"
STT_DIR = "stt/faster-whisper-base.en"

TTS_REPO = "kyutai/pocket-tts-without-voice-cloning"
TTS_BASE_REV = "d29db7978e464fb90cb3359ee0c69a273b9142cc"
TTS_VOICES_REV = "e041936c75475d350b405bc870bcf7c22da4e9e6"
TTS_DIR = "tts/pocket-tts-english"

POCKET_VOICES: tuple[str, ...] = (
    "alba",
    "anna",
    "azelma",
    "charles",
    "eponine",
    "eve",
    "fantine",
    "george",
    "jane",
    "javert",
    "marius",
    "mary",
    "michael",
    "paul",
    "vera",
)

STARTUP_VOICES: tuple[str, ...] = (
    "alba",
    "charles",
    "george",
    "eve",
    "jane",
    "michael",
)

ROLE_VOICES: dict[str, str] = {
    "os": "alba",
    "default": "alba",
    "biscuit": "charles",
    "graph-builder": "charles",
    "architect": "charles",
    "warden": "george",
    "warden-guard": "george",
    "alert": "eve",
    "critical": "eve",
    "seismic": "eve",
    "audio-output": "eve",
    "vesper": "jane",
    "pathfinder": "jane",
    "subagent": "jane",
    "sparky": "michael",
    "zeta": "michael",
    "kestrel": "michael",
    "paladin": "michael",
}

LEGACY_KOKORO_TO_POCKET: dict[str, str] = {
    "af_heart": "alba",
    "am_adam": "charles",
    "bm_george": "george",
    "bf_emma": "eve",
    "af_sky": "jane",
    "am_michael": "michael",
}

VOICE_ATTRIBUTIONS: dict[str, str] = {
    "alba": 'Voice "alba" from recordings by Alba MacKenna (kyutai/tts-voices, CC BY 4.0).',
    "anna": 'Voice "anna" from CSTR VCTK Corpus v0.92, speaker p228 (CC BY 4.0).',
    "azelma": 'Voice "azelma" from CSTR VCTK Corpus v0.92, speaker p303 (CC BY 4.0).',
    "charles": 'Voice "charles" from CSTR VCTK Corpus v0.92, speaker p254 (CC BY 4.0).',
    "eponine": 'Voice "eponine" from CSTR VCTK Corpus v0.92, speaker p262 (CC BY 4.0).',
    "eve": 'Voice "eve" from CSTR VCTK Corpus v0.92, speaker p361 (CC BY 4.0).',
    "fantine": 'Voice "fantine" from CSTR VCTK Corpus v0.92, speaker p244 (CC BY 4.0).',
    "george": 'Voice "george" from CSTR VCTK Corpus v0.92, speaker p315 (CC BY 4.0).',
    "jane": 'Voice "jane" from CSTR VCTK Corpus v0.92, speaker p339 (CC BY 4.0).',
    "javert": 'Voice "javert" from Unmute Voice Donation Project (CC0-1.0).',
    "marius": 'Voice "marius" from Unmute Voice Donation Project (CC0-1.0).',
    "mary": 'Voice "mary" from CSTR VCTK Corpus v0.92, speaker p333 (CC BY 4.0).',
    "michael": 'Voice "michael" from CSTR VCTK Corpus v0.92, speaker p360 (CC BY 4.0).',
    "paul": 'Voice "paul" from CSTR VCTK Corpus v0.92, speaker p259 (CC BY 4.0).',
    "vera": 'Voice "vera" from CSTR VCTK Corpus v0.92, speaker p229 (CC BY 4.0).',
}


@dataclass(frozen=True)
class ModelFile:
    rel_path: str
    url: str
    size: int
    sha256: str


STT_FILES: tuple[ModelFile, ...] = (
    ModelFile(
        f"{STT_DIR}/config.json",
        f"https://huggingface.co/{STT_REPO}/resolve/{STT_REV}/config.json",
        2227,
        "f3bc3821e9fc76a27bae538e11ae5b677dcdd352b4600429ce7951d398569aeb",
    ),
    ModelFile(
        f"{STT_DIR}/model.bin",
        f"https://huggingface.co/{STT_REPO}/resolve/{STT_REV}/model.bin",
        145216508,
        "2a166925539a16005f14ff328359f9b9adb9dc4fb631bb3b227526862e93e2ef",
    ),
    ModelFile(
        f"{STT_DIR}/tokenizer.json",
        f"https://huggingface.co/{STT_REPO}/resolve/{STT_REV}/tokenizer.json",
        2128466,
        "929c5252409436dce1b38a75d1abbcb5e132d170d8e324e4e04ed915fa2d22df",
    ),
    ModelFile(
        f"{STT_DIR}/vocabulary.txt",
        f"https://huggingface.co/{STT_REPO}/resolve/{STT_REV}/vocabulary.txt",
        422309,
        "ff77588746d3a2595d32ab5b69ffd7b95ce2441ac57533cb66fc3eb575a115cf",
    ),
)

TTS_BASE_FILES: tuple[ModelFile, ...] = (
    ModelFile(
        f"{TTS_DIR}/model.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_BASE_REV}/languages/english/model.safetensors",
        219029196,
        "be9c6b4876d3f30740a8225dfcaa2e43dc4aeb753c15272735bee16bbb4abb0a",
    ),
    ModelFile(
        f"{TTS_DIR}/tokenizer.model",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_BASE_REV}/languages/english/tokenizer.model",
        59339,
        "d461765ae179566678c93091c5fa6f2984c31bbe990bf1aa62d92c64d91bc3f6",
    ),
)

VOICE_FILES: dict[str, ModelFile] = {
    "alba": ModelFile(
        f"{TTS_DIR}/alba.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/alba.safetensors",
        6194424,
        "69c32db63ca56843d994f81f343f62e0bf2d73f7e4c9bc73e44bb1110b1d8845",
    ),
    "anna": ModelFile(
        f"{TTS_DIR}/anna.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/anna.safetensors",
        7816440,
        "5ea82f78db006c9fd34e32ddd5aae82674b5b32646097977436458d00af80dfa",
    ),
    "azelma": ModelFile(
        f"{TTS_DIR}/azelma.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/azelma.safetensors",
        7963896,
        "9f3e69f29075f991fd47774566865ef0e0e637cb5a35992c9919761b5b84b1de",
    ),
    "charles": ModelFile(
        f"{TTS_DIR}/charles.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/charles.safetensors",
        6194424,
        "299edc20182eeccfbf94e308626f259da4fbf339daa8d5905218f2b1774639b8",
    ),
    "eponine": ModelFile(
        f"{TTS_DIR}/eponine.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/eponine.safetensors",
        6931704,
        "bda3b76a384ff355fe0350736387765946304ae8ca16e59f60ea3296a1c99cc6",
    ),
    "eve": ModelFile(
        f"{TTS_DIR}/eve.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/eve.safetensors",
        6538488,
        "ea9c2faf862a6c9d2cb61910fdf02842ae56940382cc8c1000fdb1b43269692b",
    ),
    "fantine": ModelFile(
        f"{TTS_DIR}/fantine.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/fantine.safetensors",
        6538488,
        "51a8a4355d7f912d4959e4b1918314fda85ad47eba0a33a1d78a4a505d3465f5",
    ),
    "george": ModelFile(
        f"{TTS_DIR}/george.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/george.safetensors",
        6243576,
        "0c1c6c57c55a98d81254b33728150c7776f40647fe95258d1a6c1a02780b5d02",
    ),
    "jane": ModelFile(
        f"{TTS_DIR}/jane.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/jane.safetensors",
        7374072,
        "37386227ca8ec5bf1b8e516c13d132ce5ff5437a304fe90129a1c62f41d9a008",
    ),
    "javert": ModelFile(
        f"{TTS_DIR}/javert.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/javert.safetensors",
        6194424,
        "0ae88e03ca4e76a0e16cbf321a807428febda9d9e9bc0358c02e7f9c9e2c263b",
    ),
    "marius": ModelFile(
        f"{TTS_DIR}/marius.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/marius.safetensors",
        6194424,
        "04f84efcb77a0547ba582c058db496f7ff4920891d49d37b9950d128422582a8",
    ),
    "mary": ModelFile(
        f"{TTS_DIR}/mary.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/mary.safetensors",
        6194424,
        "a8f2adf260cab966fe0a113d6b549d6efdeaa79de544ae0ff34b5b6a41445a59",
    ),
    "michael": ModelFile(
        f"{TTS_DIR}/michael.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/michael.safetensors",
        7275768,
        "8937f724ac4719b9aa51ea0ba1f18f9de0af7a663ad6263558266c1a53c9722d",
    ),
    "paul": ModelFile(
        f"{TTS_DIR}/paul.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/paul.safetensors",
        6980856,
        "ed7a019168f94dfe77009f1b0de59387abc6fbb0db954d38ce722ecb77da61aa",
    ),
    "vera": ModelFile(
        f"{TTS_DIR}/vera.safetensors",
        f"https://huggingface.co/{TTS_REPO}/resolve/{TTS_VOICES_REV}/languages/english/embeddings/vera.safetensors",
        6735096,
        "4bf50ddd957b5d218b264fdcf18efbbc7384d12da3eca98ca19b9e8dd6976acc",
    ),
}

_download_lock = threading.Lock()


def resolve_pocket_voice(voice: Optional[str] = None, role: Optional[str] = None) -> str:
    """Resolve an explicit voice name, legacy Kokoro ID, or Observatory agent role."""
    raw = (voice or "").strip().lower()
    if raw:
        if raw in VOICE_FILES:
            return raw
        if raw in LEGACY_KOKORO_TO_POCKET:
            return LEGACY_KOKORO_TO_POCKET[raw]
    if role:
        rk = role.strip().lower()
        if rk in ROLE_VOICES:
            return ROLE_VOICES[rk]
        for key, preset in ROLE_VOICES.items():
            if key in rk:
                return preset
    return DEFAULT_VOICE if DEFAULT_VOICE in VOICE_FILES else "alba"


def is_file_ready(models_dir: Path, spec: ModelFile) -> bool:
    target = models_dir / spec.rel_path
    try:
        return target.is_file() and target.stat().st_size == spec.size
    except OSError:
        return False


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _download_atomic(models_dir: Path, spec: ModelFile, verify_sha256: bool = True) -> Path:
    target = models_dir / spec.rel_path
    if is_file_ready(models_dir, spec):
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".tmp")
    req = urllib.request.Request(
        spec.url,
        headers={"User-Agent": "Observatory-Voice-Engine/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp, tmp.open("wb") as out:
            while True:
                chunk = resp.read(256 * 1024)
                if not chunk:
                    break
                out.write(chunk)
        got_size = tmp.stat().st_size
        if spec.size and got_size != spec.size:
            raise RuntimeError(
                f"Downloaded size mismatch for {spec.rel_path}: got {got_size}, expected {spec.size}"
            )
        if verify_sha256 and spec.sha256:
            got_hash = _sha256_file(tmp)
            if got_hash != spec.sha256:
                raise RuntimeError(
                    f"SHA-256 mismatch for {spec.rel_path}: got {got_hash}, expected {spec.sha256}"
                )
        os.replace(tmp, target)
        return target
    except Exception:
        try:
            if tmp.exists():
                tmp.unlink()
        except OSError:
            pass
        raise


def ensure_voice(models_dir: Path, voice: str, verify_sha256: bool = True) -> Path:
    """Ensure a single Pocket TTS voice embedding is present locally."""
    resolved = resolve_pocket_voice(voice)
    spec = VOICE_FILES[resolved]
    if is_file_ready(models_dir, spec):
        return models_dir / spec.rel_path
    with _download_lock:
        return _download_atomic(models_dir, spec, verify_sha256=verify_sha256)


def ensure_core_models(
    models_dir: Path = DEFAULT_MODELS_DIR,
    startup_voices: tuple[str, ...] = STARTUP_VOICES,
    verify_sha256: bool = True,
) -> tuple[Path, Path]:
    """Ensure faster-whisper base.en, Pocket TTS English weights, and default voices exist."""
    models_dir.mkdir(parents=True, exist_ok=True)
    with _download_lock:
        for spec in STT_FILES:
            _download_atomic(models_dir, spec, verify_sha256=verify_sha256)
        for spec in TTS_BASE_FILES:
            _download_atomic(models_dir, spec, verify_sha256=verify_sha256)
        for v in startup_voices:
            spec = VOICE_FILES.get(v)
            if spec is not None:
                _download_atomic(models_dir, spec, verify_sha256=verify_sha256)
    return models_dir / STT_DIR, models_dir / TTS_DIR


def installed_voices(models_dir: Path = DEFAULT_MODELS_DIR) -> list[str]:
    return [name for name in POCKET_VOICES if is_file_ready(models_dir, VOICE_FILES[name])]


def voices_catalog(models_dir: Path = DEFAULT_MODELS_DIR) -> list[dict[str, object]]:
    return [
        {
            "id": name,
            "name": name.capitalize(),
            "installed": is_file_ready(models_dir, VOICE_FILES[name]),
            "sizeBytes": VOICE_FILES[name].size,
            "attribution": VOICE_ATTRIBUTIONS.get(name, ""),
        }
        for name in POCKET_VOICES
    ]
