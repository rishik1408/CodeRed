"""Configuration, latency budgets, and optional LLM / ElevenLabs voice settings."""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv
from pydantic import BaseModel


BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = Path(os.getenv("AROGYA_DB_PATH", str(DATA_DIR / "arogyacare.db")))

# Latency budget targets in milliseconds for real-time voice interaction
LATENCY_BUDGET_MS = {
    "asr_streaming_ms": 220,
    "safety_gate_ms": 15,
    "nlu_and_rag_ms": 180,
    "tool_execution_ms": 140,
    "tts_first_byte_ms": 200,
    "total_turn_budget_ms": 800,
}


class Settings(BaseModel):
    hospital_name: str = "ArogyaCare Multispecialty Hospital"
    assistant_name: str = "Asha"
    emergency_helpline: str = "108 / 080-4112-0911"
    front_desk_ext: str = "Ext. 100 (24x7 Triage & Front Desk)"
    gemini_api_key: str | None = os.getenv("GEMINI_API_KEY")
    enable_llm_nlu: bool = bool(os.getenv("GEMINI_API_KEY")) and os.getenv("AROGYA_ENABLE_LLM", "0") == "1"
    rag_min_confidence: float = 0.25
    elevenlabs_api_key: str | None = os.getenv("ELEVENLABS_API_KEY") or None
    elevenlabs_voice_id: str = os.getenv("ELEVENLABS_VOICE_ID", "EXAVITQu4vr4xnSDxMaL")
    elevenlabs_model_id: str = os.getenv("ELEVENLABS_MODEL_ID", "eleven_flash_v2_5")
    elevenlabs_stt_model_id: str = os.getenv("ELEVENLABS_STT_MODEL_ID", "scribe_v1")


settings = Settings()
