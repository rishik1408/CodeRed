"""Gemini AI main brain for intent understanding, slot extraction, and action planning."""

from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.request
from typing import Any

from dotenv import dotenv_values

from backend.config import BASE_DIR, settings

logger = logging.getLogger(__name__)

_ENV_PATH = BASE_DIR / ".env"
_LAST_ENV_MTIME: float = _ENV_PATH.stat().st_mtime if _ENV_PATH.exists() else 0.0

VALID_INTENTS = {
    "book_appointment",
    "reschedule_appointment",
    "cancel_appointment",
    "view_appointments",
    "check_in_queue",
    "prep_instructions",
    "check_billing_reports",
    "hospital_faq",
    "post_visit_followup",
    "complete_call",
    "greeting",
    "unknown",
}


def _sync_env_if_modified() -> None:
    global _LAST_ENV_MTIME
    if not _ENV_PATH.exists():
        return
    mtime = _ENV_PATH.stat().st_mtime
    if mtime > _LAST_ENV_MTIME:
        _LAST_ENV_MTIME = mtime
        vals = dotenv_values(_ENV_PATH)
        if "GEMINI_API_KEY" in vals:
            key = (vals.get("GEMINI_API_KEY") or "").strip() or None
            settings.gemini_api_key = key
            settings.enable_llm_nlu = bool(key) and (vals.get("AROGYA_ENABLE_LLM") or "1").strip() != "0"


def is_enabled() -> bool:
    if os.getenv("PYTEST_CURRENT_TEST"):
        return False
    _sync_env_if_modified()
    return bool(settings.gemini_api_key and settings.enable_llm_nlu)


def plan_turn(
    user_text: str,
    language: str,
    current_state: str,
    slots: dict[str, Any],
    doctors: list[dict[str, Any]],
    today_date: str,
) -> dict[str, Any] | None:
    """Ask Gemini what the user wants, what slots are extracted, and what is still required."""
    if not is_enabled():
        return None

    api_key = (settings.gemini_api_key or "").strip()
    model = settings.gemini_model or "gemini-2.5-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"

    doc_summary = [
        {
            "doctor_id": d.get("doctor_id"),
            "name": d.get("name"),
            "department": d.get("department"),
            "available_days": d.get("available_days"),
        }
        for d in doctors[:20]
    ]

    system_prompt = (
        f"You are {settings.assistant_name}, the AI Front-Desk Brain for {settings.hospital_name}.\n"
        f"Today's date is {today_date}. Response language: {'Hindi/Hinglish' if language == 'hi' else 'English'}.\n"
        "Analyze the user's message and current conversation slots, then output ONLY valid JSON with:\n"
        "{\n"
        '  "intent": one of ["book_appointment","reschedule_appointment","cancel_appointment","view_appointments",'
        '"check_in_queue","prep_instructions","check_billing_reports","hospital_faq","post_visit_followup",'
        '"complete_call","greeting","unknown"],\n'
        '  "extracted_slots": {\n'
        '    "department": string or null,\n'
        '    "doctor_id": string or null (must match one of the provided doctor_id values if known),\n'
        '    "full_name": string or null,\n'
        '    "phone": string or null (digits only if provided),\n'
        '    "dob": string or null (YYYY-MM-DD if provided),\n'
        '    "slot_date": string or null (YYYY-MM-DD if mentioned or relative like tomorrow),\n'
        '    "slot_time": string or null (HH:MM 24h format if mentioned),\n'
        '    "visit_type": string or null,\n'
        '    "procedure_query": string or null,\n'
        '    "appointment_id": string or null\n'
        "  },\n"
        '  "required_missing": list of strings naming what information is still needed from the user to complete their request,\n'
        '  "reasoning": short 1-sentence summary of what the user wants and what action/info is required,\n'
        '  "suggested_reply": natural, concise reply in the user language if clarification is needed (or null)\n'
        "}\n"
        "Never give medical diagnoses or prescribe medication."
    )

    user_payload = json.dumps(
        {
            "user_text": user_text,
            "current_state": current_state,
            "existing_slots": {
                k: v
                for k, v in slots.items()
                if k in {"department", "doctor_id", "full_name", "patient_id", "slot_date", "slot_time", "visit_type", "awaiting_field"}
            },
            "available_doctors": doc_summary,
        },
        ensure_ascii=False,
    )

    body = json.dumps(
        {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_payload}]}],
            "generationConfig": {
                "temperature": 0.1,
                "responseMimeType": "application/json",
            },
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text = (
            raw.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
            .strip()
        )
        if not text:
            return None
        parsed = json.loads(text)
        intent = parsed.get("intent")
        if intent not in VALID_INTENTS:
            parsed["intent"] = "unknown"
        return parsed
    except Exception as exc:
        logger.warning("Gemini brain fallback to deterministic orchestrator: %s", exc)
        return None
