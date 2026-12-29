"""FastAPI application serving REST APIs, WebSocket streaming voice, and the frontend UI."""

from __future__ import annotations

import html
import json
import os
import re
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import bcrypt
import jwt
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend.config import BASE_DIR, LATENCY_BUDGET_MS, settings
from backend.db import DB_INTEGRITY_ERRORS, db_backend_name, db_session, init_db, sync_medicore_to_db, today_str, utc_now_iso
from backend.gemini_live import (
    ALLOWED_LIVE_VOICES,
    GEMINI_LIVE_VOICES,
    live_is_configured,
    relay_gemini_live_session,
)
from backend.knowledge import knowledge_base
from backend.medicore_client import medicore_client
from backend.orchestrator import orchestrator, parse_flexible_dob
from backend.privacy import mask_dict_values, mask_patient_record
from backend.state_machine import WORKFLOW_STAGES, JourneyState, transition_state
from backend.synthetic_data import get_demo_scenarios as load_demo_scenarios, get_hospital_profile
from backend.tools import (
    cancel_appointment,
    fault_injector,
    log_audit,
    lookup_patient,
    register_patient,
    reschedule_appointment,
    send_patient_notification,
)
from backend.telegram_bot import telegram_bot
from backend.twilio_voice import (
    build_twiml_stream_xml,
    ensure_twilio_journey,
    get_twilio_status,
    initiate_twilio_outbound_call,
    relay_twilio_media_stream,
    resolve_public_base_url,
)
from backend.voice import (
    PRESET_VOICES,
    SARVAM_SPEAKERS,
    VoiceNotConfiguredError,
    VoiceUpstreamError,
    active_voice_provider,
    fetch_elevenlabs_voices,
    persist_voice_env,
    sync_assistant_persona,
    synthesize_elevenlabs_tts,
    synthesize_sarvam_tts,
    transcribe_elevenlabs_stt,
    transcribe_sarvam_stt,
)
from backend.ws_hub import ws_hub


FRONTEND_V2_DIST = BASE_DIR / "frontend-v2" / "dist"
FRONTEND_DIR = FRONTEND_V2_DIST if FRONTEND_V2_DIST.exists() else (BASE_DIR / "frontend")
EVALS_RESULTS_PATH = BASE_DIR / "evals" / "results.json"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if telegram_bot.is_configured:
        await telegram_bot.start()
    try:
        yield
    finally:
        await telegram_bot.stop()


app = FastAPI(
    title="ArogyaCare Front-Desk AI — Patient-Journey Orchestrator",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateJourneyReq(BaseModel):
    channel: str = "voice"
    language: str = "auto"
    patient_id: str | None = None


class TurnReq(BaseModel):
    text: str
    channel: str | None = None
    language: str | None = None
    interrupted_previous: bool = False


_HOSPITAL_PROFILE = get_hospital_profile()


class EscalationActionReq(BaseModel):
    action: str  # claim | resolve | deescalate
    staff_name: str = _HOSPITAL_PROFILE.get("default_staff_name", "Nurse Kavya (Front Desk)")
    notes: str = ""


class FaultInjectionReq(BaseModel):
    tool_name: str
    enabled: bool


class OutreachReq(BaseModel):
    patient_id: str = _HOSPITAL_PROFILE.get("default_outreach_patient_id", "PAT-1003")
    reason: str = "no_show_recovery"  # no_show_recovery | prep_reminder


class VoiceConfigReq(BaseModel):
    api_key: str | None = None
    voice_id: str | None = None
    model_id: str | None = None
    live_voice: str | None = None
    provider: str | None = None
    sarvam_api_key: str | None = None
    sarvam_speaker: str | None = None


class VoiceTtsReq(BaseModel):
    text: str
    voice_id: str | None = None
    model_id: str | None = None
    language: str | None = None
    provider: str | None = None


class TelegramConfigReq(BaseModel):
    bot_token: str | None = None


def _split_tts_chunks(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?।])\s+", text) if p.strip()]
    return parts or [text]


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "hospital": settings.hospital_name,
        "assistant": settings.assistant_name,
        "database": db_backend_name(),
        "gemini_configured": bool(settings.gemini_api_key and settings.enable_llm_nlu),
        "gemini_live_configured": live_is_configured(),
        "gemini_live_model": settings.gemini_live_model,
        "elevenlabs_configured": bool(settings.elevenlabs_api_key),
        "medicore_enabled": settings.medicore_enabled,
    }


@app.get("/api/config")
def get_config() -> dict[str, Any]:
    return {
        "hospital_name": settings.hospital_name,
        "assistant_name": settings.assistant_name,
        "emergency_helpline": settings.emergency_helpline,
        "latency_budget_ms": LATENCY_BUDGET_MS,
        "workflow_stages": [s.value for s in WORKFLOW_STAGES] + [JourneyState.ESCALATED_TO_HUMAN.value],
        "kb_entry_count": len(knowledge_base.entries),
        "llm_mode": "Gemini Hybrid + Deterministic Guardrails" if settings.enable_llm_nlu else "Deterministic-Hybrid NLU + Grounded RAG + Strict Safety Gate",
        "ai_boundary": [
            {
                "component": "Clinical Safety & Red-Flag Gate",
                "mode": "Deterministic Rules",
                "human_oversight": "Mandatory immediate handoff to Triage Nurse / ER (108)",
            },
            {
                "component": "Privacy, PII Redaction & Verification Gate",
                "mode": "Deterministic Rules",
                "human_oversight": "Supervisor audit alerts on policy/security blocks",
            },
            {
                "component": "Patient-Journey State Machine & Slot Locking",
                "mode": "Deterministic FSM + SQLite ACID",
                "human_oversight": "Staff can claim, override, or resolve escalations",
            },
            {
                "component": "Knowledge Grounding (Policies, Prep, FAQs)",
                "mode": "TF-IDF + Lexical Hybrid RAG (Threshold 0.16)",
                "human_oversight": "Refuses ungrounded guesses; offers staff confirmation",
            },
            {
                "component": "Multilingual Speech (ASR / TTS) & NLU",
                "mode": "Streaming Web Speech / Hybrid Multilingual NLU",
                "human_oversight": "Live transcript & barge-in visibility in Supervisor Dashboard",
            },
        ],
    }


@app.post("/api/journeys")
async def create_journey(req: CreateJourneyReq, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    lang = "en" if req.language == "auto" else req.language
    patient_id = req.patient_id
    pre_verified = False
    if authorization and authorization.startswith("Bearer "):
        try:
            claims = _decode_token(authorization)
            if claims.get("role") == "patient" and claims.get("patient_id"):
                patient_id = patient_id or claims["patient_id"]
                pre_verified = True
                with db_session() as conn:
                    urow = conn.execute("SELECT * FROM users WHERE user_id = ?", (claims["sub"],)).fetchone()
                if urow:
                    ud = dict(urow)
                    _ensure_user_patient_record(ud)
                    patient_id = ud.get("patient_id") or patient_id
        except HTTPException:
            pass
    elif patient_id:
        with db_session() as conn:
            urow = conn.execute("SELECT * FROM users WHERE patient_id = ?", (patient_id,)).fetchone()
        if urow:
            _ensure_user_patient_record(dict(urow))

    journey = orchestrator.create_journey(
        channel=req.channel,
        language=lang,
        patient_id=patient_id,
        pre_verified=pre_verified,
    )
    await ws_hub.broadcast_supervisor("journey_created", journey)
    return journey


def _hydrate_journey_row(row: Any) -> dict[str, Any]:
    """Decode journey JSON columns and mask sensitive slot fields."""
    d = dict(row)
    d["slots"] = mask_dict_values(json.loads(d.pop("slots_json") or "{}"))
    d["intake"] = json.loads(d.pop("intake_json") or "{}")
    return d


def _fetch_journey_telemetry(conn: Any, journey_id: str) -> dict[str, Any]:
    """Load masked turns, tool calls, escalations, notifications, and audit logs for a journey."""
    turns = [
        dict(r)
        for r in conn.execute(
            "SELECT turn_id, journey_id, channel, speaker, language, masked_text, interrupted, latency_json, created_at "
            "FROM conversation_turns WHERE journey_id = ? ORDER BY turn_id ASC",
            (journey_id,),
        ).fetchall()
    ]
    tools = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM tool_calls WHERE journey_id = ? ORDER BY call_id ASC",
            (journey_id,),
        ).fetchall()
    ]
    escalations = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM escalations WHERE journey_id = ? ORDER BY created_at DESC",
            (journey_id,),
        ).fetchall()
    ]
    notifications = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM notifications WHERE journey_id = ? ORDER BY created_at ASC",
            (journey_id,),
        ).fetchall()
    ]
    audit_logs = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM audit_logs WHERE journey_id = ? ORDER BY audit_id DESC LIMIT 40",
            (journey_id,),
        ).fetchall()
    ]
    return {
        "turns": turns,
        "tool_calls": tools,
        "escalations": escalations,
        "notifications": notifications,
        "audit_logs": audit_logs,
    }


@app.get("/api/journeys")
def list_journeys(limit: int = 30) -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM journeys ORDER BY updated_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        journeys = [_hydrate_journey_row(r) for r in rows]
    return {"journeys": journeys}


@app.get("/api/journeys/{journey_id}")
def get_journey_detail(journey_id: str) -> dict[str, Any]:
    try:
        journey = orchestrator.get_journey(journey_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Journey not found")

    journey["slots"] = mask_dict_values(journey["slots"])
    with db_session() as conn:
        telemetry = _fetch_journey_telemetry(conn, journey_id)
    return {
        "journey": journey,
        **telemetry,
    }


@app.post("/api/journeys/{journey_id}/turn")
async def post_turn(journey_id: str, req: TurnReq) -> dict[str, Any]:
    try:
        res = orchestrator.process_turn(
            journey_id=journey_id,
            user_text=req.text,
            channel=req.channel,
            forced_language=req.language,
            interrupted_previous=req.interrupted_previous,
        )
    except KeyError:
        raise HTTPException(status_code=404, detail="Journey not found")

    await ws_hub.broadcast_supervisor("turn_complete", res)
    if res.get("escalation"):
        await ws_hub.broadcast_supervisor("escalation_alert", res["escalation"])
        await _notify_patient_escalation_telegram(res["escalation"], "created", journey_id=journey_id)
    return res


@app.post("/api/journeys/{journey_id}/barge-in")
async def report_barge_in(journey_id: str) -> dict[str, Any]:
    log_audit(journey_id, "VOICE_BARGE_IN", "patient_voice", "INFO", {"event": "Caller interrupted assistant TTS"})
    await ws_hub.broadcast_supervisor("barge_in", {"journey_id": journey_id, "timestamp": utc_now_iso()})
    return {"ok": True, "journey_id": journey_id}


@app.post("/api/outreach/trigger")
async def trigger_outreach(req: OutreachReq) -> dict[str, Any]:
    with db_session() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (req.patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient not found")
        appt = conn.execute(
            "SELECT a.*, d.name AS doctor_name FROM appointments a JOIN doctors d ON a.doctor_id = d.doctor_id "
            "WHERE a.patient_id = ? ORDER BY a.updated_at DESC LIMIT 1",
            (req.patient_id,),
        ).fetchone()

    journey = orchestrator.create_journey(
        channel="outreach",
        language=patient["preferred_language"] or "en",
        patient_id=patient["patient_id"],
        initial_state=JourneyState.POST_VISIT_FOLLOWUP,
        seed_slots={"outreach_reason": req.reason},
    )
    journey_id = journey["journey_id"]
    with db_session() as conn:
        conn.execute("UPDATE journeys SET verified = 1, intent = 'post_visit_followup' WHERE journey_id = ?", (journey_id,))

    hindi = (patient["preferred_language"] or "en") in {"hi", "hinglish"}
    if req.reason == "no_show_recovery" and appt:
        msg = (
            f"Namaste {patient['full_name']} ji, main {settings.assistant_name} hoon {settings.hospital_name} se. "
            f"Aaj subah aapki {appt['doctor_name']} ({appt['department']}) ke saath {appt['slot_time']} ki appointment miss ho gayi thi. "
            f"Kya main aapke liye kal ya parson ka naya slot reschedule kar doon?"
            if hindi
            else
            f"Hello {patient['full_name']}, this is {settings.assistant_name} calling from {settings.hospital_name}. "
            f"We noticed you missed your {appt['slot_time']} visit with {appt['doctor_name']} ({appt['department']}). "
            f"Would you like me to reschedule that for tomorrow or another convenient time?"
        )
    else:
        msg = (
            f"Hello {patient['full_name']}, this is a courtesy prep reminder from {settings.hospital_name}. "
            f"Please confirm you received your fasting/visit instructions and let us know if you need any changes."
        )

    with db_session() as conn:
        conn.execute(
            "INSERT INTO conversation_turns (journey_id, channel, speaker, language, raw_text, masked_text, interrupted, latency_json, created_at) "
            "VALUES (?, 'outreach', 'assistant', ?, ?, ?, 0, '{}', ?)",
            (journey_id, journey["language"], msg, msg, utc_now_iso()),
        )
    send_patient_notification(
        patient_id=patient["patient_id"],
        channel="whatsapp",
        message_type="PROACTIVE_OUTREACH",
        body=msg,
        journey_id=journey_id,
    )
    tg_delivered = await telegram_bot.notify_linked_patient(
        patient["patient_id"],
        f"🏥 <b>ArogyaCare Proactive Outreach</b>\n\n{html.escape(msg, quote=False)}",
    )
    log_audit(journey_id, "PROACTIVE_OUTREACH_INITIATED", "outreach_scheduler", "INFO", {"reason": req.reason, "patient_id": patient["patient_id"], "telegram_delivered": tg_delivered})
    await ws_hub.broadcast_supervisor("outreach_triggered", {"journey_id": journey_id, "message": msg, "patient": mask_patient_record(dict(patient))})
    return {"journey": orchestrator.get_journey(journey_id), "initial_message": msg, "telegram_delivered": tg_delivered}


@app.get("/api/hospital/overview")
def hospital_overview() -> dict[str, Any]:
    with db_session() as conn:
        doctors = [dict(r) for r in conn.execute("SELECT * FROM doctors ORDER BY department").fetchall()]
        queues = [dict(r) for r in conn.execute("SELECT * FROM department_queues ORDER BY department").fetchall()]
        appointments = [
            dict(r)
            for r in conn.execute(
                "SELECT a.*, p.full_name AS patient_name, d.name AS doctor_name "
                "FROM appointments a JOIN patients p ON a.patient_id = p.patient_id "
                "JOIN doctors d ON a.doctor_id = d.doctor_id ORDER BY a.updated_at DESC LIMIT 25"
            ).fetchall()
        ]
        notifications = [
            dict(r)
            for r in conn.execute("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 25").fetchall()
        ]
        patients = [
            mask_patient_record(dict(r))
            for r in conn.execute("SELECT * FROM patients ORDER BY created_at DESC LIMIT 20").fetchall()
        ]
    return {
        "doctors": doctors,
        "queues": queues,
        "appointments": appointments,
        "notifications": notifications,
        "patients": patients,
        "failing_tools": sorted(fault_injector.failing_tools),
    }


# ── MediCore External Hospital System Endpoints ─────────────────────────────

class MediCoreAppointmentCreateReq(BaseModel):
    patient_id: str
    doctor_id: str
    appointment_date: str
    start_time: str
    end_time: str | None = None
    department: str | None = None
    reason: str = "OPD Consultation"
    notes: str = ""


class MediCoreAppointmentUpdateReq(BaseModel):
    status: str | None = None
    appointment_date: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    cancellation_reason: str | None = None
    notes: str | None = None


class MediCoreWebhookReq(BaseModel):
    event: str
    table: str | None = None
    record: dict[str, Any] = {}


@app.get("/api/hospital/medicore/status")
def medicore_status() -> dict[str, Any]:
    bundle, source = medicore_client.fetch_bundle()
    return {
        "enabled": medicore_client.is_enabled(),
        "web_url": medicore_client.web_url,
        "supabase_url": medicore_client.supabase_url,
        "source": source,
        "last_synced_at": medicore_client.last_synced_at,
        "last_sync_source": medicore_client.last_sync_source,
        "last_error": medicore_client.last_error,
        "counts": {k: len(v) for k, v in bundle.items()},
    }


@app.post("/api/hospital/medicore/sync")
async def medicore_sync(replace_legacy: bool = True) -> dict[str, Any]:
    with db_session() as conn:
        summary = sync_medicore_to_db(conn, force_replace=replace_legacy)
    log_audit(None, "MEDICORE_SYNC", "hospital_bridge", "INFO", summary)
    await ws_hub.broadcast_supervisor("medicore_synced", summary)
    return {"ok": True, **summary}


@app.get("/api/hospital/medicore/doctors")
def medicore_doctors() -> dict[str, Any]:
    bundle, source = medicore_client.fetch_bundle()
    return {"source": source, "doctors": bundle.get("doctors") or []}


@app.get("/api/hospital/medicore/patients")
def medicore_patients() -> dict[str, Any]:
    bundle, source = medicore_client.fetch_bundle()
    patients = [
        {
            "id": p.get("id"),
            "patient_number": p.get("patient_number"),
            "full_name": p.get("full_name"),
            "gender": p.get("gender"),
            "blood_group": p.get("blood_group"),
            "phone_masked": f"***{str(p.get('phone') or '')[-4:]}" if p.get("phone") else "",
            "known_allergies": p.get("known_allergies"),
            "chronic_conditions": p.get("chronic_conditions"),
        }
        for p in (bundle.get("patients") or [])
    ]
    return {"source": source, "patients": patients}


@app.get("/api/hospital/medicore/appointments")
def medicore_appointments() -> dict[str, Any]:
    bundle, source = medicore_client.fetch_bundle()
    return {"source": source, "appointments": bundle.get("appointments") or []}


@app.post("/api/hospital/medicore/appointments")
async def medicore_create_appointment(req: MediCoreAppointmentCreateReq) -> dict[str, Any]:
    end_time = req.end_time
    if not end_time:
        try:
            h, m = [int(x) for x in req.start_time[:5].split(":")]
            tot = h * 60 + m + 30
            end_time = f"{(tot // 60) % 24:02d}:{tot % 60:02d}:00"
        except Exception:
            end_time = "09:30:00"
    payload: dict[str, Any] = {
        "patient_id": req.patient_id,
        "doctor_id": req.doctor_id,
        "appointment_date": req.appointment_date,
        "start_time": f"{req.start_time[:5]}:00",
        "end_time": end_time,
        "reason": req.reason,
        "status": "confirmed",
        "notes": req.notes or "Created via Cove AI Bridge",
    }
    if req.department:
        payload["department"] = req.department
    created = medicore_client.create_appointment(payload)
    with db_session() as conn:
        sync_medicore_to_db(conn, force_replace=False)
    log_audit(None, "MEDICORE_APPOINTMENT_CREATED", "hospital_bridge", "INFO", {"id": created.get("id")})
    await ws_hub.broadcast_supervisor("medicore_appointment_created", {"appointment": created})
    return {"ok": True, "appointment": created}


@app.patch("/api/hospital/medicore/appointments/{appointment_id}")
async def medicore_update_appointment(appointment_id: str, req: MediCoreAppointmentUpdateReq) -> dict[str, Any]:
    payload = {k: v for k, v in req.model_dump().items() if v is not None}
    if not payload:
        raise HTTPException(status_code=400, detail="No fields provided to update")
    updated = medicore_client.update_appointment(appointment_id, payload)
    with db_session() as conn:
        sync_medicore_to_db(conn, force_replace=False)
    log_audit(None, "MEDICORE_APPOINTMENT_UPDATED", "hospital_bridge", "INFO", {"id": appointment_id, **payload})
    await ws_hub.broadcast_supervisor("medicore_appointment_updated", {"appointment": updated})
    return {"ok": True, "appointment": updated}


@app.get("/api/hospital/medicore/beds")
def medicore_beds() -> dict[str, Any]:
    bundle, source = medicore_client.fetch_bundle()
    beds = bundle.get("beds") or []
    available = sum(1 for b in beds if (b.get("status") or "").lower() == "available")
    occupied = sum(1 for b in beds if (b.get("status") or "").lower() == "occupied")
    return {"source": source, "total": len(beds), "available": available, "occupied": occupied, "beds": beds}


@app.get("/api/hospital/medicore/admissions")
def medicore_admissions() -> dict[str, Any]:
    bundle, source = medicore_client.fetch_bundle()
    return {"source": source, "admissions": bundle.get("admissions") or []}


@app.post("/api/hospital/medicore/webhook")
async def medicore_webhook(
    req: MediCoreWebhookReq,
    x_webhook_secret: str | None = Header(default=None),
) -> dict[str, Any]:
    expected_secret = (os.getenv("COVE_WEBHOOK_SECRET") or settings.cove_webhook_secret or "").strip()
    if expected_secret and x_webhook_secret != expected_secret:
        raise HTTPException(status_code=401, detail="Invalid webhook secret")
    with db_session() as conn:
        summary = sync_medicore_to_db(conn, force_replace=False)
    log_audit(None, "MEDICORE_WEBHOOK", "medicore_hms", "INFO", {"event": req.event, "table": req.table})
    await ws_hub.broadcast_supervisor("medicore_webhook", {"event": req.event, "table": req.table, "record": req.record, "sync": summary})
    return {"ok": True, "synced": summary}


@app.get("/api/escalations")
def list_escalations() -> dict[str, Any]:
    with db_session() as conn:
        rows = [
            dict(r)
            for r in conn.execute("SELECT * FROM escalations ORDER BY created_at DESC LIMIT 50").fetchall()
        ]
    return {"escalations": rows}


async def _notify_patient_escalation_telegram(
    escalation: dict[str, Any] | None,
    event_label: str = "created",
    journey_id: str | None = None,
) -> int:
    """Send a Telegram alert to any Telegram chats linked to the escalated patient."""
    if not escalation:
        return 0
    extracted = escalation.get("extracted_data") if isinstance(escalation.get("extracted_data"), dict) else {}
    patient_id = escalation.get("patient_id") or extracted.get("patient_id")
    jid = journey_id or escalation.get("journey_id")
    if not patient_id and jid:
        with db_session() as conn:
            jrow = conn.execute(
                "SELECT patient_id FROM journeys WHERE journey_id = ?",
                (jid,),
            ).fetchone()
            if jrow and jrow["patient_id"]:
                patient_id = jrow["patient_id"]
    if not patient_id:
        return 0

    esc_id = escalation.get("escalation_id") or "ESC"
    urgency = str(escalation.get("urgency") or "URGENT").upper()
    reason = escalation.get("reason") or "Clinical / front-desk assistance required"
    staff = escalation.get("assigned_staff") or "ArogyaCare Care Team"

    if event_label == "created":
        emergency_line = (
            "\n🚨 If this is a medical emergency, please call 108 or 080-4112-0911 immediately or go to Emergency Gate 1."
            if urgency == "CRITICAL"
            else ""
        )
        text = (
            f"🔔 *Care Team Escalation Alert ({esc_id})*\n"
            f"Priority: *{urgency}*\n"
            f"Reason: {reason}\n\n"
            f"Our human triage nurse / front-desk team has been alerted and will contact you shortly.{emergency_line}"
        )
    elif event_label in {"claimed", "takeover"}:
        text = (
            f"👩‍⚕️ *Escalation Update ({esc_id})*\n"
            f"*{staff}* has picked up your request and will reach out to you shortly."
        )
    elif event_label == "deescalated":
        text = (
            f"🔄 *Escalation De-escalated ({esc_id})*\n"
            f"*{staff}* has cleared your case to continue with Asha. Speak or reply anytime if you need help."
        )
    elif event_label == "resolved":
        text = (
            f"✅ *Escalation Resolved ({esc_id})*\n"
            f"Your request has been marked resolved by *{staff}*. Reply here anytime if you still need help."
        )
    else:
        text = f"🔔 *Escalation Update ({esc_id})*\nStatus: {event_label}"

    delivered = await telegram_bot.notify_linked_patient(str(patient_id), text)
    if delivered > 0:
        log_audit(
            jid,
            "TELEGRAM_ESCALATION_NOTIFIED",
            "telegram_bot",
            "INFO",
            {"escalation_id": esc_id, "patient_id": patient_id, "event": event_label, "delivered": delivered},
        )
    return delivered


@app.post("/api/escalations/{escalation_id}/action")
async def update_escalation(escalation_id: str, req: EscalationActionReq) -> dict[str, Any]:
    action_norm = (req.action or "").strip().lower()
    if action_norm == "claim":
        new_status = "CLAIMED"
        tg_event = "claimed"
    elif action_norm in {"deescalate", "de-escalate"}:
        new_status = "DEESCALATED"
        tg_event = "deescalated"
    else:
        new_status = "RESOLVED"
        tg_event = "resolved"

    now = utc_now_iso()
    sibling_jids: list[str] = []
    from_state = JourneyState.ESCALATED_TO_HUMAN.value
    with db_session() as conn:
        row = conn.execute("SELECT * FROM escalations WHERE escalation_id = ?", (escalation_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Escalation not found")
        conn.execute(
            "UPDATE escalations SET status = ?, assigned_staff = ?, staff_notes = ?, updated_at = ? WHERE escalation_id = ?",
            (new_status, req.staff_name, req.notes, now, escalation_id),
        )
        if new_status in {"RESOLVED", "DEESCALATED"}:
            conn.execute(
                "UPDATE desk_handoff_queue SET status = 'COMPLETED', assigned_to = ?, updated_at = ? "
                "WHERE escalation_id = ? AND status IN ('WAITING', 'IN_PROGRESS')",
                (req.staff_name, now, escalation_id),
            )
        updated = dict(conn.execute("SELECT * FROM escalations WHERE escalation_id = ?", (escalation_id,)).fetchone())
        jrow = conn.execute(
            "SELECT current_state, patient_id FROM journeys WHERE journey_id = ?",
            (updated["journey_id"],),
        ).fetchone()
        if jrow:
            from_state = jrow["current_state"] or from_state
            if jrow["patient_id"]:
                sibs = conn.execute(
                    "SELECT journey_id FROM journeys WHERE patient_id = ? ORDER BY updated_at DESC LIMIT 8",
                    (jrow["patient_id"],),
                ).fetchall()
                sibling_jids = [s["journey_id"] for s in sibs]

    if new_status == "DEESCALATED":
        transition_state(
            updated["journey_id"],
            from_state,
            JourneyState.INTENT_CLASSIFIED,
            f"De-escalated by {req.staff_name}: {req.notes}",
        )
    elif new_status == "RESOLVED":
        transition_state(
            updated["journey_id"],
            from_state,
            JourneyState.COMPLETED,
            f"Resolved by {req.staff_name}",
        )

    updated_j = orchestrator.get_journey(updated["journey_id"])
    log_audit(updated["journey_id"], f"ESCALATION_{new_status}", req.staff_name, "INFO", {"escalation_id": escalation_id, "notes": req.notes})
    await ws_hub.broadcast_supervisor("escalation_updated", updated)
    if updated_j:
        await ws_hub.broadcast_supervisor("journey_updated", updated_j)
    targets = list(dict.fromkeys([updated["journey_id"], *sibling_jids]))
    for target_jid in targets:
        await ws_hub.send_voice(
            target_jid,
            "escalation_updated",
            {"escalation": updated, "journey": updated_j, "action": action_norm, "by": req.staff_name, "notes": req.notes},
        )
    await _notify_patient_escalation_telegram(updated, tg_event)
    return {"ok": True, "escalation": updated, "journey": updated_j}


class DeskTakeoverReq(BaseModel):
    staff_name: str = "Shift Supervisor"
    notes: str = ""


class DeskQueueActionReq(BaseModel):
    action: str  # start | complete
    staff_name: str = "Reception Desk"
    notes: str = ""


@app.get("/api/desk-queue")
def list_desk_queue() -> dict[str, Any]:
    with db_session() as conn:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM desk_handoff_queue ORDER BY CASE WHEN status = 'WAITING' THEN 0 WHEN status = 'IN_PROGRESS' THEN 1 ELSE 2 END, created_at DESC LIMIT 50"
            ).fetchall()
        ]
    return {"queue": rows}


@app.post("/api/escalations/{escalation_id}/takeover-desk")
async def takeover_in_desk(escalation_id: str, req: DeskTakeoverReq) -> dict[str, Any]:
    now = utc_now_iso()
    with db_session() as conn:
        esc_row = conn.execute("SELECT * FROM escalations WHERE escalation_id = ?", (escalation_id,)).fetchone()
        if not esc_row:
            raise HTTPException(status_code=404, detail="Escalation not found")
        esc = dict(esc_row)

        patient_name = ""
        if esc.get("patient_id"):
            pat = conn.execute("SELECT full_name FROM patients WHERE patient_id = ?", (esc["patient_id"],)).fetchone()
            if pat:
                patient_name = pat["full_name"]
        if not patient_name:
            try:
                ext = json.loads(esc.get("extracted_data_json") or "{}")
                patient_name = ext.get("full_name") or ext.get("patient_name") or ""
            except Exception:
                patient_name = ""

        conn.execute(
            "UPDATE escalations SET status = 'CLAIMED', assigned_staff = ?, staff_notes = ?, updated_at = ? WHERE escalation_id = ?",
            (req.staff_name, req.notes or "Handed over to Reception Desk", now, escalation_id),
        )
        updated_esc = dict(conn.execute("SELECT * FROM escalations WHERE escalation_id = ?", (escalation_id,)).fetchone())

        existing_q = conn.execute(
            "SELECT * FROM desk_handoff_queue WHERE escalation_id = ? AND status IN ('WAITING', 'IN_PROGRESS')",
            (escalation_id,),
        ).fetchone()
        if existing_q:
            queue_item = dict(existing_q)
        else:
            queue_id = f"DSK-{uuid.uuid4().hex[:6].upper()}"
            conn.execute(
                "INSERT INTO desk_handoff_queue "
                "(queue_id, escalation_id, journey_id, patient_id, patient_name, urgency, reason, assigned_by, assigned_to, status, notes, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 'WAITING', ?, ?, ?)",
                (
                    queue_id,
                    escalation_id,
                    esc["journey_id"],
                    esc.get("patient_id"),
                    patient_name or "Walk-in / Voice Caller",
                    esc["urgency"],
                    esc["reason"],
                    req.staff_name,
                    req.notes or "Take over in Reception Desk",
                    now,
                    now,
                ),
            )
            queue_item = dict(conn.execute("SELECT * FROM desk_handoff_queue WHERE queue_id = ?", (queue_id,)).fetchone())

        in_progress_count = conn.execute(
            "SELECT COUNT(*) FROM desk_handoff_queue WHERE status = 'IN_PROGRESS'"
        ).fetchone()[0]
        waiting_rows = conn.execute(
            "SELECT queue_id FROM desk_handoff_queue WHERE status = 'WAITING' ORDER BY created_at ASC"
        ).fetchall()
        waiting_ids = [r[0] for r in waiting_rows]
        queue_position = (waiting_ids.index(queue_item["queue_id"]) + 1) if queue_item["queue_id"] in waiting_ids else 1
        desk_busy = bool(in_progress_count > 0 or len(ws_hub.rtc_sessions) > 0)

    log_audit(
        esc["journey_id"],
        "ESCALATION_DESK_TAKEOVER",
        req.staff_name,
        "INFO",
        {"escalation_id": escalation_id, "queue_id": queue_item["queue_id"], "desk_busy": desk_busy, "queue_position": queue_position},
    )
    payload_with_pos = {**queue_item, "desk_busy": desk_busy, "queue_position": queue_position}
    await ws_hub.broadcast_supervisor("escalation_updated", updated_esc)
    await ws_hub.broadcast_supervisor("desk_takeover_queued", payload_with_pos)
    await _notify_patient_escalation_telegram(updated_esc, "takeover")
    return {"ok": True, "escalation": updated_esc, "queue_item": queue_item, "desk_busy": desk_busy, "queue_position": queue_position}


@app.post("/api/desk-queue/{queue_id}/action")
async def update_desk_queue_item(queue_id: str, req: DeskQueueActionReq) -> dict[str, Any]:
    new_status = "IN_PROGRESS" if req.action == "start" else "COMPLETED"
    now = utc_now_iso()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM desk_handoff_queue WHERE queue_id = ?", (queue_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Desk queue item not found")
        if new_status == "IN_PROGRESS":
            active_other = conn.execute(
                "SELECT queue_id FROM desk_handoff_queue WHERE status = 'IN_PROGRESS' AND queue_id != ?",
                (queue_id,),
            ).fetchone()
            if active_other:
                raise HTTPException(
                    status_code=409,
                    detail="Front desk is already on an active call. Complete the current call before taking the next one.",
                )
        conn.execute(
            "UPDATE desk_handoff_queue SET status = ?, assigned_to = ?, notes = CASE WHEN ? != '' THEN ? ELSE notes END, updated_at = ? WHERE queue_id = ?",
            (new_status, req.staff_name, req.notes, req.notes, now, queue_id),
        )
        updated = dict(conn.execute("SELECT * FROM desk_handoff_queue WHERE queue_id = ?", (queue_id,)).fetchone())
        if new_status == "COMPLETED" and updated.get("escalation_id"):
            conn.execute(
                "UPDATE escalations SET status = 'RESOLVED', assigned_staff = ?, updated_at = ? WHERE escalation_id = ? AND status != 'RESOLVED'",
                (req.staff_name, now, updated["escalation_id"]),
            )
    await ws_hub.broadcast_supervisor("desk_queue_updated", updated)
    return {"ok": True, "queue_item": updated}


@app.get("/api/audit-logs")
def get_audit_logs(limit: int = 80) -> dict[str, Any]:
    with db_session() as conn:
        rows = [
            dict(r)
            for r in conn.execute("SELECT * FROM audit_logs ORDER BY audit_id DESC LIMIT ?", (limit,)).fetchall()
        ]
    return {"audit_logs": rows}


@app.get("/api/analytics")
def get_analytics() -> dict[str, Any]:
    with db_session() as conn:
        journeys = [dict(r) for r in conn.execute("SELECT * FROM journeys").fetchall()]
        appts = [dict(r) for r in conn.execute("SELECT a.*, p.full_name FROM appointments a JOIN patients p ON a.patient_id = p.patient_id").fetchall()]
        escalations = [dict(r) for r in conn.execute("SELECT * FROM escalations").fetchall()]
        queues = [dict(r) for r in conn.execute("SELECT * FROM department_queues ORDER BY waiting_count DESC").fetchall()]
        turns = [dict(r) for r in conn.execute("SELECT channel, latency_json FROM conversation_turns WHERE speaker = 'assistant'").fetchall()]

    latencies = []
    channel_counts: dict[str, int] = {}
    for t in turns:
        channel_counts[t["channel"]] = channel_counts.get(t["channel"], 0) + 1
        try:
            lj = json.loads(t["latency_json"] or "{}")
            if "orchestration_ms" in lj:
                latencies.append(float(lj["orchestration_ms"]))
        except Exception:
            pass

    latencies.sort()
    mean_ms = round(sum(latencies) / len(latencies), 2) if latencies else 0.0
    p95_ms = round(latencies[int(0.95 * (len(latencies) - 1))], 2) if latencies else 0.0
    total_j = len(journeys)
    completed_or_confirmed = sum(
        1 for j in journeys if j["current_state"] in {"CONFIRMATION_AND_PREP", "IN_HOSPITAL_COORDINATION", "COMPLETED"}
    )
    high_no_show = [
        {
            "appointment_id": a["appointment_id"],
            "patient_name": a["full_name"],
            "department": a["department"],
            "slot_date": a["slot_date"],
            "slot_time": a["slot_time"],
            "status": a["status"],
            "no_show_risk": a["no_show_risk"],
        }
        for a in appts
        if a["no_show_risk"] >= 0.4 or a["status"] == "NO_SHOW"
    ]

    return {
        "total_journeys": total_j,
        "journey_completion_rate": round((completed_or_confirmed / total_j) * 100, 1) if total_j else 0.0,
        "total_escalations": len(escalations),
        "open_escalations": sum(1 for e in escalations if e["status"] == "OPEN"),
        "mean_orchestration_ms": mean_ms,
        "p95_orchestration_ms": p95_ms,
        "latency_budget_ms": LATENCY_BUDGET_MS["total_turn_budget_ms"],
        "channel_distribution": channel_counts,
        "queue_bottlenecks": queues,
        "no_show_risk_watch": high_no_show,
    }


@app.post("/api/system/fault-injection")
async def toggle_fault_injection(req: FaultInjectionReq) -> dict[str, Any]:
    fault_injector.set_failure(req.tool_name, req.enabled)
    log_audit(None, "FAULT_INJECTION_TOGGLED", "supervisor", "WARNING", {"tool": req.tool_name, "enabled": req.enabled})
    await ws_hub.broadcast_supervisor("fault_injection_changed", {"failing_tools": sorted(fault_injector.failing_tools)})
    return {"ok": True, "failing_tools": sorted(fault_injector.failing_tools)}


@app.get("/api/demo/scenarios")
def get_demo_scenarios() -> dict[str, Any]:
    return {"scenarios": load_demo_scenarios(today_str(1), today_str(2))}


@app.get("/api/evals/latest")
def get_latest_evals() -> dict[str, Any]:
    if not EVALS_RESULTS_PATH.exists():
        return {"available": False}
    with EVALS_RESULTS_PATH.open("r", encoding="utf-8") as f:
        return {"available": True, "results": json.load(f)}


@app.get("/api/voice/config")
def get_voice_config() -> dict[str, Any]:
    eleven_configured = bool((settings.elevenlabs_api_key or "").strip())
    sarvam_configured = bool((settings.sarvam_api_key or "").strip())
    gl_configured = live_is_configured()
    return {
        "provider": "gemini_live" if (gl_configured and settings.voice_provider in {"auto", "gemini_live"}) else active_voice_provider(),
        "voice_provider_mode": settings.voice_provider,
        "assistant_name": settings.assistant_name,
        "assistant_gender": settings.assistant_gender,
        "gemini_live_configured": gl_configured,
        "gemini_live_model": settings.gemini_live_model,
        "gemini_live_voice": settings.gemini_live_voice,
        "gemini_live_voices": GEMINI_LIVE_VOICES,
        "elevenlabs_configured": eleven_configured,
        "sarvam_configured": sarvam_configured,
        "voice_id": settings.elevenlabs_voice_id,
        "model_id": settings.elevenlabs_model_id,
        "stt_model_id": settings.elevenlabs_stt_model_id,
        "sarvam_speaker": settings.sarvam_speaker,
        "sarvam_tts_model_id": settings.sarvam_tts_model_id,
        "sarvam_stt_model_id": settings.sarvam_stt_model_id,
        "presets": PRESET_VOICES,
        "sarvam_speakers": SARVAM_SPEAKERS,
    }


@app.post("/api/voice/config")
def update_voice_config(req: VoiceConfigReq) -> dict[str, Any]:
    if req.api_key is not None:
        settings.elevenlabs_api_key = req.api_key.strip() or None
    if req.voice_id is not None and req.voice_id.strip():
        settings.elevenlabs_voice_id = req.voice_id.strip()
    if req.model_id is not None and req.model_id.strip():
        settings.elevenlabs_model_id = req.model_id.strip()
    if req.live_voice is not None and req.live_voice.strip() in ALLOWED_LIVE_VOICES:
        settings.gemini_live_voice = req.live_voice.strip()
    if req.sarvam_api_key is not None:
        settings.sarvam_api_key = req.sarvam_api_key.strip() or None
    if req.sarvam_speaker is not None and req.sarvam_speaker.strip():
        settings.sarvam_speaker = req.sarvam_speaker.strip()
    if req.provider is not None and req.provider.strip():
        settings.voice_provider = req.provider.strip().lower()
    sync_assistant_persona()

    persist_voice_env(
        api_key=req.api_key,
        voice_id=req.voice_id,
        model_id=req.model_id,
        sarvam_api_key=req.sarvam_api_key,
        sarvam_speaker=req.sarvam_speaker,
        voice_provider=req.provider,
    )
    return get_voice_config()


@app.get("/api/voice/voices")
async def list_voices() -> dict[str, Any]:
    voices = await fetch_elevenlabs_voices()
    return {
        "provider": "gemini_live" if (live_is_configured() and settings.voice_provider == "auto") else active_voice_provider(),
        "gemini_live_configured": live_is_configured(),
        "gemini_live_voice": settings.gemini_live_voice,
        "gemini_live_voices": GEMINI_LIVE_VOICES,
        "elevenlabs_configured": bool((settings.elevenlabs_api_key or "").strip()),
        "sarvam_configured": bool((settings.sarvam_api_key or "").strip()),
        "active_voice_id": settings.elevenlabs_voice_id,
        "active_sarvam_speaker": settings.sarvam_speaker,
        "voices": voices,
        "sarvam_speakers": SARVAM_SPEAKERS,
    }


@app.post("/api/voice/tts")
async def voice_tts(req: VoiceTtsReq) -> Response:
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Text must not be empty")
    selected = active_voice_provider(req.provider, language=req.language, text=req.text)
    try:
        if selected == "sarvam":
            audio_bytes = await synthesize_sarvam_tts(
                text=req.text,
                target_language_code=req.language,
                speaker=req.voice_id if req.voice_id in {s["speaker"] for s in SARVAM_SPEAKERS} else None,
                model_id=req.model_id if req.model_id and req.model_id.startswith("bulbul") else None,
            )
            media_type = "audio/wav"
        else:
            audio_bytes = await synthesize_elevenlabs_tts(
                text=req.text,
                voice_id=req.voice_id,
                model_id=req.model_id,
            )
            media_type = "audio/mpeg"
    except VoiceNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except VoiceUpstreamError as exc:
        raise HTTPException(status_code=502, detail=f"Voice TTS error ({exc.status_code}): {exc.detail}")
    return Response(content=audio_bytes, media_type=media_type)


@app.post("/api/voice/stt")
async def voice_stt(
    audio: UploadFile = File(...),
    language: str | None = Form(None),
    provider: str | None = Form(None),
) -> dict[str, Any]:
    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Audio file is empty")
    selected = active_voice_provider(provider, language=language or "auto")
    try:
        if selected == "sarvam":
            return await transcribe_sarvam_stt(
                audio_bytes=audio_bytes,
                filename=audio.filename or "recording.webm",
                content_type=audio.content_type or "audio/webm",
                language=language,
            )
        return await transcribe_elevenlabs_stt(
            audio_bytes=audio_bytes,
            filename=audio.filename or "recording.webm",
            content_type=audio.content_type or "audio/webm",
            language=language,
        )
    except VoiceNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except VoiceUpstreamError as exc:
        raise HTTPException(status_code=502, detail=f"Voice STT error ({exc.status_code}): {exc.detail}")


@app.get("/api/telegram/config")
def get_telegram_config() -> dict[str, Any]:
    return telegram_bot.status()


@app.post("/api/telegram/config")
async def update_telegram_config(req: TelegramConfigReq) -> dict[str, Any]:
    return await telegram_bot.reload(req.bot_token)


@app.post("/api/telegram/reminders/run")
async def trigger_telegram_reminders() -> dict[str, Any]:
    dispatched = await telegram_bot.run_reminder_pass()
    return {"ok": True, "dispatched_count": len(dispatched), "dispatched": dispatched}


@app.post("/api/telegram/webhook")
async def telegram_webhook(update: dict[str, Any]) -> dict[str, Any]:
    await telegram_bot.handle_update(update)
    telegram_bot.updates_processed += 1
    return {"ok": True}


@app.get("/api/rtc/ice-servers")
def rtc_ice_servers() -> dict[str, Any]:
    servers: list[dict[str, Any]] = [
        {
            "urls": [
                "stun:stun.l.google.com:19302",
                "stun:stun1.l.google.com:19302",
                "stun:stun2.l.google.com:19302",
                "stun:stun.cloudflare.com:3478",
            ]
        },
    ]
    turn_url = (os.getenv("TURN_URL") or "").strip()
    if turn_url:
        entry: dict[str, Any] = {"urls": [turn_url]}
        if os.getenv("TURN_USERNAME"):
            entry["username"] = os.getenv("TURN_USERNAME")
        if os.getenv("TURN_CREDENTIAL"):
            entry["credential"] = os.getenv("TURN_CREDENTIAL")
        servers.append(entry)
    return {"iceServers": servers}


@app.get("/api/rtc/incoming")
def get_incoming_rtc_call(journey_id: str | None = None, patient_id: str | None = None) -> dict[str, Any]:
    """Allow patient portal/app to poll for active incoming staff calls even after page refresh."""
    for sess in ws_hub.rtc_sessions.values():
        if sess.get("status") not in {"ringing", "active"}:
            continue
        if journey_id and sess.get("journey_id") == journey_id:
            return {"incoming": sess}
        if patient_id and sess.get("patient_id") == patient_id:
            return {"incoming": sess}
    return {"incoming": None}


@app.websocket("/ws/rtc/{journey_id}")
async def rtc_ws(ws: WebSocket, journey_id: str, role: str = "patient") -> None:
    norm_role = "staff" if role == "staff" else "patient"
    other_role = "patient" if norm_role == "staff" else "staff"
    await ws_hub.connect_rtc(journey_id, norm_role, ws)
    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            msg_type = msg.get("type", "")
            payload = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}

            if msg_type == "ping":
                continue

            if msg_type in {"call_request", "offer"} and norm_role == "staff":
                staff_name = payload.get("staff_name") or "Front-Desk Staff"
                patient_id: str | None = None
                patient_journey_ids: list[str] = [journey_id]
                try:
                    with db_session() as conn:
                        jrow = conn.execute(
                            "SELECT patient_id FROM journeys WHERE journey_id = ?",
                            (journey_id,),
                        ).fetchone()
                        if jrow and jrow["patient_id"]:
                            patient_id = jrow["patient_id"]
                            sibling_rows = conn.execute(
                                "SELECT journey_id FROM journeys WHERE patient_id = ? ORDER BY updated_at DESC LIMIT 10",
                                (patient_id,),
                            ).fetchall()
                            for sr in sibling_rows:
                                if sr["journey_id"] not in patient_journey_ids:
                                    patient_journey_ids.append(sr["journey_id"])
                except Exception:
                    pass

                ws_hub.rtc_sessions[journey_id] = {
                    "journey_id": journey_id,
                    "patient_id": patient_id,
                    "staff_name": staff_name,
                    "status": "ringing" if msg_type == "call_request" else "active",
                    "started_at": utc_now_iso(),
                }
                for target_jid in patient_journey_ids:
                    await ws_hub.send_voice(
                        target_jid,
                        "rtc_incoming_call",
                        {"journey_id": journey_id, "patient_id": patient_id, "staff_name": staff_name},
                    )
                await ws_hub.broadcast_supervisor(
                    "rtc_call_started",
                    {"journey_id": journey_id, "patient_id": patient_id, "staff_name": staff_name},
                )
                log_audit(journey_id, "RTC_CALL_STARTED", staff_name, "INFO", {"role": norm_role})

            if msg_type == "answer" and journey_id in ws_hub.rtc_sessions:
                ws_hub.rtc_sessions[journey_id]["status"] = "active"

            if msg_type == "hangup":
                ws_hub.rtc_sessions.pop(journey_id, None)
                await ws_hub.send_rtc_to_role(
                    journey_id,
                    other_role,
                    {"type": "hangup", "role": norm_role, "payload": payload},
                )
                await ws_hub.send_voice(journey_id, "rtc_call_ended", {"journey_id": journey_id, "by": norm_role})
                await ws_hub.broadcast_supervisor("rtc_call_ended", {"journey_id": journey_id, "by": norm_role})
                log_audit(journey_id, "RTC_CALL_ENDED", norm_role, "INFO", {})
                continue

            await ws_hub.send_rtc_to_role(
                journey_id,
                other_role,
                {"type": msg_type, "role": norm_role, "payload": payload},
            )
    except WebSocketDisconnect:
        await ws_hub.disconnect_rtc(journey_id, norm_role, ws)


@app.websocket("/ws/supervisor")
async def supervisor_ws(ws: WebSocket) -> None:
    await ws_hub.connect_supervisor(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        ws_hub.disconnect_supervisor(ws)


@app.websocket("/ws/live/{journey_id}")
async def gemini_live_ws(
    ws: WebSocket,
    journey_id: str,
    language: str = "auto",
    voice: str = "Aoede",
) -> None:
    await ws.accept()
    await relay_gemini_live_session(
        client_ws=ws,
        journey_id=journey_id,
        voice_name=voice,
        language=language,
        ws_hub=ws_hub,
    )


@app.websocket("/ws/twilio/{journey_id}")
async def twilio_media_stream_ws(
    ws: WebSocket,
    journey_id: str,
    language: str = "auto",
    voice: str = "Aoede",
    direction: str = "inbound",
) -> None:
    await relay_twilio_media_stream(
        twilio_ws=ws,
        journey_id=journey_id,
        voice_name=voice,
        language=language,
        direction=direction,
        ws_hub=ws_hub,
    )


@app.websocket("/ws/voice/{journey_id}")
async def voice_ws(ws: WebSocket, journey_id: str) -> None:
    await ws_hub.connect_voice(journey_id, ws)
    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            msg_type = msg.get("type", "turn")

            if msg_type == "ping":
                continue

            if msg_type == "interim":
                await ws_hub.broadcast_supervisor(
                    "interim_transcript",
                    {"journey_id": journey_id, "text": msg.get("text", "")},
                )
                continue

            if msg_type == "barge_in":
                log_audit(journey_id, "VOICE_BARGE_IN", "patient_voice", "INFO", {"event": "Barge-in interrupt over WS"})
                await ws_hub.broadcast_supervisor("barge_in", {"journey_id": journey_id, "timestamp": utc_now_iso()})
                await ws.send_json({"type": "barge_in_ack", "payload": {"journey_id": journey_id}})
                continue

            if msg_type == "turn":
                await ws.send_json({"type": "turn_status", "payload": {"status": "thinking"}})
                res = orchestrator.process_turn(
                    journey_id=journey_id,
                    user_text=msg.get("text", ""),
                    channel=msg.get("channel", "voice"),
                    forced_language=msg.get("language"),
                    interrupted_previous=bool(msg.get("interrupted_previous", False)),
                )
                for tc in res.get("tool_calls", []):
                    await ws.send_json({"type": "tool_event", "payload": tc})
                chunks = _split_tts_chunks(res["reply"])
                for idx, chunk in enumerate(chunks):
                    await ws.send_json(
                        {
                            "type": "tts_chunk",
                            "payload": {
                                "chunk": chunk,
                                "index": idx,
                                "final": idx == len(chunks) - 1,
                                "language": res["language"],
                            },
                        }
                    )
                await ws.send_json({"type": "turn_complete", "payload": res})
                await ws_hub.broadcast_supervisor("turn_complete", res)
                if res.get("escalation"):
                    await ws_hub.broadcast_supervisor("escalation_alert", res["escalation"])
                    await _notify_patient_escalation_telegram(res["escalation"], "created", journey_id=journey_id)
    except WebSocketDisconnect:
        ws_hub.disconnect_voice(journey_id, ws)


JWT_SECRET = os.getenv("COVE_JWT_SECRET", "cove-hospital-ops-dev-jwt-secret-2026")
JWT_ALGO = "HS256"
JWT_EXP_HOURS = 24


class LoginReq(BaseModel):
    email: str
    password: str


class RegisterReq(BaseModel):
    full_name: str
    phone: str
    dob: str
    email: str
    password: str
    preferred_language: str = "en"


def _user_public_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "user_id": row["user_id"],
        "email": row["email"],
        "full_name": row["full_name"],
        "role": row["role"],
        "department": row["department"],
        "patient_id": row.get("patient_id"),
        "phone": row.get("phone"),
    }


def _create_access_token(user: dict[str, Any]) -> str:
    payload = {
        "sub": user["user_id"],
        "email": user["email"],
        "role": user["role"],
        "full_name": user["full_name"],
        "department": user["department"],
        "patient_id": user.get("patient_id"),
        "phone": user.get("phone"),
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXP_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


def _decode_token(authorization: str | None) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1].strip()
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid session token")


@app.get("/api/auth/demo-accounts")
def list_demo_accounts() -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT user_id, email, full_name, role, department, patient_id, phone FROM users ORDER BY user_id"
        ).fetchall()
    return {"accounts": [dict(r) for r in rows]}


def _ensure_user_patient_record(user_row: dict[str, Any]) -> None:
    """Guarantee a logged-in portal patient has a corresponding patients row (survives DB/MediCore syncs)."""
    if user_row.get("role") != "patient":
        return
    pid = user_row.get("patient_id")
    phone = (user_row.get("phone") or "").strip()
    if not pid and not phone:
        return
    with db_session() as conn:
        existing = None
        if pid:
            existing = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (pid,)).fetchone()
        if not existing and phone:
            existing = conn.execute("SELECT * FROM patients WHERE phone = ?", (phone,)).fetchone()
            if existing and existing["patient_id"] != pid:
                conn.execute("UPDATE users SET patient_id = ? WHERE user_id = ?", (existing["patient_id"], user_row["user_id"]))
                user_row["patient_id"] = existing["patient_id"]
        if not existing:
            new_pid = pid or f"PAT-{uuid.uuid4().hex[:6].upper()}"
            dob_val = (user_row.get("dob") or "").strip() or "1990-01-01"
            conn.execute(
                "INSERT INTO patients (patient_id, full_name, phone, dob, gender, preferred_language, "
                "aadhaar_last4, insurance_tpa, emergency_contact_name, emergency_contact_phone, allergies, created_at) "
                "VALUES (?, ?, ?, ?, 'Unspecified', 'en', '', 'Self-Pay', '', '', 'None reported', ?)",
                (new_pid, user_row["full_name"], phone or new_pid, dob_val, utc_now_iso()),
            )
            if not pid:
                conn.execute("UPDATE users SET patient_id = ? WHERE user_id = ?", (new_pid, user_row["user_id"]))
                user_row["patient_id"] = new_pid


@app.post("/api/auth/register")
def register_user(req: RegisterReq) -> dict[str, Any]:
    email = req.email.strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid email is required")
    if len(req.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    digits = "".join(c for c in req.phone if c.isdigit())[-10:]
    if len(digits) != 10:
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit phone number")

    dob_iso, _ = parse_flexible_dob(req.dob, today_str(0), awaiting_dob=True)
    if not dob_iso:
        raise HTTPException(status_code=400, detail="Please enter a valid date of birth (e.g. 14/08/2007)")

    with db_session() as conn:
        existing_user = conn.execute("SELECT user_id FROM users WHERE lower(email) = ?", (email,)).fetchone()
        if existing_user:
            raise HTTPException(status_code=409, detail="An account with this email already exists")

    reg = register_patient(
        full_name=req.full_name.strip(),
        phone=digits,
        dob=dob_iso,
        preferred_language=req.preferred_language,
    )
    patient_id = reg["patient"]["patient_id"]
    uid = f"USR-{uuid.uuid4().hex[:6].upper()}"
    hashed = bcrypt.hashpw(req.password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

    role = "staff" if (email.endswith("@covesupervisor.in") or email.endswith("@covestaff.in")) else "patient"
    dept = "Supervisor Operations" if email.endswith("@covesupervisor.in") else ("Reception Desk" if email.endswith("@covestaff.in") else "Patient Portal")
    try:
        with db_session() as conn:
            conn.execute(
                "INSERT INTO users (user_id, email, full_name, role, department, patient_id, phone, dob, hashed_password, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (uid, email, req.full_name.strip(), role, dept, patient_id, digits, dob_iso, hashed, utc_now_iso()),
            )
            row = dict(conn.execute("SELECT * FROM users WHERE user_id = ?", (uid,)).fetchone())
    except DB_INTEGRITY_ERRORS:
        raise HTTPException(status_code=409, detail="An account with this email or phone already exists")

    user_public = _user_public_dict(row)
    token = _create_access_token(user_public)
    log_audit(None, "PATIENT_PORTAL_REGISTERED", user_public["full_name"], "INFO", {"patient_id": patient_id, "email": email})
    return {"token": token, "user": user_public}


@app.post("/api/auth/login")
def login(req: LoginReq) -> dict[str, Any]:
    email = req.email.strip().lower()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE lower(email) = ?", (email,)).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="Invalid email or password")

    user_row = dict(row)
    if not bcrypt.checkpw(req.password.encode("utf-8"), user_row["hashed_password"].encode("utf-8")):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    _ensure_user_patient_record(user_row)
    user_public = _user_public_dict(user_row)
    token = _create_access_token(user_public)
    log_audit(None, "USER_LOGIN", user_public["full_name"], "INFO", {"role": user_public["role"], "email": user_public["email"]})
    return {"token": token, "user": user_public}


@app.get("/api/auth/me")
def auth_me(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    claims = _decode_token(authorization)
    with db_session() as conn:
        row = conn.execute(
            "SELECT user_id, email, full_name, role, department, patient_id, phone FROM users WHERE user_id = ?",
            (claims["sub"],),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="User no longer exists")
    return {"user": dict(row)}


@app.get("/api/patients/me/summary")
def get_my_patient_summary(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    claims = _decode_token(authorization)
    patient_id = claims.get("patient_id")
    if not patient_id:
        raise HTTPException(status_code=403, detail="Patient account required")
    res = lookup_patient(patient_id=patient_id)
    with db_session() as conn:
        reports = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM billing_and_reports WHERE patient_id = ? ORDER BY updated_at DESC",
                (patient_id,),
            ).fetchall()
        ]
        notifs = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM notifications WHERE patient_id = ? ORDER BY created_at DESC LIMIT 12",
                (patient_id,),
            ).fetchall()
        ]
    return {
        "patient": mask_patient_record(res["patient"]) if res.get("patient") else None,
        "appointments": res.get("appointments", []),
        "reports_and_billing": reports,
        "notifications": notifs,
    }


class ManualRescheduleReq(BaseModel):
    new_date: str
    new_time: str


class ManualCancelReq(BaseModel):
    reason: str = "Patient requested cancellation"


@app.post("/api/appointments/{appointment_id}/reschedule")
async def manual_reschedule_appointment(
    appointment_id: str,
    req: ManualRescheduleReq,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM appointments WHERE appointment_id = ?",
            (appointment_id,),
        ).fetchone()
    if not existing:
        raise HTTPException(status_code=404, detail="Appointment not found")
    if authorization:
        claims = _decode_token(authorization)
        if claims.get("role") == "patient" and claims.get("patient_id") != existing["patient_id"]:
            raise HTTPException(status_code=403, detail="Cannot modify another patient's appointment")

    res = reschedule_appointment(appointment_id=appointment_id, new_date=req.new_date.strip(), new_time=req.new_time.strip())
    if not res.get("ok"):
        raise HTTPException(status_code=409 if res.get("error") == "SLOT_CONFLICT" else 400, detail=res.get("message") or res.get("error") or "Unable to reschedule")
    await ws_hub.broadcast_supervisor("appointment_updated", res["appointment"])
    return res


@app.post("/api/appointments/{appointment_id}/cancel")
async def manual_cancel_appointment(
    appointment_id: str,
    req: ManualCancelReq,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM appointments WHERE appointment_id = ?",
            (appointment_id,),
        ).fetchone()
    if not existing:
        raise HTTPException(status_code=404, detail="Appointment not found")
    if authorization:
        claims = _decode_token(authorization)
        if claims.get("role") == "patient" and claims.get("patient_id") != existing["patient_id"]:
            raise HTTPException(status_code=403, detail="Cannot cancel another patient's appointment")

    res = cancel_appointment(appointment_id=appointment_id, reason=req.reason.strip() or "Patient requested cancellation")
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("error") or "Unable to cancel")
    await ws_hub.broadcast_supervisor("appointment_updated", {"appointment_id": appointment_id, "status": "CANCELLED"})
    return res


@app.get("/api/patients")
def list_all_patients_for_supervisor() -> dict[str, Any]:
    """Return all registered patients with latest AI journey state, record counts, and unlinked calls."""
    with db_session() as conn:
        patient_rows = conn.execute("SELECT * FROM patients ORDER BY created_at DESC").fetchall()
        journey_rows = conn.execute("SELECT * FROM journeys ORDER BY updated_at DESC").fetchall()
        appt_counts = {
            r["patient_id"]: r["cnt"]
            for r in conn.execute("SELECT patient_id, COUNT(*) AS cnt FROM appointments GROUP BY patient_id").fetchall()
        }
        report_counts = {
            r["patient_id"]: r["cnt"]
            for r in conn.execute("SELECT patient_id, COUNT(*) AS cnt FROM billing_and_reports GROUP BY patient_id").fetchall()
        }
        esc_counts = {
            r["patient_id"]: r["cnt"]
            for r in conn.execute(
                "SELECT patient_id, COUNT(*) AS cnt FROM escalations WHERE status = 'OPEN' AND patient_id IS NOT NULL GROUP BY patient_id"
            ).fetchall()
        }

    patient_ids = {r["patient_id"] for r in patient_rows}
    journeys_by_patient: dict[str, list[dict[str, Any]]] = {}
    unlinked_journeys: list[dict[str, Any]] = []
    for jr in journey_rows:
        j = _hydrate_journey_row(jr)
        pid = j.get("patient_id")
        if pid and pid in patient_ids:
            journeys_by_patient.setdefault(pid, []).append(j)
        else:
            unlinked_journeys.append(j)

    items: list[dict[str, Any]] = []
    for pr in patient_rows:
        masked_p = mask_patient_record(dict(pr)) or {}
        pid = masked_p["patient_id"]
        p_journeys = journeys_by_patient.get(pid, [])
        latest_j = p_journeys[0] if p_journeys else None
        items.append(
            {
                "patient": masked_p,
                "latest_journey": latest_j,
                "journey_count": len(p_journeys),
                "appointment_count": appt_counts.get(pid, 0),
                "report_count": report_counts.get(pid, 0),
                "open_escalation_count": esc_counts.get(pid, 0),
            }
        )

    # Surface patients with the most recent AI activity first
    items.sort(
        key=lambda item: (
            1 if item["latest_journey"] else 0,
            (item["latest_journey"] or {}).get("updated_at") or item["patient"].get("created_at") or "",
        ),
        reverse=True,
    )
    return {
        "patients": items,
        "unlinked_journeys": unlinked_journeys[:20],
    }


@app.get("/api/patients/{patient_id}")
def get_patient_supervisor_detail(patient_id: str, journey_id: str | None = None) -> dict[str, Any]:
    """Return full masked EHR records, appointments, billing/reports, journeys, and selected live chat telemetry."""
    with db_session() as conn:
        patient_row = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (patient_id,)).fetchone()
        if not patient_row:
            raise HTTPException(status_code=404, detail="Patient not found")

        appointments = [
            dict(r)
            for r in conn.execute(
                "SELECT a.*, d.name AS doctor_name, d.qualification AS doctor_qualification, d.room_no AS room_no "
                "FROM appointments a JOIN doctors d ON a.doctor_id = d.doctor_id "
                "WHERE a.patient_id = ? ORDER BY a.slot_date DESC, a.slot_time DESC",
                (patient_id,),
            ).fetchall()
        ]
        reports = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM billing_and_reports WHERE patient_id = ? ORDER BY updated_at DESC",
                (patient_id,),
            ).fetchall()
        ]
        notifications = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM notifications WHERE patient_id = ? ORDER BY created_at DESC LIMIT 30",
                (patient_id,),
            ).fetchall()
        ]
        journeys = [
            _hydrate_journey_row(r)
            for r in conn.execute(
                "SELECT * FROM journeys WHERE patient_id = ? ORDER BY updated_at DESC",
                (patient_id,),
            ).fetchall()
        ]
        patient_escalations = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM escalations WHERE patient_id = ? ORDER BY created_at DESC",
                (patient_id,),
            ).fetchall()
        ]

        selected_journey: dict[str, Any] | None = None
        if journey_id:
            selected_journey = next((j for j in journeys if j["journey_id"] == journey_id), None)
        if selected_journey is None and journeys:
            selected_journey = journeys[0]

        telemetry: dict[str, Any] = {
            "turns": [],
            "tool_calls": [],
            "escalations": [],
            "notifications": [],
            "audit_logs": [],
        }
        if selected_journey:
            telemetry = _fetch_journey_telemetry(conn, selected_journey["journey_id"])

    return {
        "patient": mask_patient_record(dict(patient_row)),
        "appointments": appointments,
        "reports_and_billing": reports,
        "notifications": notifications,
        "patient_escalations": patient_escalations,
        "journeys": journeys,
        "selected_journey": selected_journey,
        **telemetry,
    }


class TwilioCallRequest(BaseModel):
    to_phone: str
    journey_id: str | None = None
    patient_id: str | None = None
    language: str = "auto"
    voice: str = "Aoede"
    public_base_url: str | None = None


@app.get("/api/twilio/status")
def twilio_status_endpoint(request: Request) -> dict[str, Any]:
    return get_twilio_status(request)


@app.post("/api/twilio/call")
async def trigger_twilio_call(req: TwilioCallRequest, request: Request) -> dict[str, Any]:
    pub_url = (req.public_base_url or "").strip().rstrip("/") or resolve_public_base_url(request)
    if not pub_url:
        raise HTTPException(
            status_code=400,
            detail="Public HTTPS URL required for Twilio callbacks. Set TWILIO_PUBLIC_BASE_URL in .env (e.g. your ngrok or Render URL).",
        )
    try:
        res = await initiate_twilio_outbound_call(
            to_phone=req.to_phone,
            public_base_url=pub_url,
            journey_id=req.journey_id,
            patient_id=req.patient_id,
            language=req.language,
            voice=req.voice,
        )
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.api_route("/api/twilio/voice", methods=["GET", "POST"])
async def twilio_voice_webhook(
    request: Request,
    journey_id: str | None = None,
    language: str = "auto",
    voice: str = "Aoede",
    direction: str = "inbound",
) -> Response:
    caller_phone: str | None = None
    if request.method == "POST":
        try:
            form = await request.form()
            caller_phone = str(form.get("From") or "").strip() or None
        except Exception:
            caller_phone = None

    jid = ensure_twilio_journey(
        journey_id=journey_id,
        caller_phone=caller_phone,
        language=language,
    )
    pub_url = resolve_public_base_url(request)
    if pub_url:
        ws_base = re.sub(r"^http", "ws", pub_url, count=1)
    else:
        host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").strip()
        ws_base = f"wss://{host}"
    ws_url = f"{ws_base}/ws/twilio/{jid}?language={language}&voice={voice}&direction={direction}"
    twiml = build_twiml_stream_xml(ws_url, greeting_pause=(direction == "outbound"))
    return Response(content=twiml, media_type="application/xml")


@app.post("/api/twilio/status")
async def twilio_call_status_webhook(request: Request, journey_id: str | None = None) -> dict[str, Any]:
    call_status = "unknown"
    call_sid = ""
    try:
        form = await request.form()
        call_status = str(form.get("CallStatus") or "unknown")
        call_sid = str(form.get("CallSid") or "")
    except Exception:
        pass
    if journey_id:
        log_audit(
            journey_id,
            "TWILIO_CALL_STATUS",
            "twilio_voice",
            "INFO",
            {"call_sid": call_sid, "status": call_status},
        )
        await ws_hub.broadcast_supervisor(
            "twilio_call_status",
            {"journey_id": journey_id, "call_sid": call_sid, "status": call_status},
        )
        await ws_hub.send_voice(
            journey_id,
            "twilio_call_status",
            {"journey_id": journey_id, "call_sid": call_sid, "status": call_status},
        )
    return {"ok": True}


if (FRONTEND_V2_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_V2_DIST / "assets")), name="assets")

if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    if FRONTEND_V2_DIST.exists() and (FRONTEND_V2_DIST / "index.html").exists():
        return FileResponse(str(FRONTEND_V2_DIST / "index.html"))
    return FileResponse(str(FRONTEND_DIR / "index.html"))
