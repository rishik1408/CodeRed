"""ElevenLabs & Sarvam AI Text-to-Speech (TTS) and Speech-to-Text (STT) integration."""

from __future__ import annotations

import base64
import re
import subprocess
from typing import Any, AsyncIterator

import httpx
from dotenv import dotenv_values

from backend.config import BASE_DIR, settings, update_env_vars

ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1"
SARVAM_BASE_URL = "https://api.sarvam.ai"
_ENV_PATH = BASE_DIR / ".env"
_LAST_ENV_MTIME: float = _ENV_PATH.stat().st_mtime if _ENV_PATH.exists() else 0.0


_MALE_SARVAM_SPEAKERS = {
    "aditya", "ashutosh", "rahul", "rohan", "amit", "dev", "ratan", "varun",
    "manan", "sumit", "kabir", "aayan", "shubh", "advait", "anand", "tarun",
    "sunny", "mani", "gokul", "vijay", "mohit", "rehan", "soham",
}
_MALE_ELEVENLABS_VOICES = {"pNInz6obpgDQGcFmaJgB"}  # Adam


def sync_assistant_persona() -> None:
    """Keep settings.assistant_name and settings.assistant_gender aligned with active voice."""
    provider = active_voice_provider()
    if provider == "sarvam":
        spk = (settings.sarvam_speaker or "").strip().lower()
        settings.assistant_name = "Rohan" if spk in {"rohan", "aditya", "aaditya"} else "Asha"
        settings.assistant_gender = "male" if spk in _MALE_SARVAM_SPEAKERS or spk == "aaditya" else "female"
    elif provider == "elevenlabs":
        vid = (settings.elevenlabs_voice_id or "").strip()
        settings.assistant_name = "Asha"
        settings.assistant_gender = "male" if vid in _MALE_ELEVENLABS_VOICES else "female"
    else:
        settings.assistant_name = "Asha"
        settings.assistant_gender = "female"


def _sync_env_if_modified() -> None:
    """Hot-reload voice API keys if .env is edited on disk while uvicorn is running."""
    global _LAST_ENV_MTIME
    if not _ENV_PATH.exists():
        return
    mtime = _ENV_PATH.stat().st_mtime
    if mtime > _LAST_ENV_MTIME:
        _LAST_ENV_MTIME = mtime
        vals = dotenv_values(_ENV_PATH)
        if "ELEVENLABS_API_KEY" in vals:
            settings.elevenlabs_api_key = (vals.get("ELEVENLABS_API_KEY") or "").strip() or None
        if "SARVAM_API_KEY" in vals:
            settings.sarvam_api_key = (vals.get("SARVAM_API_KEY") or "").strip() or None
        if "VOICE_PROVIDER" in vals:
            settings.voice_provider = (vals.get("VOICE_PROVIDER") or "auto").strip().lower() or "auto"
        if "SARVAM_SPEAKER" in vals and (vals.get("SARVAM_SPEAKER") or "").strip():
            settings.sarvam_speaker = (vals.get("SARVAM_SPEAKER") or "").strip()
            sync_assistant_persona()
        if "SARVAM_TTS_MODEL_ID" in vals and (vals.get("SARVAM_TTS_MODEL_ID") or "").strip():
            settings.sarvam_tts_model_id = (vals.get("SARVAM_TTS_MODEL_ID") or "").strip()
        if "SARVAM_STT_MODEL_ID" in vals and (vals.get("SARVAM_STT_MODEL_ID") or "").strip():
            settings.sarvam_stt_model_id = (vals.get("SARVAM_STT_MODEL_ID") or "").strip()

SARVAM_SPEAKERS: list[dict[str, str]] = [
    {"speaker": "priya", "name": "Priya — Warm Indian Receptionist", "gender": "Female"},
    {"speaker": "kavya", "name": "Kavya — Calm & Clinical", "gender": "Female"},
    {"speaker": "ritu", "name": "Ritu — Clear Multilingual", "gender": "Female"},
    {"speaker": "ishita", "name": "Ishita — Empathetic Triage", "gender": "Female"},
    {"speaker": "aditya", "name": "Aditya — Reassuring", "gender": "Male"},
    {"speaker": "rohan", "name": "Rohan — Front Desk", "gender": "Male"},
]
_BULBUL_V3_SPEAKERS = {
    "aditya", "ritu", "ashutosh", "priya", "neha", "rahul", "pooja", "rohan",
    "simran", "kavya", "amit", "dev", "ishita", "shreya", "ratan", "varun",
    "manan", "sumit", "roopa", "kabir", "aayan", "shubh", "advait", "anand",
    "tanya", "tarun", "sunny", "mani", "gokul", "vijay", "shruti", "suhani",
    "mohit", "kavitha", "rehan", "soham", "rupali",
}

_SARVAM_LANG_MAP: dict[str, str] = {
    "en": "en-IN",
    "hi": "hi-IN",
    "ta": "ta-IN",
    "te": "te-IN",
    "kn": "kn-IN",
    "ml": "ml-IN",
    "bn": "bn-IN",
    "mr": "mr-IN",
    "gu": "gu-IN",
    "pa": "pa-IN",
    "od": "od-IN",
}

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
    _sync_env_if_modified()
    key = (settings.elevenlabs_api_key or "").strip()
    if not key:
        raise VoiceNotConfiguredError("ELEVENLABS_API_KEY is not configured.")
    return key


def _require_sarvam_api_key() -> str:
    _sync_env_if_modified()
    key = (settings.sarvam_api_key or "").strip()
    if not key:
        raise VoiceNotConfiguredError("SARVAM_API_KEY is not configured.")
    return key


def _resolve_sarvam_language(language: str | None, text: str = "", for_stt: bool = False) -> str:
    """Resolve short/auto language codes into Sarvam BCP-47 language codes."""
    raw = (language or "").strip()
    if raw and raw.lower() not in {"auto", "unknown"}:
        if "-" in raw:
            return raw
        mapped = _SARVAM_LANG_MAP.get(raw.lower())
        if mapped:
            return mapped
    if for_stt:
        return "unknown"
    for ch in text:
        code = ord(ch)
        if 0x0900 <= code <= 0x097F:
            return "hi-IN"
        if 0x0980 <= code <= 0x09FF:
            return "bn-IN"
        if 0x0A00 <= code <= 0x0A7F:
            return "pa-IN"
        if 0x0A80 <= code <= 0x0AFF:
            return "gu-IN"
        if 0x0B00 <= code <= 0x0B7F:
            return "od-IN"
        if 0x0B80 <= code <= 0x0BFF:
            return "ta-IN"
        if 0x0C00 <= code <= 0x0C7F:
            return "te-IN"
        if 0x0C80 <= code <= 0x0CFF:
            return "kn-IN"
        if 0x0D00 <= code <= 0x0D7F:
            return "ml-IN"
    return "en-IN"


def is_indian_language_or_script(language: str | None, text: str = "") -> bool:
    """Return True when the request targets Hindi/Indian languages, auto-detect, or Indian script text."""
    raw = (language or "").strip().lower()
    if raw in {"hi", "hi-in", "ta", "ta-in", "te", "te-in", "kn", "kn-in", "ml", "ml-in", "bn", "bn-in", "mr", "mr-in", "gu", "gu-in", "pa", "pa-in", "od", "od-in", "hinglish", "auto", "unknown"}:
        return True
    for ch in text:
        if 0x0900 <= ord(ch) <= 0x0D7F:
            return True
    return False


def active_voice_provider(
    preferred: str | None = None,
    language: str | None = None,
    text: str = "",
) -> str:
    """Return active TTS/STT provider ('sarvam', 'elevenlabs', or 'browser').

    In 'auto' mode, Hindi/Indian languages & Devanagari/Indian-script text route to Sarvam AI,
    while explicit English ('en') uses ElevenLabs if configured (or falls back to Sarvam).
    """
    _sync_env_if_modified()
    has_sarvam = bool((settings.sarvam_api_key or "").strip())
    has_eleven = bool((settings.elevenlabs_api_key or "").strip())
    choice = (preferred or settings.voice_provider or "auto").strip().lower()
    if choice == "sarvam" and has_sarvam:
        return "sarvam"
    if choice == "elevenlabs" and has_eleven:
        return "elevenlabs"
    if is_indian_language_or_script(language, text) and has_sarvam:
        return "sarvam"
    if has_eleven:
        return "elevenlabs"
    if has_sarvam:
        return "sarvam"
    return "browser"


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

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                url,
                params={"output_format": "mp3_44100_128"},
                headers=headers,
                json=payload,
            )
    except httpx.HTTPError as exc:
        raise VoiceUpstreamError(503, f"Unable to reach ElevenLabs API: {exc}") from exc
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
        "tag_audio_events": "false",
    }
    if language == "hi":
        form_data["language_code"] = "hin"

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                url,
                headers=headers,
                data=form_data,
                files={"file": (filename, audio_bytes, content_type)},
            )
    except httpx.HTTPError as exc:
        raise VoiceUpstreamError(503, f"Unable to reach ElevenLabs API: {exc}") from exc
    if resp.status_code >= 400:
        raise VoiceUpstreamError(resp.status_code, resp.text[:400])
    body = resp.json()
    raw_text = (body.get("text") or "").strip()
    # Strip any residual parenthesized/bracketed non-speech event tags
    clean_text = re.sub(r"(\([^)]*\)|\[[^\]]*\])", "", raw_text).strip()
    return {
        "text": clean_text,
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
    sarvam_api_key: str | None = None,
    sarvam_speaker: str | None = None,
    voice_provider: str | None = None,
) -> None:
    """Persist voice settings into local .env (gitignored)."""
    updates: dict[str, str] = {}
    if api_key is not None:
        updates["ELEVENLABS_API_KEY"] = api_key
    if voice_id is not None:
        updates["ELEVENLABS_VOICE_ID"] = voice_id
    if model_id is not None:
        updates["ELEVENLABS_MODEL_ID"] = model_id
    if sarvam_api_key is not None:
        updates["SARVAM_API_KEY"] = sarvam_api_key
    if sarvam_speaker is not None:
        updates["SARVAM_SPEAKER"] = sarvam_speaker
    if voice_provider is not None:
        updates["VOICE_PROVIDER"] = voice_provider
    update_env_vars(updates)


async def synthesize_sarvam_tts(
    text: str,
    target_language_code: str | None = None,
    speaker: str | None = None,
    model_id: str | None = None,
) -> bytes:
    """Synthesize speech audio (WAV) using Sarvam AI Bulbul TTS."""
    api_key = _require_sarvam_api_key()
    spoken_text = _clean_tts_text(text)
    lang = _resolve_sarvam_language(target_language_code, spoken_text, for_stt=False)
    spk = (speaker or settings.sarvam_speaker or "priya").strip().lower()
    mid = (model_id or settings.sarvam_tts_model_id or "bulbul:v3").strip()
    if mid == "bulbul:v3" and spk not in _BULBUL_V3_SPEAKERS:
        spk = "priya"

    url = f"{SARVAM_BASE_URL}/text-to-speech"
    headers = {
        "api-subscription-key": api_key,
        "Content-Type": "application/json",
    }
    payload = {
        "text": spoken_text,
        "target_language_code": lang,
        "speaker": spk,
        "model": mid,
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
    except httpx.HTTPError as exc:
        raise VoiceUpstreamError(503, f"Unable to reach Sarvam API: {exc}") from exc
    if resp.status_code >= 400:
        raise VoiceUpstreamError(resp.status_code, resp.text[:400])
    body = resp.json()
    audios = body.get("audios") or []
    if not audios:
        raise VoiceUpstreamError(502, "Sarvam TTS returned no audio payload.")
    return base64.b64decode(audios[0])


def _normalize_sarvam_audio(
    audio_bytes: bytes,
    filename: str,
    content_type: str,
) -> tuple[bytes, str, str]:
    """Convert unsupported browser WebM/Opus audio to 16kHz mono WAV for Sarvam STT."""
    base_ct = (content_type or "audio/webm").split(";")[0].strip().lower()
    if base_ct in {"audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/ogg", "audio/opus", "audio/flac", "audio/aac"}:
        return audio_bytes, filename, base_ct

    try:
        import imageio_ffmpeg
        ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
        proc = subprocess.run(
            [
                ffmpeg_exe,
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                "pipe:0",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-f",
                "wav",
                "pipe:1",
            ],
            input=audio_bytes,
            capture_output=True,
            timeout=15,
        )
        if proc.returncode == 0 and proc.stdout:
            return proc.stdout, "recording.wav", "audio/wav"
    except Exception:
        pass

    # Fallback: strip ';codecs=...' and send as application/octet-stream if webm
    safe_ct = "application/octet-stream" if "webm" in base_ct else base_ct
    return audio_bytes, filename, safe_ct


async def transcribe_sarvam_stt(
    audio_bytes: bytes,
    filename: str = "recording.webm",
    content_type: str = "audio/webm",
    language: str | None = None,
) -> dict[str, Any]:
    """Transcribe multilingual Indian + English audio using Sarvam AI STT."""
    api_key = _require_sarvam_api_key()
    norm_bytes, norm_name, norm_ct = _normalize_sarvam_audio(audio_bytes, filename, content_type)
    url = f"{SARVAM_BASE_URL}/speech-to-text"
    headers = {"api-subscription-key": api_key}
    lang = _resolve_sarvam_language(language, for_stt=True)
    form_data: dict[str, str] = {
        "model": (settings.sarvam_stt_model_id or "saaras:v3").strip(),
        "language_code": lang,
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                url,
                headers=headers,
                data=form_data,
                files={"file": (norm_name, norm_bytes, norm_ct)},
            )
    except httpx.HTTPError as exc:
        raise VoiceUpstreamError(503, f"Unable to reach Sarvam API: {exc}") from exc
    if resp.status_code >= 400:
        raise VoiceUpstreamError(resp.status_code, resp.text[:400])
    body = resp.json()
    return {
        "text": (body.get("transcript") or body.get("text") or "").strip(),
        "language_code": body.get("language_code") or lang,
        "provider": "sarvam",
    }
