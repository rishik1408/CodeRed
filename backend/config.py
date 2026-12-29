"""Centralized configuration, API keys, latency budgets, and service settings."""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv
from pydantic import BaseModel

from backend.synthetic_data import get_hospital_profile


BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = Path(os.getenv("AROGYA_DB_PATH", str(DATA_DIR / "arogyacare.db")))
DATABASE_URL = (os.getenv("SUPABASE_DB_URL") or os.getenv("DATABASE_URL") or "").strip()
_HOSPITAL_PROFILE = get_hospital_profile()

# Latency budget targets in milliseconds for real-time voice interaction
LATENCY_BUDGET_MS = {
    "asr_streaming_ms": 220,
    "safety_gate_ms": 15,
    "nlu_and_rag_ms": 180,
    "tool_execution_ms": 140,
    "tts_first_byte_ms": 200,
    "total_turn_budget_ms": 800,
}


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


class Settings(BaseModel):
    # Hospital Identity
    hospital_name: str = os.getenv(
        "HOSPITAL_NAME",
        "MediCore Hospital" if _env_bool("MEDICORE_ENABLED", True) else _HOSPITAL_PROFILE.get("name", "ArogyaCare Multispecialty Hospital"),
    )
    assistant_name: str = _HOSPITAL_PROFILE.get("assistant_name", "Asha")
    assistant_gender: str = "female"
    emergency_helpline: str = _HOSPITAL_PROFILE.get("emergency_helpline", "108 / 080-4112-0911")
    front_desk_ext: str = _HOSPITAL_PROFILE.get("front_desk_ext", "Ext. 100 (24x7 Triage & Front Desk)")

    # 1. Gemini AI (Main Brain + Gemini Live Native Speech-to-Speech)
    gemini_api_key: str | None = (os.getenv("GEMINI_API_KEY") or "").strip() or None
    gemini_model: str = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()
    gemini_live_model: str = (
        os.getenv("GEMINI_LIVE_MODEL") or "models/gemini-2.5-flash-native-audio-preview-12-2025"
    ).strip()
    gemini_live_voice: str = (os.getenv("GEMINI_LIVE_VOICE") or "Aoede").strip()
    enable_llm_nlu: bool = bool((os.getenv("GEMINI_API_KEY") or "").strip()) and os.getenv("AROGYA_ENABLE_LLM", "1").strip() != "0"
    rag_min_confidence: float = 0.25

    # 2. ElevenLabs & Sarvam Voice AI (TTS + STT)
    elevenlabs_api_key: str | None = (os.getenv("ELEVENLABS_API_KEY") or "").strip() or None
    elevenlabs_voice_id: str = os.getenv("ELEVENLABS_VOICE_ID", "EXAVITQu4vr4xnSDxMaL")
    elevenlabs_model_id: str = os.getenv("ELEVENLABS_MODEL_ID", "eleven_flash_v2_5")
    elevenlabs_stt_model_id: str = os.getenv("ELEVENLABS_STT_MODEL_ID", "scribe_v1")
    voice_provider: str = (os.getenv("VOICE_PROVIDER") or "auto").strip().lower()
    sarvam_api_key: str | None = (os.getenv("SARVAM_API_KEY") or "").strip() or None
    sarvam_speaker: str = (os.getenv("SARVAM_SPEAKER") or "priya").strip()
    sarvam_tts_model_id: str = (os.getenv("SARVAM_TTS_MODEL_ID") or "bulbul:v3").strip()
    sarvam_stt_model_id: str = (os.getenv("SARVAM_STT_MODEL_ID") or "saaras:v3").strip()

    # 3. MediCore Hospital System Integration
    medicore_enabled: bool = _env_bool("MEDICORE_ENABLED", True)
    medicore_web_url: str = (os.getenv("MEDICORE_WEB_URL") or "https://medicore-five-woad.vercel.app").strip().rstrip("/")
    medicore_integration_api_key: str | None = (os.getenv("MEDICORE_INTEGRATION_API_KEY") or "").strip() or None
    medicore_supabase_url: str = (os.getenv("MEDICORE_SUPABASE_URL") or "https://gckvmwwtuvobqnfsehor.supabase.co").strip().rstrip("/")
    medicore_supabase_key: str = (os.getenv("MEDICORE_SUPABASE_KEY") or "sb_publishable_ELwMLXa0cMBIjVTnfaTbUg_r1Em8wPI").strip()
    medicore_email: str = (os.getenv("MEDICORE_EMAIL") or "medicore.demo@example.com").strip()
    medicore_password: str = os.getenv("MEDICORE_PASSWORD") or "MediCoreDemo@2026!"
    cove_webhook_secret: str | None = (os.getenv("COVE_WEBHOOK_SECRET") or "").strip() or None

    # 4. Telegram Bot
    telegram_bot_token: str | None = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip() or None
    telegram_webhook_url: str | None = (
        (os.getenv("TELEGRAM_WEBHOOK_URL") or "").strip().rstrip("/")
        or (
            f"{(os.getenv('RENDER_EXTERNAL_URL') or '').strip().rstrip('/')}/api/telegram/webhook"
            if (os.getenv("RENDER_EXTERNAL_URL") or "").strip()
            else None
        )
    )
    telegram_poll_interval_sec: float = float(os.getenv("TELEGRAM_POLL_INTERVAL_SEC", "1.5"))
    telegram_reminder_interval_sec: float = float(os.getenv("TELEGRAM_REMINDER_INTERVAL_SEC", "45.0"))

    # 5. Twilio Voice & Media Streams
    twilio_account_sid: str | None = (os.getenv("TWILIO_ACCOUNT_SID") or "").strip() or None
    twilio_auth_token: str | None = (os.getenv("TWILIO_AUTH_TOKEN") or "").strip() or None
    twilio_phone_number: str | None = (os.getenv("TWILIO_PHONE_NUMBER") or "").strip() or None
    twilio_public_base_url: str | None = (
        (os.getenv("TWILIO_PUBLIC_BASE_URL") or os.getenv("RENDER_EXTERNAL_URL") or "").strip().rstrip("/") or None
    )


settings = Settings()


def update_env_vars(updates: dict[str, str]) -> None:
    """Persist specific non-None configuration keys into local .env (gitignored)."""
    clean = {k: v.strip() for k, v in updates.items() if v is not None}
    if not clean:
        return
    env_path = BASE_DIR / ".env"
    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
    seen: set[str] = set()
    new_lines: list[str] = []
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            new_lines.append(line)
            continue
        k, _ = line.split("=", 1)
        key_name = k.strip()
        if key_name in clean:
            new_lines.append(f"{key_name}={clean[key_name]}")
            seen.add(key_name)
        else:
            new_lines.append(line)
    for k, v in clean.items():
        if k not in seen:
            new_lines.append(f"{k}={v}")
    env_path.write_text("\n".join(new_lines).rstrip() + "\n", encoding="utf-8")
