"""Fast, pooled Gemini AI brain for multi-intent NLU planning and natural grounded replies."""

from __future__ import annotations

import json
import logging
import os
from typing import Any

import httpx
from dotenv import dotenv_values

from backend.config import BASE_DIR, settings

logger = logging.getLogger(__name__)

_ENV_PATH = BASE_DIR / ".env"
_LAST_ENV_MTIME: float = _ENV_PATH.stat().st_mtime if _ENV_PATH.exists() else 0.0
_HTTP_CLIENT = httpx.Client(timeout=8.0)
_WORKING_TEXT_MODEL: str | None = None

VALID_INTENTS = {
    "book_appointment",
    "reschedule_appointment",
    "cancel_appointment",
    "view_appointments",
    "check_availability",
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


def _call_gemini(
    system_prompt: str,
    user_payload: str,
    response_mime_type: str = "application/json",
    temperature: float = 0.1,
    timeout: float = 6.5,
) -> str | None:
    global _WORKING_TEXT_MODEL
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        return None
    primary = _WORKING_TEXT_MODEL or settings.gemini_model or "gemini-3.5-flash-lite"
    candidates = [primary] + (["gemini-3.5-flash-lite"] if primary != "gemini-3.5-flash-lite" else [])

    for model in candidates:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        gen_config: dict[str, Any] = {
            "temperature": temperature,
            "responseMimeType": response_mime_type,
            "maxOutputTokens": 420,
        }
        if "2.5" in model:
            gen_config["thinkingConfig"] = {"thinkingBudget": 0}

        body = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_payload}]}],
            "generationConfig": gen_config,
        }
        try:
            resp = _HTTP_CLIENT.post(url, params={"key": api_key}, json=body, timeout=timeout)
            if resp.status_code == 404:
                logger.warning("Gemini model %s returned 404, falling back", model)
                continue
            if resp.status_code >= 400:
                logger.warning("Gemini HTTP %s: %s", resp.status_code, resp.text[:200])
                return None
            _WORKING_TEXT_MODEL = model
            raw = resp.json()
            text = (
                raw.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
                .strip()
            )
            return text or None
        except Exception as exc:
            logger.warning("Gemini fast fallback: %s", exc)
            return None
    return None


def plan_turn(
    user_text: str,
    language: str,
    current_state: str,
    slots: dict[str, Any],
    doctors: list[dict[str, Any]],
    today_date: str,
    history: list[dict[str, str]] | None = None,
    active_appointments: list[dict[str, Any]] | None = None,
) -> dict[str, Any] | None:
    """Fast intent, multi-department slot extraction, and action planning."""
    if not is_enabled():
        return None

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
        f"Today is {today_date}. Language: {'Hindi/Hinglish' if language in {'hi', 'hinglish'} else 'English'}.\n"
        "Output ONLY valid JSON with:\n"
        "{\n"
        '  "intent": one of ["book_appointment","reschedule_appointment","cancel_appointment","view_appointments",'
        '"check_availability","check_in_queue","prep_instructions","check_billing_reports","hospital_faq",'
        '"post_visit_followup","complete_call","greeting","unknown"],\n'
        '  "departments": list of department strings mentioned ONLY in THIS user message (e.g. ["Orthopedics", "Internal Medicine"]), or [],\n'
        '  "extracted_slots": {\n'
        '    "department": string or null (ONLY if mentioned in THIS message),\n'
        '    "doctor_id": string or null (ONLY if a specific doctor/dept is mentioned in THIS message),\n'
        '    "full_name": string or null,\n'
        '    "phone": string or null,\n'
        '    "dob": string or null (YYYY-MM-DD),\n'
        '    "slot_date": string or null (YYYY-MM-DD, ONLY if mentioned in THIS message),\n'
        '    "slot_time": string or null (HH:MM 24h, ONLY if mentioned in THIS message),\n'
        '    "procedure_query": string or null,\n'
        '    "appointment_id": string or null,\n'
        '    "cancel_all_matching": boolean\n'
        "  },\n"
        '  "secondary_faq": boolean (true if user ALSO asked a hospital/prep question in the same message),\n'
        '  "reasoning": short 1-sentence plan\n'
        "}\n"
        "CRITICAL RULES:\n"
        "- Do NOT copy old slots from existing_slots unless the user explicitly refers to them.\n"
        "- Asking for doctor timings, free slots, or availability MUST be intent=\"check_availability\".\n"
        "- If the user asks something completely unrelated or out of hospital scope (e.g. weather, cafeteria menu, trivia), set intent=\"unknown\".\n"
        "- Map 'General Medicine' / 'general physician' to whichever general/internal medicine department exists in available_doctors.\n"
        "- Never diagnose or prescribe medication."
    )

    user_payload = json.dumps(
        {
            "user_text": user_text,
            "current_state": current_state,
            "recent_history": (history or [])[-6:],
            "active_appointments": [
                {
                    "appointment_id": a.get("appointment_id"),
                    "department": a.get("department"),
                    "doctor_name": a.get("doctor_name"),
                    "slot_date": a.get("slot_date"),
                    "slot_time": a.get("slot_time"),
                    "status": a.get("status"),
                }
                for a in (active_appointments or [])[:6]
            ],
            "awaiting_field": slots.get("awaiting_field"),
            "available_doctors": doc_summary,
        },
        ensure_ascii=False,
    )

    text = _call_gemini(system_prompt, user_payload, response_mime_type="application/json", temperature=0.05, timeout=6.5)
    if not text:
        return None
    try:
        parsed = json.loads(text)
        if parsed.get("intent") not in VALID_INTENTS:
            parsed["intent"] = "unknown"
        return parsed
    except Exception:
        return None


def craft_smart_reply(
    user_text: str,
    language: str,
    intent: str,
    verified_facts: dict[str, Any],
    draft_reply: str,
    history: list[dict[str, str]] | None = None,
) -> str:
    """Turn deterministic verified facts into a concise, warm, intelligent response."""
    if not is_enabled():
        return draft_reply

    lang_hint = "Hinglish/Hindi (natural conversational Roman Hindi + English)" if language in {"hi", "hinglish"} else "natural, warm English"
    system_prompt = (
        f"You are {settings.assistant_name}, the smart, empathetic AI front-desk receptionist at {settings.hospital_name}.\n"
        f"Respond in {lang_hint}. Keep your answer concise (1-3 crisp sentences, easy to read and listen to aloud).\n"
        "STRICT GROUNDING RULES:\n"
        "- Use ONLY the verified facts provided in 'verified_facts' and 'draft_reply'.\n"
        "- Preserve ALL exact booking IDs, doctor names, dates, times, token numbers, room numbers, prices, and [Source: KB-...] tags if present.\n"
        "- NEVER invent doctor slots, fees, policies, diagnoses, or prescriptions.\n"
        "- If verified_facts says ungrounded/unknown, politely state you don't have verified information on that and offer front-desk staff help or appointment/hospital assistance — NEVER repeat an earlier unrelated answer.\n"
        "- Return plain conversational text only (no markdown bullets or JSON)."
    )

    payload = json.dumps(
        {
            "user_text": user_text,
            "intent": intent,
            "recent_history": (history or [])[-4:],
            "verified_facts": verified_facts,
            "draft_reply": draft_reply,
        },
        ensure_ascii=False,
    )
    polished = _call_gemini(system_prompt, payload, response_mime_type="text/plain", temperature=0.25, timeout=6.5)
    return polished if polished else draft_reply
