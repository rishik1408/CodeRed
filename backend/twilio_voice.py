"""Twilio Voice (Inbound/Outbound) + Media Streams <-> Gemini Live bridge."""

from __future__ import annotations

import asyncio
import base64
import html
import json
import logging
import re
import time
import uuid
from typing import Any

import httpx
import numpy as np
import websockets
from fastapi import Request, WebSocket, WebSocketDisconnect

from backend.config import settings
from backend.db import db_session
from backend.gemini_live import (
    ALLOWED_LIVE_VOICES,
    GEMINI_LIVE_WS_URL,
    _build_live_system_instruction,
    _clean_transcript_chunk,
    _execute_live_tool_sync,
    _load_session_context,
    _normalize_model_name,
    _persist_live_turn,
    live_is_configured,
)
from backend.orchestrator import orchestrator
from backend.safety import SafetyAssessment, evaluate_safety
from backend.tools import log_audit

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# G.711 mu-law <-> Linear PCM16 resampling (Python 3.14 safe, no audioop)
# ---------------------------------------------------------------------------

def _build_mulaw_decode_table() -> np.ndarray:
    """Standard ITU-T G.711 mu-law 8-bit -> signed 16-bit PCM lookup table."""
    u = np.arange(256, dtype=np.int32) ^ 0xFF
    sign = (u & 0x80) != 0
    exponent = (u >> 4) & 0x07
    mantissa = u & 0x0F
    sample = ((mantissa << 3) + 0x84) << exponent
    sample -= 0x84
    pcm = np.where(sign, -sample, sample)
    return pcm.astype(np.int16)


_MULAW_DECODE_TABLE = _build_mulaw_decode_table()
_MULAW_BIAS = 0x84
_MULAW_CLIP = 32635


def mulaw_8k_to_pcm16_16k(mulaw_bytes: bytes) -> bytes:
    """Decode 8 kHz G.711 mu-law bytes and upsample 2x to 16 kHz PCM16."""
    if not mulaw_bytes:
        return b""
    idx = np.frombuffer(mulaw_bytes, dtype=np.uint8)
    pcm_8k = _MULAW_DECODE_TABLE[idx].astype(np.float32)
    n = pcm_8k.shape[0]
    if n == 0:
        return b""
    # Linear interpolation 8 kHz -> 16 kHz
    pcm_16k = np.empty(n * 2, dtype=np.float32)
    pcm_16k[0::2] = pcm_8k
    if n > 1:
        pcm_16k[1:-1:2] = 0.5 * (pcm_8k[:-1] + pcm_8k[1:])
    pcm_16k[-1] = pcm_8k[-1]
    return np.clip(pcm_16k, -32768, 32767).astype(np.int16).tobytes()


def pcm16_24k_to_mulaw_8k(pcm_bytes: bytes) -> bytes:
    """Downsample 24 kHz PCM16 3x to 8 kHz and encode as G.711 mu-law."""
    if not pcm_bytes:
        return b""
    usable = len(pcm_bytes) - (len(pcm_bytes) % 2)
    if usable <= 0:
        return b""
    pcm_24k = np.frombuffer(pcm_bytes[:usable], dtype=np.int16)
    usable_3 = (pcm_24k.shape[0] // 3) * 3
    if usable_3 <= 0:
        return b""
    # Box-filter downsample 24 kHz -> 8 kHz
    pcm_8k = pcm_24k[:usable_3].reshape(-1, 3).mean(axis=1)
    samples = np.clip(np.rint(pcm_8k), -32768, 32767).astype(np.int32)

    sign = np.where(samples < 0, 0x80, 0)
    abs_s = np.minimum(np.abs(samples), _MULAW_CLIP) + _MULAW_BIAS

    # Find highest set bit position in [7..14] for exponent [0..7]
    exponent = np.zeros_like(abs_s)
    for exp_val in range(7, 0, -1):
        mask = abs_s >= (1 << (exp_val + 7))
        exponent = np.where((exponent == 0) & mask, exp_val, exponent)

    mantissa = (abs_s >> (exponent + 3)) & 0x0F
    mulaw = (~(sign | (exponent << 4) | mantissa)) & 0xFF
    return mulaw.astype(np.uint8).tobytes()


# ---------------------------------------------------------------------------
# Twilio Configuration & Helpers
# ---------------------------------------------------------------------------

def twilio_is_configured() -> bool:
    return bool(
        settings.twilio_account_sid
        and settings.twilio_auth_token
        and settings.twilio_phone_number
    )


def resolve_public_base_url(request: Request | None = None) -> str | None:
    if settings.twilio_public_base_url:
        return settings.twilio_public_base_url
    if request is not None:
        host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").strip()
        proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").strip()
        if host and not any(local in host for local in ("127.0.0.1", "localhost", "0.0.0.0")):
            return f"{proto}://{host}".rstrip("/")
    return None


def get_twilio_status(request: Request | None = None) -> dict[str, Any]:
    phone = settings.twilio_phone_number or ""
    masked = f"***{phone[-4:]}" if len(phone) >= 4 else phone
    pub_url = resolve_public_base_url(request)
    return {
        "configured": twilio_is_configured(),
        "gemini_live_ready": live_is_configured(),
        "phone_number": masked or None,
        "hospital_phone_number": phone or None,
        "has_public_url": bool(pub_url),
        "public_base_url": pub_url,
    }


def normalize_phone_e164(raw_phone: str) -> str:
    cleaned = re.sub(r"[^\d+]", "", (raw_phone or "").strip())
    if not cleaned:
        raise ValueError("Phone number is required.")
    if cleaned.startswith("+"):
        digits = re.sub(r"\D", "", cleaned)
        if len(digits) < 8:
            raise ValueError("Invalid E.164 phone number.")
        return f"+{digits}"
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) >= 11:
        return f"+{digits}"
    raise ValueError("Enter a valid 10-digit or E.164 phone number (e.g. +919876543210).")


def find_patient_id_by_phone(phone: str) -> str | None:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) < 7:
        return None
    tail = digits[-10:]
    with db_session() as conn:
        rows = conn.execute("SELECT patient_id, phone FROM patients").fetchall()
    for row in rows:
        p_digits = re.sub(r"\D", "", row["phone"] or "")
        if p_digits and (p_digits.endswith(tail) or tail.endswith(p_digits[-10:])):
            return str(row["patient_id"])
    return None


def ensure_twilio_journey(
    *,
    journey_id: str | None = None,
    patient_id: str | None = None,
    caller_phone: str | None = None,
    language: str = "auto",
) -> str:
    if journey_id:
        existing = orchestrator.get_journey(journey_id)
        if existing:
            return journey_id
    resolved_pid = patient_id or (find_patient_id_by_phone(caller_phone) if caller_phone else None)
    created = orchestrator.create_journey(
        channel="voice",
        language=language if language in {"en", "hi", "kn", "auto"} else "auto",
        patient_id=resolved_pid,
    )
    return str(created["journey_id"])


def build_twiml_stream_xml(ws_stream_url: str, greeting_pause: bool = False) -> str:
    safe_url = html.escape(ws_stream_url, quote=True)
    pause_tag = "<Pause length=\"1\"/>" if greeting_pause else ""
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        "<Response>\n"
        f"  {pause_tag}\n"
        "  <Connect>\n"
        f'    <Stream url="{safe_url}" />\n'
        "  </Connect>\n"
        "</Response>"
    )


async def initiate_twilio_outbound_call(
    *,
    to_phone: str,
    public_base_url: str,
    journey_id: str | None = None,
    patient_id: str | None = None,
    language: str = "auto",
    voice: str = "Aoede",
) -> dict[str, Any]:
    if not twilio_is_configured():
        raise RuntimeError(
            "Twilio is not configured. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER to .env."
        )
    if not live_is_configured():
        raise RuntimeError("GEMINI_API_KEY is not configured for Gemini Live voice bridging.")

    normalized_to = normalize_phone_e164(to_phone)
    jid = ensure_twilio_journey(
        journey_id=journey_id,
        patient_id=patient_id,
        caller_phone=normalized_to,
        language=language,
    )
    base = public_base_url.rstrip("/")
    chosen_voice = voice if voice in ALLOWED_LIVE_VOICES else settings.gemini_live_voice
    twiml_url = f"{base}/api/twilio/voice?journey_id={jid}&language={language}&voice={chosen_voice}&direction=outbound"
    status_url = f"{base}/api/twilio/status?journey_id={jid}"

    api_url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Calls.json"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            api_url,
            auth=(settings.twilio_account_sid or "", settings.twilio_auth_token or ""),
            data={
                "To": normalized_to,
                "From": settings.twilio_phone_number or "",
                "Url": twiml_url,
                "StatusCallback": status_url,
                "StatusCallbackEvent": ["initiated", "ringing", "answered", "completed"],
            },
        )
    if resp.status_code >= 400:
        detail = resp.text[:400]
        try:
            detail = resp.json().get("message") or detail
        except Exception:
            pass
        raise RuntimeError(f"Twilio API error ({resp.status_code}): {detail}")

    data = resp.json()
    log_audit(
        jid,
        "TWILIO_OUTBOUND_CALL",
        "twilio_voice",
        "INFO",
        {"call_sid": data.get("sid"), "to": f"***{normalized_to[-4:]}", "status": data.get("status")},
    )
    return {
        "ok": True,
        "call_sid": data.get("sid"),
        "status": data.get("status", "queued"),
        "journey_id": jid,
        "to": normalized_to,
    }


# ---------------------------------------------------------------------------
# Twilio Media Streams <-> Gemini Live WebSocket Bridge
# ---------------------------------------------------------------------------

async def relay_twilio_media_stream(
    twilio_ws: WebSocket,
    journey_id: str,
    voice_name: str | None = None,
    language: str = "auto",
    direction: str = "inbound",
    ws_hub: Any = None,
) -> None:
    """Bridge Twilio Media Streams (8kHz mu-law) with Gemini Live (16k/24k PCM)."""
    await twilio_ws.accept()

    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        logger.warning("Twilio stream rejected: GEMINI_API_KEY missing")
        await twilio_ws.close(code=1011)
        return

    ctx = await asyncio.to_thread(_load_session_context, journey_id)
    if not ctx:
        logger.warning("Twilio stream rejected: journey %s not found", journey_id)
        await twilio_ws.close(code=1008)
        return

    chosen_voice = (
        voice_name
        if voice_name in ALLOWED_LIVE_VOICES
        else (settings.gemini_live_voice if settings.gemini_live_voice in ALLOWED_LIVE_VOICES else "Aoede")
    )
    model = _normalize_model_name(settings.gemini_live_model)
    sys_prompt = _build_live_system_instruction(ctx, language)

    setup_payload = {
        "setup": {
            "model": model,
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "temperature": 0.2,
                "thinkingConfig": {"thinkingBudget": 0},
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {"voiceName": chosen_voice},
                    }
                },
            },
            "systemInstruction": {"parts": [{"text": sys_prompt}]},
            "inputAudioTranscription": {},
            "outputAudioTranscription": {},
            "realtimeInputConfig": {
                "automaticActivityDetection": {
                    "disabled": False,
                    "startOfSpeechSensitivity": "START_SENSITIVITY_HIGH",
                    "endOfSpeechSensitivity": "END_SENSITIVITY_HIGH",
                    "prefixPaddingMs": 40,
                    "silenceDurationMs": 80,
                },
                "activityHandling": "START_OF_ACTIVITY_INTERRUPTS",
                "turnCoverage": "TURN_INCLUDES_ONLY_ACTIVITY",
            },
            "tools": [{"functionDeclarations": _live_tool_declarations()}],
        }
    }

    upstream_url = f"{GEMINI_LIVE_WS_URL}?key={api_key}"
    stream_meta: dict[str, Any] = {"stream_sid": None, "call_sid": None}
    state = {
        "in_buf": "",
        "out_buf": "",
        "turn_t0": time.perf_counter(),
        "safety_checked_in": "",
        "lang": language if language in {"hi", "kn"} else "en",
    }
    stop_event = asyncio.Event()

    try:
        async with websockets.connect(upstream_url, max_size=8 * 1024 * 1024, open_timeout=10) as gemini_ws:
            await gemini_ws.send(json.dumps(setup_payload))
            await asyncio.wait_for(gemini_ws.recv(), timeout=10)
            logger.info("Twilio<->Gemini Live session ready for %s (%s)", journey_id, direction)

            async def handle_safety_escalation(text: str, safety: SafetyAssessment) -> None:
                if safety.action == "ALLOW":
                    return
                res_bundle = await asyncio.to_thread(
                    _execute_live_tool_sync, journey_id, "check_safety_and_escalate", {"utterance": text}
                )
                esc = res_bundle.get("escalation")
                if esc and ws_hub is not None:
                    await ws_hub.broadcast_supervisor("escalation_alert", esc)
                    await ws_hub.send_voice(journey_id, "escalation_alert", esc)
                updated_j = orchestrator.get_journey(journey_id)
                if updated_j and ws_hub is not None:
                    await ws_hub.broadcast_supervisor("journey_updated", updated_j)
                    await ws_hub.send_voice(journey_id, "twilio_journey_update", updated_j)

            async def twilio_to_gemini() -> None:
                try:
                    while not stop_event.is_set():
                        raw = await twilio_ws.receive_text()
                        evt = json.loads(raw)
                        event_type = evt.get("event")

                        if event_type == "start":
                            start_info = evt.get("start") or {}
                            stream_meta["stream_sid"] = start_info.get("streamSid")
                            stream_meta["call_sid"] = start_info.get("callSid")
                            log_audit(
                                journey_id,
                                "TWILIO_STREAM_STARTED",
                                "twilio_voice",
                                "INFO",
                                {"stream_sid": stream_meta["stream_sid"], "direction": direction},
                            )
                            if ws_hub is not None:
                                status_evt = {
                                    "journey_id": journey_id,
                                    "call_sid": stream_meta["call_sid"],
                                    "status": "in-progress",
                                    "direction": direction,
                                }
                                await ws_hub.send_voice(journey_id, "twilio_call_status", status_evt)
                                await ws_hub.broadcast_supervisor("twilio_call_status", status_evt)
                                j_now = orchestrator.get_journey(journey_id)
                                if j_now:
                                    await ws_hub.broadcast_supervisor("journey_updated", j_now)
                            greeting_prompt = (
                                "The patient just answered your outbound hospital phone call. Greet them warmly as Asha and briefly ask how you can help."
                                if direction == "outbound"
                                else "A caller just connected on the hospital phone line. Greet them warmly as Asha and ask how you can help today."
                            )
                            await gemini_ws.send(json.dumps({
                                "clientContent": {
                                    "turns": [{"role": "user", "parts": [{"text": greeting_prompt}]}],
                                    "turnComplete": True,
                                }
                            }))

                        elif event_type == "media":
                            payload_b64 = (evt.get("media") or {}).get("payload")
                            if not payload_b64:
                                continue
                            mulaw_bytes = base64.b64decode(payload_b64)
                            pcm_16k = mulaw_8k_to_pcm16_16k(mulaw_bytes)
                            if pcm_16k:
                                state["turn_t0"] = time.perf_counter()
                                await gemini_ws.send(json.dumps({
                                    "realtimeInput": {
                                        "mediaChunks": [{
                                            "mimeType": "audio/pcm;rate=16000",
                                            "data": base64.b64encode(pcm_16k).decode("ascii"),
                                        }]
                                    }
                                }))

                        elif event_type == "stop":
                            stop_event.set()
                            break
                except WebSocketDisconnect:
                    stop_event.set()
                except Exception as exc:
                    logger.debug("twilio_to_gemini ended: %s", exc)
                    stop_event.set()

            async def gemini_to_twilio() -> None:
                try:
                    async for raw_msg in gemini_ws:
                        if stop_event.is_set():
                            break
                        pkt = json.loads(raw_msg)
                        sc = pkt.get("serverContent")
                        if sc:
                            if sc.get("interrupted") and stream_meta["stream_sid"]:
                                await twilio_ws.send_json({
                                    "event": "clear",
                                    "streamSid": stream_meta["stream_sid"],
                                })
                                if state["out_buf"].strip():
                                    await asyncio.to_thread(
                                        _persist_live_turn, journey_id, "assistant", state["out_buf"], state["lang"], True, 0.0
                                    )
                                    state["out_buf"] = ""
                                    state["safety_checked_in"] = ""

                            in_tr = sc.get("inputTranscription")
                            if in_tr and in_tr.get("text"):
                                delta = _clean_transcript_chunk(in_tr["text"], language)
                                if delta.strip():
                                    state["in_buf"] = f"{state['in_buf']}{delta}"
                                    if language != "en" and any("\u0900" <= ch <= "\u097f" for ch in delta):
                                        state["lang"] = "hi"
                                    cur_in = state["in_buf"].strip()
                                    if len(cur_in) >= 8 and cur_in != state["safety_checked_in"]:
                                        sf = evaluate_safety(cur_in)
                                        if sf.action in {"ESCALATE_CRITICAL", "BLOCK_PRIVACY_OR_INJECTION"}:
                                            state["safety_checked_in"] = cur_in
                                            await handle_safety_escalation(cur_in, sf)

                            out_tr = sc.get("outputTranscription")
                            if out_tr and out_tr.get("text"):
                                state["out_buf"] = f"{state['out_buf']}{out_tr['text']}"
                                if ws_hub is not None:
                                    await ws_hub.send_voice(
                                        journey_id,
                                        "twilio_transcript",
                                        {
                                            "speaker": "assistant",
                                            "text": state["out_buf"].strip(),
                                            "finished": bool(out_tr.get("finished")),
                                        },
                                    )

                            mt = sc.get("modelTurn") or {}
                            for part in mt.get("parts") or []:
                                inline = part.get("inlineData")
                                if inline and inline.get("data") and "audio" in (inline.get("mimeType") or ""):
                                    if stream_meta["stream_sid"]:
                                        pcm_24k = base64.b64decode(inline["data"])
                                        mulaw_8k = pcm16_24k_to_mulaw_8k(pcm_24k)
                                        if mulaw_8k:
                                            await twilio_ws.send_json({
                                                "event": "media",
                                                "streamSid": stream_meta["stream_sid"],
                                                "media": {"payload": base64.b64encode(mulaw_8k).decode("ascii")},
                                            })

                            if sc.get("turnComplete") or sc.get("generationComplete"):
                                latency_ms = (time.perf_counter() - state["turn_t0"]) * 1000.0
                                in_done = state["in_buf"].strip()
                                out_done = state["out_buf"].strip()
                                if in_done:
                                    await asyncio.to_thread(_persist_live_turn, journey_id, "patient", in_done, state["lang"])
                                    sf_fin = evaluate_safety(in_done)
                                    if sf_fin.action != "ALLOW" and in_done != state["safety_checked_in"]:
                                        await handle_safety_escalation(in_done, sf_fin)
                                if out_done:
                                    await asyncio.to_thread(
                                        _persist_live_turn, journey_id, "assistant", out_done, state["lang"], False, latency_ms
                                    )
                                updated_j = orchestrator.get_journey(journey_id)
                                if ws_hub is not None:
                                    if updated_j:
                                        await ws_hub.broadcast_supervisor("journey_updated", updated_j)
                                    await ws_hub.send_voice(
                                        journey_id,
                                        "twilio_turn_complete",
                                        {
                                            "journey_id": journey_id,
                                            "input_text": in_done,
                                            "output_text": out_done,
                                            "latency_ms": round(latency_ms, 2),
                                            "journey": updated_j,
                                        },
                                    )
                                state["in_buf"] = ""
                                state["out_buf"] = ""
                                state["safety_checked_in"] = ""

                        tool_call = pkt.get("toolCall")
                        if tool_call and tool_call.get("functionCalls"):
                            fn_responses = []
                            for fc in tool_call["functionCalls"]:
                                fc_id = fc.get("id") or f"fc-{uuid.uuid4().hex[:6]}"
                                fc_name = fc.get("name") or ""
                                fc_args = fc.get("args") or {}
                                exec_out = await asyncio.to_thread(_execute_live_tool_sync, journey_id, fc_name, fc_args)
                                if ws_hub is not None:
                                    for tev in exec_out.get("tool_events") or []:
                                        await ws_hub.send_voice(journey_id, "tool_event", tev)
                                if exec_out.get("escalation") and ws_hub is not None:
                                    await ws_hub.broadcast_supervisor("escalation_alert", exec_out["escalation"])
                                    await ws_hub.send_voice(journey_id, "escalation_alert", exec_out["escalation"])
                                fn_responses.append({
                                    "id": fc_id,
                                    "name": fc_name,
                                    "response": {"output": exec_out["tool_result"]},
                                })
                            await gemini_ws.send(json.dumps({
                                "toolResponse": {"functionResponses": fn_responses}
                            }))
                            updated_j = orchestrator.get_journey(journey_id)
                            if updated_j and ws_hub is not None:
                                await ws_hub.broadcast_supervisor("journey_updated", updated_j)
                                await ws_hub.send_voice(journey_id, "twilio_journey_update", updated_j)
                except Exception as exc:
                    logger.warning("gemini_to_twilio closed for %s: %s", journey_id, exc)
                    stop_event.set()

            await asyncio.gather(twilio_to_gemini(), gemini_to_twilio())
    except Exception as exc:
        logger.warning("Twilio<->Gemini Live session error for %s: %s", journey_id, exc)
    finally:
        if ws_hub is not None:
            try:
                end_evt = {
                    "journey_id": journey_id,
                    "call_sid": stream_meta.get("call_sid"),
                    "status": "completed",
                }
                await ws_hub.send_voice(journey_id, "twilio_call_status", end_evt)
                await ws_hub.broadcast_supervisor("twilio_call_status", end_evt)
            except Exception:
                pass
        try:
            await twilio_ws.close()
        except Exception:
            pass
