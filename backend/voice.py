"""ElevenLabs Text-to-Speech (TTS) and Speech-to-Text (Scribe STT) integration."""

from __future__ import annotations

import re
from typing import Any, AsyncIterator

import httpx

from backend.config import BASE_DIR, settings

ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1"

PRESET_VOICES: list[dict[str, str]] = [
    {
        "voice_id": "EXAVITQu4vr4xnSDxMaL",
        "name": "Sarah — Warm Receptionist",
        "accent": "Neutral / Clear",
        "description": "Calm, reassuring hospital front-desk voice",
    },
    {
        "voice_id": "21m00Tcm4TlvDq8ikWAM",
        "name": "Rachel — Calm & Clinical",
        "accent": "American",
        "description": "Steady, articulate voice for instructions & prep",
    },
    {
        "voice_id": "9BWtsMINqrJLrRacOk9x",
        "name": "Aria — Expressive & Friendly",
        "accent": "Multilingual",
        "description": "Natural conversational warmth across EN / HI",
    },
    {
        "voice_id": "XB0fDUnXU5powFXDhCwa",
        "name": "Charlotte — Empathetic",
        "accent": "British",
        "description": "Polite, composed tone for sensitive triage",
    },
    {
        "voice_id": "pNInz6obpgDQGcFmaJgB",
        "name": "Adam — Deep & Reassuring",
        "accent": "American",
        "description": "Clear male voice for administrative & lab updates",
    },
]


class VoiceNotConfiguredError(RuntimeError):
    """Raised when ElevenLabs API key is not configured."""


class VoiceUpstreamError(RuntimeError):
    """Raised when the ElevenLabs API returns an error response."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _require_api_key() -> str:
    key = (settings.elevenlabs_api_key or "").strip()
    if not key:
        raise VoiceNotConfiguredError("ELEVENLABS_API_KEY is not configured.")
    return key


def _clean_tts_text(text: str) -> str:
    """Strip KB citation brackets like [KB-POL-001] so the voice reads naturally."""
    cleaned = re.sub(r"\s*\[KB-[A-Z0-9-]+\]", "", text or "")
    return cleaned.strip() or (text or "").strip()


async def synthesize_elevenlabs_tts(
    text: str,
    voice_id: str | None = None,
    model_id: str | None = None,
) -> bytes:
    """Synthesize speech audio (MP3) using ElevenLabs streaming endpoint."""
    api_key = _require_api_key()
    vid = (voice_id or settings.elevenlabs_voice_id).strip()
    mid = (model_id or settings.elevenlabs_model_id).strip()
    spoken_text = _clean_tts_text(text)

    url = f"{ELEVENLABS_BASE_URL}/text-to-speech/{vid}/stream"
    headers = {
        "xi-api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": spoken_text,
        "model_id": mid,
        "voice_settings": {
            "stability": 0.5,
            "similarity_boost": 0.78,
            "style": 0.15,
            "use_speaker_boost": True,
        },
    }

    async with httpx.AsyncClient(timeout=25.0) as client:
        resp = await client.post(
            url,
            params={"output_format": "mp3_44100_128"},
            headers=headers,
            json=payload,
        )
        if resp.status_code >= 400:
            raise VoiceUpstreamError(resp.status_code, resp.text[:400])
        return resp.content


async def stream_elevenlabs_tts(
    text: str,
    voice_id: str | None = None,
    model_id: str | None = None,
) -> AsyncIterator[bytes]:
    """Stream MP3 audio chunks from ElevenLabs TTS."""
    audio_bytes = await synthesize_elevenlabs_tts(text=text, voice_id=voice_id, model_id=model_id)
    chunk_size = 16384
    for i in range(0, len(audio_bytes), chunk_size):
        yield audio_bytes[i : i + chunk_size]


async def transcribe_elevenlabs_stt(
    audio_bytes: bytes,
    filename: str = "recording.webm",
    content_type: str = "audio/webm",
    language: str | None = None,
) -> dict[str, Any]:
    """Transcribe recorded caller audio using ElevenLabs Scribe STT."""
    api_key = _require_api_key()
    url = f"{ELEVENLABS_BASE_URL}/speech-to-text"
    headers = {"xi-api-key": api_key}

    form_data: dict[str, str] = {
        "model_id": settings.elevenlabs_stt_model_id,
    }
    if language == "en":
        form_data["language_code"] = "eng"
    elif language == "hi":
        form_data["language_code"] = "hin"

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            url,
            headers=headers,
            data=form_data,
            files={"file": (filename, audio_bytes, content_type)},
        )
        if resp.status_code >= 400:
            raise VoiceUpstreamError(resp.status_code, resp.text[:400])
        body = resp.json()
        return {
            "text": (body.get("text") or "").strip(),
            "language_code": body.get("language_code"),
            "provider": "elevenlabs_scribe",
        }


async def fetch_elevenlabs_voices() -> list[dict[str, Any]]:
    """Return preset voices plus any custom/library voices on the configured ElevenLabs account."""
    voices = [dict(v, category="preset") for v in PRESET_VOICES]
    api_key = (settings.elevenlabs_api_key or "").strip()
    if not api_key:
        return voices

    seen = {v["voice_id"] for v in voices}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{ELEVENLABS_BASE_URL}/voices",
                headers={"xi-api-key": api_key},
            )
            if resp.status_code == 200:
                data = resp.json()
                for item in data.get("voices", []):
                    vid = item.get("voice_id")
                    if vid and vid not in seen:
                        seen.add(vid)
                        labels = item.get("labels") or {}
                        voices.append(
                            {
                                "voice_id": vid,
                                "name": item.get("name") or vid,
                                "accent": labels.get("accent") or labels.get("language") or "Custom",
                                "description": item.get("description") or item.get("category") or "ElevenLabs voice",
                                "category": item.get("category") or "account",
                            }
                        )
    except Exception:
        pass
    return voices


def persist_voice_env(
    api_key: str | None = None,
    voice_id: str | None = None,
    model_id: str | None = None,
) -> None:
    """Persist ElevenLabs voice settings into local .env (gitignored)."""
    env_path = BASE_DIR / ".env"
    lines: list[str] = []
    if env_path.exists():
        lines = env_path.read_text(encoding="utf-8").splitlines()

    updates: dict[str, str] = {}
    if api_key is not None:
        updates["ELEVENLABS_API_KEY"] = api_key.strip()
    if voice_id is not None:
        updates["ELEVENLABS_VOICE_ID"] = voice_id.strip()
    if model_id is not None:
        updates["ELEVENLABS_MODEL_ID"] = model_id.strip()

    seen_keys: set[str] = set()
    new_lines: list[str] = []
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            new_lines.append(line)
            continue
        k, _ = line.split("=", 1)
        key_name = k.strip()
        if key_name in updates:
            new_lines.append(f"{key_name}={updates[key_name]}")
            seen_keys.add(key_name)
        else:
            new_lines.append(line)

    for k, v in updates.items():
        if k not in seen_keys:
            new_lines.append(f"{k}={v}")

    env_path.write_text("\n".join(new_lines).rstrip() + "\n", encoding="utf-8")
