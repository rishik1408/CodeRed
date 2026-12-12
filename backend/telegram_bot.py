"""Telegram Bot integration for Asha (ArogyaCare Front-Desk AI) with full parity + proactive appointment reminders."""

from __future__ import annotations

import asyncio
import html
import logging
import re
from datetime import datetime, timedelta
from typing import Any

import httpx

from backend.config import settings, update_env_vars
from backend.db import db_session, today_str, utc_now_iso
from backend.orchestrator import orchestrator, parse_flexible_dob
from backend.synthetic_data import get_telegram_demo_patients
from backend.tools import (
    cancel_appointment,
    check_doctor_availability,
    check_in_and_queue_status,
    get_billing_and_report_status,
    get_departments_and_doctors,
    get_preparation_instructions,
    log_audit,
    lookup_patient,
    send_patient_notification,
    verify_patient_identity,
)
from backend.voice import (
    VoiceNotConfiguredError,
    VoiceUpstreamError,
    synthesize_elevenlabs_tts,
    transcribe_elevenlabs_stt,
)
from backend.ws_hub import ws_hub

logger = logging.getLogger("arogyacare.telegram")

TELEGRAM_API_ROOT = "https://api.telegram.org"

PROCEDURE_QUERY_MAP = {
    "LIPID_FASTING": "fasting lipid profile blood test",
    "ULTRASOUND_ABD": "abdominal ultrasound sonography fasting",
    "MRI_SCAN": "mri scan contrast",
    "ENDOSCOPY_GI": "upper gi endoscopy fasting",
    "TMT_STRESS": "tmt treadmill stress test",
    "XRAY": "x-ray imaging",
}


def persist_telegram_env(bot_token: str | None = None) -> None:
    """Persist TELEGRAM_BOT_TOKEN into local .env (gitignored)."""
    if bot_token is not None:
        update_env_vars({"TELEGRAM_BOT_TOKEN": bot_token})


def _esc(val: Any) -> str:
    return html.escape(str(val or ""), quote=False)


def _strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text or "")


def get_telegram_link(chat_id: str | int) -> dict[str, Any] | None:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM telegram_links WHERE chat_id = ?",
            (str(chat_id),),
        ).fetchone()
    return dict(row) if row else None


def get_telegram_chats_for_patient(patient_id: str) -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM telegram_links WHERE patient_id = ? ORDER BY last_interaction_at DESC",
            (patient_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def upsert_telegram_link(
    chat_id: str | int,
    *,
    username: str | None = None,
    first_name: str | None = None,
    patient_id: str | None = ...,  # type: ignore[assignment]
    active_journey_id: str | None = ...,  # type: ignore[assignment]
    language: str | None = None,
    voice_replies: int | None = None,
    reminders_enabled: int | None = None,
) -> dict[str, Any]:
    cid = str(chat_id)
    now = utc_now_iso()
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM telegram_links WHERE chat_id = ?", (cid,)).fetchone()
        if not existing:
            conn.execute(
                "INSERT INTO telegram_links (chat_id, telegram_username, telegram_first_name, patient_id, active_journey_id, "
                "language, voice_replies, reminders_enabled, last_interaction_at, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    cid,
                    username or "",
                    first_name or "",
                    None if patient_id is ... else patient_id,
                    None if active_journey_id is ... else active_journey_id,
                    language or "auto",
                    0 if voice_replies is None else voice_replies,
                    1 if reminders_enabled is None else reminders_enabled,
                    now,
                    now,
                ),
            )
        else:
            cur = dict(existing)
            new_username = username if username is not None else cur["telegram_username"]
            new_first = first_name if first_name is not None else cur["telegram_first_name"]
            new_pat = cur["patient_id"] if patient_id is ... else patient_id
            new_jrn = cur["active_journey_id"] if active_journey_id is ... else active_journey_id
            new_lang = language if language is not None else cur["language"]
            new_voice = voice_replies if voice_replies is not None else cur["voice_replies"]
            new_rem = reminders_enabled if reminders_enabled is not None else cur["reminders_enabled"]
            conn.execute(
                "UPDATE telegram_links SET telegram_username = ?, telegram_first_name = ?, patient_id = ?, "
                "active_journey_id = ?, language = ?, voice_replies = ?, reminders_enabled = ?, last_interaction_at = ? "
                "WHERE chat_id = ?",
                (new_username, new_first, new_pat, new_jrn, new_lang, new_voice, new_rem, now, cid),
            )
        row = conn.execute("SELECT * FROM telegram_links WHERE chat_id = ?", (cid,)).fetchone()
    return dict(row)


def _prep_snippet(procedure_code: str, hindi: bool = False) -> str:
    if not procedure_code:
        return ""
    query = PROCEDURE_QUERY_MAP.get(procedure_code.upper(), procedure_code.replace("_", " ").lower())
    prep = get_preparation_instructions(query)
    if prep.get("grounded") and prep.get("instructions"):
        top = prep["instructions"][0]
        return top["content_hi"] if hindi else top["content_en"]
    return ""


def _main_menu_keyboard(linked_patient_id: str | None = None, reminders_enabled: bool = True) -> dict[str, Any]:
    rows: list[list[dict[str, str]]] = [
        [
            {"text": "📅 Book Appointment", "callback_data": "cb:prompt:I want to book an appointment"},
            {"text": "🗓 My Appointments", "callback_data": "cb:appts"},
        ],
        [
            {"text": "📍 Check-In & Queue", "callback_data": "cb:checkin"},
            {"text": "🧪 Reports & Bills", "callback_data": "cb:reports"},
        ],
        [
            {"text": "👨‍⚕️ Doctors & Slots", "callback_data": "cb:doctors"},
            {"text": "📋 Prep & Hospital FAQ", "callback_data": "cb:faq"},
        ],
        [
            {
                "text": "🔔 Reminders: ON" if reminders_enabled else "🔕 Reminders: OFF",
                "callback_data": "cb:rem_menu",
            },
            {"text": "🔄 New Chat", "callback_data": "cb:new_chat"},
        ],
    ]
    if not linked_patient_id:
        demo_patients = get_telegram_demo_patients()
        if demo_patients:
            rows.append(
                [
                    {
                        "text": f"👤 Link Demo: {p['full_name'].split()[0]}",
                        "callback_data": f"cb:demo:{p['patient_id']}",
                    }
                    for p in demo_patients
                ]
            )
    return {"inline_keyboard": rows}


def _demo_link_example() -> tuple[str, str, str]:
    demo_patients = get_telegram_demo_patients()
    if demo_patients:
        p = demo_patients[0]
        return p["phone"], p["dob"], p["patient_id"]
    return "9876543210", "1988-05-14", "PAT-1001"


def _reminder_action_keyboard(appt_id: str, procedure_code: str = "", show_reschedule: bool = True) -> dict[str, Any]:
    rows: list[list[dict[str, str]]] = [
        [
            {"text": "✅ Confirm Visit", "callback_data": f"cb:confirm:{appt_id}"},
            {"text": "📍 Check-In Now", "callback_data": f"cb:checkin:{appt_id}"},
        ]
    ]
    second_row: list[dict[str, str]] = []
    if procedure_code:
        second_row.append({"text": "📋 Prep Instructions", "callback_data": f"cb:prep:{procedure_code}"})
    if show_reschedule:
        second_row.append({"text": "🔁 Reschedule", "callback_data": f"cb:resched:{appt_id}"})
    if second_row:
        rows.append(second_row)
    return {"inline_keyboard": rows}


def build_appointment_reminder_message(
    patient: dict[str, Any],
    appt: dict[str, Any],
    stage: str,
    queue_info: dict[str, Any] | None = None,
) -> str:
    """Format an HTML-safe Telegram appointment reminder tailored to its urgency stage."""
    lang = (patient.get("preferred_language") or "en").lower()
    hindi = lang in {"hi", "hinglish"}
    name = _esc(patient.get("full_name") or "Patient")
    doc = _esc(appt.get("doctor_name") or appt.get("doctor_id"))
    dept = _esc(appt.get("department"))
    room = _esc(appt.get("room_no") or "OPD Desk")
    token = _esc(appt.get("token_number") or "-")
    sdate = _esc(appt.get("slot_date"))
    stime = _esc(appt.get("slot_time"))
    appt_id = _esc(appt.get("appointment_id"))
    proc = appt.get("procedure_code") or ""
    prep = _prep_snippet(proc, hindi=hindi)

    if stage == "NO_SHOW_RECOVERY":
        if hindi:
            return (
                f"💛 <b>Missed Appointment Follow-Up — ArogyaCare</b>\n\n"
                f"Namaste <b>{name} ji</b>, aaj aapki <b>{doc}</b> ({dept}) ke saath <b>{stime}</b> ki visit (<code>{appt_id}</code>) miss ho gayi.\n\n"
                f"Kya main aapke liye kal ya agla convenient slot reschedule kar doon? Reply karein ya neeche button dabayein."
            )
        return (
            f"💛 <b>Missed Appointment Follow-Up — ArogyaCare</b>\n\n"
            f"Hello <b>{name}</b>, we noticed you missed your <b>{stime}</b> visit with <b>{doc}</b> ({dept}, Ref <code>{appt_id}</code>).\n\n"
            f"Would you like me to reschedule it for tomorrow or another convenient time? Just reply here or tap below."
        )

    if stage == "30M_IMMINENT":
        q_line = ""
        if queue_info:
            q_line = (
                f"\n🎫 <b>Live Queue:</b> Running token <code>{_esc(queue_info['current_token'])}</code> "
                f"(~{_esc(queue_info['avg_wait_min'])} min wait)"
            )
        return (
            f"⚡ <b>Starting Soon — Head to {room}!</b>\n\n"
            f"<b>{name}</b>, your appointment with <b>{doc}</b> ({dept}) starts at <b>{stime}</b> today.\n"
            f"• <b>Appointment ID:</b> <code>{appt_id}</code>\n"
            f"• <b>OPD Room:</b> {room}\n"
            f"• <b>Your Token:</b> <code>{token}</code>{q_line}\n\n"
            f"Tap <b>Check-In Now</b> when you arrive at the desk!"
        )

    if stage == "SAME_DAY_MORNING":
        q_line = ""
        if queue_info:
            q_line = (
                f"\n• <b>Live OPD Queue:</b> Token <code>{_esc(queue_info['current_token'])}</code> "
                f"({queue_info['waiting_count']} waiting, ~{queue_info['avg_wait_min']} min)"
            )
        prep_block = f"\n\n📋 <b>Preparation Reminder:</b>\n{_esc(prep)}" if prep else ""
        return (
            f"🏥 <b>Today's Appointment Reminder — ArogyaCare</b>\n\n"
            f"Good day <b>{name}</b>! Here is your reminder for <b>today ({sdate}) at {stime}</b>:\n"
            f"• <b>Doctor:</b> {doc} ({dept})\n"
            f"• <b>OPD Room:</b> {room} · <b>Token:</b> <code>{token}</code>\n"
            f"• <b>Ref ID:</b> <code>{appt_id}</code>{q_line}"
            f"{prep_block}\n\n"
            f"🧳 <i>Please arrive 15 mins early with a photo ID, TPA/insurance card ({_esc(patient.get('insurance_tpa', 'Self-Pay'))}), and prior reports.</i>"
        )

    # 24H_PREP or INSTANT_SUMMARY
    header = (
        "🔔 <b>Appointment Reminder — Tomorrow</b>"
        if stage == "24H_PREP"
        else "🔔 <b>Your Appointment Reminder Summary</b>"
    )
    prep_block = f"\n\n📋 <b>Prep Instructions ({_esc(proc)}):</b>\n{_esc(prep)}" if prep else ""
    return (
        f"{header}\n\n"
        f"Hello <b>{name}</b>, don't forget your upcoming visit at <b>ArogyaCare Multispecialty Hospital</b>:\n"
        f"• <b>Date &amp; Time:</b> <b>{sdate} at {stime}</b>\n"
        f"• <b>Doctor:</b> {doc} ({dept})\n"
        f"• <b>OPD Room:</b> {room} · <b>Token:</b> <code>{token}</code>\n"
        f"• <b>Ref ID:</b> <code>{appt_id}</code>"
        f"{prep_block}\n\n"
        f"Reply here anytime to confirm, reschedule, or ask Asha a question!"
    )


class TelegramBotService:
    """Async Telegram long-polling bot + proactive appointment reminder scheduler."""

    def __init__(self) -> None:
        self._client: httpx.AsyncClient | None = None
        self._poll_task: asyncio.Task[None] | None = None
        self._reminder_task: asyncio.Task[None] | None = None
        self._offset: int = 0
        self._running: bool = False
        self._webhook_active: bool = False
        self.bot_username: str | None = None
        self.bot_first_name: str | None = None
        self.last_error: str | None = None
        self.updates_processed: int = 0
        self.reminders_sent: int = 0

    @property
    def is_configured(self) -> bool:
        return bool((settings.telegram_bot_token or "").strip())

    @property
    def is_running(self) -> bool:
        return self._running and (
            self._webhook_active or bool(self._poll_task and not self._poll_task.done())
        )

    def _token(self) -> str:
        return (settings.telegram_bot_token or "").strip()

    def _ensure_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=40.0)
        return self._client

    async def api_call(
        self,
        method: str,
        *,
        json_payload: dict[str, Any] | None = None,
        data: dict[str, Any] | None = None,
        files: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        token = self._token()
        if not token:
            return None
        url = f"{TELEGRAM_API_ROOT}/bot{token}/{method}"
        client = self._ensure_client()
        try:
            if files is not None:
                resp = await client.post(url, data=data or {}, files=files)
            else:
                resp = await client.post(url, json=json_payload or {})
            body = resp.json()
            if not body.get("ok"):
                desc = body.get("description") or f"HTTP {resp.status_code}"
                self.last_error = f"{method}: {desc}"
                logger.warning("Telegram API error on %s: %s", method, desc)
                return None
            self.last_error = None
            return body.get("result")
        except Exception as exc:
            self.last_error = f"{method}: {exc}"
            logger.warning("Telegram request failed on %s: %s", method, exc)
            return None

    async def start(self) -> bool:
        if not self.is_configured:
            return False
        await self.stop()
        me = await self.api_call("getMe")
        if not me:
            return False
        self.bot_username = me.get("username")
        self.bot_first_name = me.get("first_name") or settings.assistant_name
        await self.api_call(
            "setMyCommands",
            json_payload={
                "commands": [
                    {"command": "start", "description": "Welcome & interactive menu"},
                    {"command": "appointments", "description": "View upcoming appointments & reminders"},
                    {"command": "checkin", "description": "Check in & live OPD queue status"},
                    {"command": "reports", "description": "Lab reports & billing status"},
                    {"command": "doctors", "description": "Doctors, fees & open slots"},
                    {"command": "reminders", "description": "Manage appointment reminders"},
                    {"command": "link", "description": "Link patient profile (phone & DOB)"},
                    {"command": "voice", "description": "Toggle voice audio replies"},
                    {"command": "new", "description": "Start a fresh conversation"},
                    {"command": "help", "description": "What Asha can do"},
                ]
            },
        )
        webhook_url = (settings.telegram_webhook_url or "").strip()
        self._running = True
        if webhook_url:
            await self.api_call(
                "setWebhook",
                json_payload={
                    "url": webhook_url,
                    "allowed_updates": ["message", "callback_query"],
                },
            )
            self._webhook_active = True
            self._poll_task = None
            logger.info("Telegram bot started as @%s in WEBHOOK mode -> %s", self.bot_username, webhook_url)
        else:
            await self.api_call("deleteWebhook", json_payload={"drop_pending_updates": False})
            self._webhook_active = False
            self._poll_task = asyncio.create_task(self._poll_loop(), name="telegram-poll")
            logger.info("Telegram bot started as @%s in POLLING mode", self.bot_username)

        self._reminder_task = asyncio.create_task(self._reminder_loop(), name="telegram-reminders")
        return True

    async def stop(self) -> None:
        self._running = False
        self._webhook_active = False
        for task in (self._poll_task, self._reminder_task):
            if task and not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass
        self._poll_task = None
        self._reminder_task = None
        if self._client and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def reload(self, bot_token: str | None) -> dict[str, Any]:
        clean = (bot_token or "").strip() or None
        settings.telegram_bot_token = clean
        persist_telegram_env(clean or "")
        await self.stop()
        if clean:
            await self.start()
        return self.status()

    def status(self) -> dict[str, Any]:
        with db_session() as conn:
            links_count = conn.execute("SELECT COUNT(*) FROM telegram_links").fetchone()[0]
            linked_patients = conn.execute(
                "SELECT COUNT(*) FROM telegram_links WHERE patient_id IS NOT NULL"
            ).fetchone()[0]
            reminders_logged = conn.execute("SELECT COUNT(*) FROM telegram_reminder_logs").fetchone()[0]
        return {
            "configured": self.is_configured,
            "running": self.is_running,
            "mode": "webhook" if self._webhook_active else ("polling" if self.is_running else "stopped"),
            "webhook_url": settings.telegram_webhook_url if self._webhook_active else None,
            "bot_username": self.bot_username,
            "bot_first_name": self.bot_first_name,
            "linked_chats": links_count,
            "linked_patients": linked_patients,
            "reminders_sent_total": reminders_logged,
            "updates_processed": self.updates_processed,
            "last_error": self.last_error,
        }

    async def send_message(
        self,
        chat_id: str | int,
        text: str,
        *,
        reply_markup: dict[str, Any] | None = None,
        parse_mode: str | None = "HTML",
    ) -> dict[str, Any] | None:
        chunks = [text[i : i + 3900] for i in range(0, max(len(text), 1), 3900)]
        last_res = None
        for idx, chunk in enumerate(chunks):
            payload: dict[str, Any] = {
                "chat_id": str(chat_id),
                "text": chunk,
            }
            if parse_mode:
                payload["parse_mode"] = parse_mode
            if reply_markup and idx == len(chunks) - 1:
                payload["reply_markup"] = reply_markup
            res = await self.api_call("sendMessage", json_payload=payload)
            if not res and parse_mode:
                # Retry cleanly without HTML parse_mode if formatting was rejected
                payload.pop("parse_mode", None)
                payload["text"] = _strip_html(chunk)
                res = await self.api_call("sendMessage", json_payload=payload)
            last_res = res
        return last_res

    async def send_voice_reply(self, chat_id: str | int, text: str) -> bool:
        try:
            audio = await synthesize_elevenlabs_tts(text=text)
        except (VoiceNotConfiguredError, VoiceUpstreamError, Exception):
            return False
        res = await self.api_call(
            "sendVoice",
            data={"chat_id": str(chat_id)},
            files={"voice": ("asha_reply.mp3", audio, "audio/mpeg")},
        )
        return bool(res)

    async def download_telegram_file(self, file_id: str) -> tuple[bytes, str] | None:
        info = await self.api_call("getFile", json_payload={"file_id": file_id})
        if not info or not info.get("file_path"):
            return None
        file_path = info["file_path"]
        token = self._token()
        url = f"{TELEGRAM_API_ROOT}/file/bot{token}/{file_path}"
        client = self._ensure_client()
        resp = await client.get(url)
        if resp.status_code >= 400:
            return None
        return resp.content, file_path

    async def _poll_loop(self) -> None:
        while self._running:
            try:
                updates = await self.api_call(
                    "getUpdates",
                    json_payload={
                        "offset": self._offset,
                        "timeout": 20,
                        "allowed_updates": ["message", "callback_query"],
                    },
                )
                if isinstance(updates, list):
                    for upd in updates:
                        upd_id = upd.get("update_id")
                        if isinstance(upd_id, int):
                            self._offset = max(self._offset, upd_id + 1)
                        try:
                            await self.handle_update(upd)
                            self.updates_processed += 1
                        except Exception as exc:
                            logger.exception("Failed handling Telegram update %s: %s", upd_id, exc)
                await asyncio.sleep(max(0.25, settings.telegram_poll_interval_sec))
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.last_error = f"poll_loop: {exc}"
                await asyncio.sleep(3.0)

    async def _reminder_loop(self) -> None:
        # Slight delay on startup before first sweep
        await asyncio.sleep(3.0)
        while self._running:
            try:
                await self.run_reminder_pass()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Reminder loop error: %s", exc)
            await asyncio.sleep(max(10.0, settings.telegram_reminder_interval_sec))

    async def _get_or_create_journey(self, link: dict[str, Any], force_new: bool = False) -> str:
        jid = link.get("active_journey_id")
        if jid and not force_new:
            try:
                j = orchestrator.get_journey(jid)
                if j.get("status") == "ACTIVE" and j.get("current_state") != "ESCALATED_TO_HUMAN":
                    return jid
            except KeyError:
                pass

        patient_id = link.get("patient_id")
        lang = link.get("language") or "auto"
        journey = orchestrator.create_journey(
            channel="telegram",
            language="en" if lang == "auto" else lang,
            patient_id=patient_id,
            pre_verified=bool(patient_id),
        )
        upsert_telegram_link(link["chat_id"], active_journey_id=journey["journey_id"])
        await ws_hub.broadcast_supervisor("journey_created", journey)
        return journey["journey_id"]

    async def _run_asha_turn(
        self,
        link: dict[str, Any],
        user_text: str,
        *,
        chat_id: str | int,
    ) -> dict[str, Any]:
        jid = await self._get_or_create_journey(link)
        forced_lang = None if link.get("language", "auto") == "auto" else link["language"]
        res = orchestrator.process_turn(
            journey_id=jid,
            user_text=user_text,
            channel="telegram",
            forced_language=forced_lang,
        )

        # Auto-link Telegram chat once a caller verifies or registers a patient profile
        if res.get("verified") and res.get("patient_id") and res["patient_id"] != link.get("patient_id"):
            upsert_telegram_link(chat_id, patient_id=res["patient_id"])
            link = get_telegram_link(chat_id) or link

        await ws_hub.broadcast_supervisor("turn_complete", res)
        if res.get("escalation"):
            await ws_hub.broadcast_supervisor("escalation_alert", res["escalation"])

        reply = res["reply"]
        kb: dict[str, Any] | None = None

        # Format safety escalation alerts clearly for Telegram
        if res.get("escalation"):
            esc = res["escalation"]
            reply = (
                f"🚨 <b>PRIORITY TRIAGE ALERT ({_esc(esc.get('escalation_id'))})</b>\n\n"
                f"{_esc(reply)}\n\n"
                f"📞 Emergency Helpline: <b>{_esc(settings.emergency_helpline)}</b>"
            )
        else:
            reply = _esc(reply)

        # Add quick action buttons if an appointment was booked or rescheduled on this turn
        for tc in res.get("tool_calls", []):
            tname = tc.get("tool")
            tres = tc.get("result") or {}
            if tname in {"book_appointment", "reschedule_appointment"} and tres.get("ok") and tres.get("appointment"):
                appt = tres["appointment"]
                proc = appt.get("procedure_code") or ""
                if link.get("reminders_enabled", 1):
                    reply += (
                        f"\n\n🔔 <i>Telegram reminders are armed for your visit "
                        f"({ _esc(appt['slot_date']) } at { _esc(appt['slot_time']) }).</i>"
                    )
                kb = _reminder_action_keyboard(appt["appointment_id"], proc, show_reschedule=True)
                break

        await self.send_message(chat_id, reply, reply_markup=kb)
        if link.get("voice_replies"):
            await self.send_voice_reply(chat_id, res["reply"])
        return res

    async def _send_welcome(self, chat_id: str | int, link: dict[str, Any]) -> None:
        pat_line = ""
        if link.get("patient_id"):
            res = lookup_patient(patient_id=link["patient_id"])
            if res.get("found") and res.get("patient"):
                p = res["patient"]
                appts = [a for a in res.get("appointments", []) if a["status"] in {"BOOKED", "RESCHEDULED", "CHECKED_IN"}]
                pat_line = (
                    f"\n\n✅ <b>Linked Profile:</b> {_esc(p['full_name'])} (<code>{_esc(p['patient_id'])}</code>)\n"
                    f"🗓 <b>Upcoming Appointments:</b> {len(appts)} · 🔔 Reminders: <b>{'ON' if link.get('reminders_enabled', 1) else 'OFF'}</b>\n"
                    f"<i>You don't need to repeat your name or phone number when chatting with Asha!</i>"
                )
        else:
            ex_phone, ex_dob, _ = _demo_link_example()
            pat_line = (
                "\n\n🔐 <b>Quick Patient Link:</b>\n"
                f"Send <code>/link {ex_phone} {ex_dob}</code> or tap a demo profile below so Asha remembers your records &amp; sends appointment reminders automatically!"
            )

        msg = (
            f"👋 <b>Namaste! I'm { _esc(settings.assistant_name) }</b>, your AI Front-Desk Concierge for <b>{ _esc(settings.hospital_name) }</b>.\n\n"
            f"I can help you right here via text or 🎙️ <b>Telegram voice notes</b> (English &amp; Hindi/Hinglish):\n"
            f"• 📅 Book, reschedule, or cancel OPD appointments\n"
            f"• 🔔 Automatic day-before, morning &amp; 30-min reminders with test prep\n"
            f"• 📍 Arrival check-in &amp; live OPD token/queue status\n"
            f"• 🧪 Lab report &amp; billing status\n"
            f"• 📋 Fasting/ultrasound/MRI prep &amp; hospital FAQs\n"
            f"• 🚨 Instant emergency triage handoff to Front Desk"
            f"{pat_line}"
        )
        await self.send_message(
            chat_id,
            msg,
            reply_markup=_main_menu_keyboard(link.get("patient_id"), bool(link.get("reminders_enabled", 1))),
        )

    async def _send_appointments(self, chat_id: str | int, link: dict[str, Any]) -> None:
        pat_id = link.get("patient_id")
        if not pat_id:
            ex_phone, ex_dob, _ = _demo_link_example()
            await self.send_message(
                chat_id,
                "🔐 Please link your patient profile first so I can load your appointments.\n"
                f"Example: <code>/link {ex_phone} {ex_dob}</code> or tap a demo profile below.",
                reply_markup=_main_menu_keyboard(None, bool(link.get("reminders_enabled", 1))),
            )
            return

        res = lookup_patient(patient_id=pat_id)
        appts = res.get("appointments", []) if res.get("found") else []
        if not appts:
            await self.send_message(
                chat_id,
                "📅 You have no appointments on file right now. Just tell me which doctor or department you'd like to book!",
                reply_markup=_main_menu_keyboard(pat_id, bool(link.get("reminders_enabled", 1))),
            )
            return

        active = [a for a in appts if a["status"] in {"BOOKED", "RESCHEDULED", "CHECKED_IN", "NO_SHOW"}]
        display = active[:4] if active else appts[:3]
        header = f"🗓 <b>Your Appointments ({_esc(res['patient']['full_name'])})</b>\n"
        await self.send_message(chat_id, header)

        for a in display:
            badge = {
                "BOOKED": "📅 BOOKED",
                "RESCHEDULED": "🔁 RESCHEDULED",
                "CHECKED_IN": "✅ CHECKED IN",
                "NO_SHOW": "⚠️ MISSED / NO-SHOW",
                "CANCELLED": "❌ CANCELLED",
            }.get(a["status"], a["status"])
            prep_line = f"\n• <b>Prep:</b> <code>{_esc(a['procedure_code'])}</code>" if a.get("procedure_code") else ""
            card = (
                f"<b>{badge}</b> — <code>{_esc(a['appointment_id'])}</code>\n"
                f"• <b>Doctor:</b> {_esc(a.get('doctor_name', a['doctor_id']))} ({_esc(a['department'])})\n"
                f"• <b>Date &amp; Time:</b> {_esc(a['slot_date'])} at {_esc(a['slot_time'])}\n"
                f"• <b>Room:</b> {_esc(a.get('room_no') or 'OPD')} · <b>Token:</b> <code>{_esc(a.get('token_number') or '-')}</code>"
                f"{prep_line}"
            )
            kb = None
            if a["status"] in {"BOOKED", "RESCHEDULED", "NO_SHOW"}:
                kb = {
                    "inline_keyboard": [
                        [
                            {"text": "✅ Confirm", "callback_data": f"cb:confirm:{a['appointment_id']}"},
                            {"text": "📍 Check-In", "callback_data": f"cb:checkin:{a['appointment_id']}"},
                        ],
                        [
                            {"text": "🔁 Reschedule", "callback_data": f"cb:resched:{a['appointment_id']}"},
                            {"text": "❌ Cancel", "callback_data": f"cb:cancel_ask:{a['appointment_id']}"},
                        ],
                    ]
                }
                if a.get("procedure_code"):
                    kb["inline_keyboard"].append(
                        [{"text": "📋 Prep Instructions", "callback_data": f"cb:prep:{a['procedure_code']}"}]
                    )
            await self.send_message(chat_id, card, reply_markup=kb)

    async def _send_reports(self, chat_id: str | int, link: dict[str, Any]) -> None:
        pat_id = link.get("patient_id")
        if not pat_id:
            ex_phone, ex_dob, _ = _demo_link_example()
            await self.send_message(
                chat_id,
                f"🔐 Please link &amp; verify your patient profile first to view billing &amp; lab reports (e.g. <code>/link {ex_phone} {ex_dob}</code>).",
                reply_markup=_main_menu_keyboard(None, bool(link.get("reminders_enabled", 1))),
            )
            return
        res = get_billing_and_report_status(patient_id=pat_id, verified=True)
        recs = res.get("records", [])
        if not recs:
            await self.send_message(chat_id, "🧪 No lab reports or billing records found on file.")
            return
        lines = ["🧪 <b>Verified Lab Reports &amp; Billing</b>\n"]
        for r in recs[:6]:
            amt = f" · ₹{r['amount_inr']}" if r.get("amount_inr") else ""
            lines.append(
                f"• <b>{_esc(r['title'])}</b> [<code>{_esc(r['status'])}</code>{amt}]\n  <i>{_esc(r['summary'])}</i>"
            )
        await self.send_message(chat_id, "\n".join(lines))

    async def _send_doctors(self, chat_id: str | int) -> None:
        docs = get_departments_and_doctors().get("doctors", [])
        avail = check_doctor_availability(slot_date=today_str(0)).get("slots", [])
        lines = ["👨‍⚕️ <b>ArogyaCare Specialists &amp; OPD Schedule</b>\n"]
        for d in docs:
            lines.append(
                f"• <b>{_esc(d['name'])}</b> — {_esc(d['department'])}\n"
                f"  Room {_esc(d['room_no'])} · ₹{_esc(d['consultation_fee'])} · {_esc(d['available_days'])} ({_esc(d['languages'])})"
            )
        if avail:
            lines.append("\n🕒 <b>Earliest Open Slots:</b>")
            for s in avail[:4]:
                lines.append(f"• {_esc(s['slot_date'])} at {_esc(s['slot_time'])} — {_esc(s['doctor_name'])} ({_esc(s['department'])})")
        lines.append("\n<i>Just tell me which department &amp; time you prefer to book!</i>")
        await self.send_message(chat_id, "\n".join(lines))

    async def _send_checkin(self, chat_id: str | int, link: dict[str, Any]) -> None:
        pat_id = link.get("patient_id")
        res = check_in_and_queue_status(patient_id=pat_id)
        checked = res.get("checked_in_appointment")
        queues = res.get("queues", [])
        lines: list[str] = []
        if checked:
            lines.append(
                f"✅ <b>Checked In Successfully!</b>\n"
                f"Appointment <code>{_esc(checked['appointment_id'])}</code> ({_esc(checked['department'])}) · "
                f"Token <code>{_esc(checked.get('token_number') or '-')}</code> at { _esc(checked['slot_time']) }.\n"
            )
        elif not pat_id:
            lines.append("📍 <b>Live Hospital OPD Queues</b> (<i>Link your profile via /link to auto-check in!</i>)\n")
        else:
            lines.append("📍 <b>Live Hospital OPD Queues</b>\n")

        for q in queues[:7]:
            lines.append(
                f"• <b>{_esc(q['department'])}:</b> Now serving <code>{_esc(q['current_token'])}</code> "
                f"({q['waiting_count']} waiting · ~{q['avg_wait_min']} min)"
            )
        await self.send_message(chat_id, "\n".join(lines))

    async def _send_reminders_panel(self, chat_id: str | int, link: dict[str, Any]) -> None:
        enabled = bool(link.get("reminders_enabled", 1))
        pat_id = link.get("patient_id")
        status_txt = "ON 🔔" if enabled else "OFF 🔕"
        pat_note = ""
        if pat_id:
            res = lookup_patient(patient_id=pat_id)
            upcoming = [a for a in res.get("appointments", []) if a["status"] in {"BOOKED", "RESCHEDULED"}]
            pat_note = (
                f"\n• <b>Linked Patient:</b> {_esc(res['patient']['full_name'])} (<code>{_esc(pat_id)}</code>)"
                f"\n• <b>Tracked Visits:</b> {len(upcoming)} upcoming"
            )
        else:
            pat_note = "\n\n⚠️ <i>Link your patient profile first (/link) to receive automatic appointment reminders.</i>"

        msg = (
            f"⏰ <b>Appointment Memory &amp; Proactive Reminders</b>\n\n"
            f"• <b>Status:</b> {status_txt}"
            f"{pat_note}\n\n"
            f"When active, Asha automatically reminds you here on Telegram:\n"
            f"1️⃣ <b>Day-Before + Prep Alert:</b> Doctor, Room, Token &amp; fasting/scan instructions\n"
            f"2️⃣ <b>Same-Day Morning Check:</b> Live queue wait &amp; documents checklist\n"
            f"3️⃣ <b>30-Min Arrival Nudge:</b> 1-tap OPD Check-In button\n"
            f"4️⃣ <b>Missed Visit Recovery:</b> 1-tap reschedule if a slot is missed"
        )
        kb = {
            "inline_keyboard": [
                [
                    {"text": "🔔 Send Reminder Now", "callback_data": "cb:rem_now"},
                    {
                        "text": "🔕 Pause Reminders" if enabled else "🔔 Enable Reminders",
                        "callback_data": "cb:rem_toggle",
                    },
                ],
                [{"text": "🗓 View My Appointments", "callback_data": "cb:appts"}],
            ]
        }
        await self.send_message(chat_id, msg, reply_markup=kb)

    async def _send_instant_reminder_for_link(self, chat_id: str | int, link: dict[str, Any]) -> None:
        pat_id = link.get("patient_id")
        if not pat_id:
            ex_phone, ex_dob, _ = _demo_link_example()
            await self.send_message(
                chat_id,
                f"🔐 Link your profile first (`/link {ex_phone} {ex_dob}` or tap a demo profile) so I know which appointments to remind you about!",
                parse_mode=None,
            )
            return
        res = lookup_patient(patient_id=pat_id)
        if not res.get("found"):
            await self.send_message(chat_id, "Could not find your patient record.")
            return
        patient = res["patient"]
        appts = [a for a in res.get("appointments", []) if a["status"] in {"BOOKED", "RESCHEDULED", "NO_SHOW"}]
        if not appts:
            await self.send_message(chat_id, "📅 You have no active or missed appointments to remind right now.")
            return
        appt = appts[0]
        stage = "NO_SHOW_RECOVERY" if appt["status"] == "NO_SHOW" else "INSTANT_SUMMARY"
        with db_session() as conn:
            q_row = conn.execute(
                "SELECT * FROM department_queues WHERE department = ?",
                (appt["department"],),
            ).fetchone()
        msg = build_appointment_reminder_message(patient, appt, stage, dict(q_row) if q_row else None)
        kb = _reminder_action_keyboard(appt["appointment_id"], appt.get("procedure_code") or "")
        await self.send_message(chat_id, msg, reply_markup=kb)

    async def _handle_link_command(self, chat_id: str | int, args_text: str, link: dict[str, Any]) -> None:
        parts = args_text.strip().split()
        if not parts:
            ex_phone, ex_dob, ex_pid = _demo_link_example()
            await self.send_message(
                chat_id,
                "🔐 <b>Link Your Patient Profile</b>\n\n"
                "Send:\n"
                f"• <code>/link {ex_phone} {ex_dob}</code> (phone + date of birth)\n"
                f"• <code>/link {ex_pid} {ex_dob}</code>\n\n"
                "Or tap a 1-click demo profile below:",
                reply_markup=_main_menu_keyboard(None, bool(link.get("reminders_enabled", 1))),
            )
            return

        identifier = parts[0]
        dob_raw = " ".join(parts[1:]).strip()
        if identifier.upper().startswith("PAT-"):
            lookup = lookup_patient(patient_id=identifier.upper())
        else:
            lookup = lookup_patient(phone=identifier)

        if not lookup.get("found") or not lookup.get("patient"):
            await self.send_message(
                chat_id,
                "❌ I couldn't find a registered patient with that phone number or Patient ID. "
                "Just tell me your name, phone, and DOB in chat to register &amp; book!",
            )
            return

        patient = lookup["patient"]
        if not dob_raw:
            await self.send_message(
                chat_id,
                f"Found profile for <b>{_esc(patient['full_name'])}</b>. For privacy, please also include your date of birth:\n"
                f"Example: <code>/link {_esc(identifier)} 1988-05-14</code>",
            )
            return

        dob_iso, _ = parse_flexible_dob(dob_raw, today_str(0), awaiting_dob=True)
        ver = verify_patient_identity(patient["patient_id"], dob=dob_iso or dob_raw, phone=identifier)
        if not ver.get("verified"):
            await self.send_message(
                chat_id,
                "❌ Date of birth didn't match our record. Please try again with your registered DOB (e.g. <code>14/05/1988</code>).",
            )
            return

        updated = upsert_telegram_link(chat_id, patient_id=patient["patient_id"], active_journey_id=None)
        await self._get_or_create_journey(updated, force_new=True)
        await self.send_message(
            chat_id,
            f"✅ <b>Verified &amp; Linked!</b>\n\n"
            f"Welcome back, <b>{_esc(patient['full_name'])}</b> (<code>{_esc(patient['patient_id'])}</code>).\n"
            f"• Asha now remembers your identity (no need to re-share phone/DOB).\n"
            f"• Proactive Telegram appointment reminders are <b>ENABLED 🔔</b>.",
            reply_markup=_main_menu_keyboard(patient["patient_id"], bool(updated.get("reminders_enabled", 1))),
        )

    async def handle_update(self, update: dict[str, Any]) -> None:
        if "callback_query" in update:
            await self._handle_callback(update["callback_query"])
            return

        msg = update.get("message")
        if not msg:
            return

        chat = msg.get("chat") or {}
        chat_id = chat.get("id")
        if chat_id is None:
            return

        from_user = msg.get("from") or {}
        link = upsert_telegram_link(
            chat_id,
            username=from_user.get("username") or "",
            first_name=from_user.get("first_name") or chat.get("first_name") or "",
        )

        # Handle Telegram Voice Note / Audio Messages
        voice_obj = msg.get("voice") or msg.get("audio")
        if voice_obj and voice_obj.get("file_id"):
            await self.api_call("sendChatAction", json_payload={"chat_id": str(chat_id), "action": "typing"})
            downloaded = await self.download_telegram_file(voice_obj["file_id"])
            if not downloaded:
                await self.send_message(chat_id, "⚠️ I couldn't download that voice message. Please try again or type your request.")
                return
            audio_bytes, file_path = downloaded
            mime = voice_obj.get("mime_type") or ("audio/ogg" if file_path.endswith((".oga", ".ogg")) else "audio/mpeg")
            fname = file_path.split("/")[-1] or "voice.ogg"
            try:
                stt = await transcribe_elevenlabs_stt(
                    audio_bytes=audio_bytes,
                    filename=fname,
                    content_type=mime,
                    language=None if link.get("language", "auto") == "auto" else link["language"],
                )
                transcript = (stt.get("text") or "").strip()
            except VoiceNotConfiguredError:
                await self.send_message(
                    chat_id,
                    "🎙️ Voice transcription requires an ElevenLabs API key on the server. Please type your message instead — Asha understands everything via text too!",
                )
                return
            except Exception as exc:
                await self.send_message(chat_id, f"⚠️ Couldn't transcribe voice note: {_esc(exc)}")
                return

            if not transcript:
                await self.send_message(chat_id, "🎙️ I didn't catch clear speech in that voice note. Could you please repeat or type it?")
                return
            await self.send_message(chat_id, f"🎙️ <i>Heard:</i> “{_esc(transcript)}”")
            await self._run_asha_turn(link, transcript, chat_id=chat_id)
            return

        text = (msg.get("text") or "").strip()
        if not text:
            return

        # Handle Slash Commands
        if text.startswith("/"):
            cmd_part, *rest = text.split(" ", 1)
            cmd = cmd_part.split("@", 1)[0].lower()
            arg = rest[0].strip() if rest else ""

            if cmd in {"/start", "/help", "/menu"}:
                await self._send_welcome(chat_id, link)
                return
            if cmd in {"/appointments", "/myappointments", "/visits"}:
                await self._send_appointments(chat_id, link)
                return
            if cmd in {"/reports", "/billing", "/bills"}:
                await self._send_reports(chat_id, link)
                return
            if cmd in {"/checkin", "/queue"}:
                await self._send_checkin(chat_id, link)
                return
            if cmd in {"/doctors", "/slots", "/schedule"}:
                await self._send_doctors(chat_id)
                return
            if cmd in {"/reminders", "/remind"}:
                if arg.lower() in {"on", "enable", "start"}:
                    link = upsert_telegram_link(chat_id, reminders_enabled=1)
                elif arg.lower() in {"off", "pause", "stop", "disable"}:
                    link = upsert_telegram_link(chat_id, reminders_enabled=0)
                elif arg.lower() in {"now", "test"}:
                    await self._send_instant_reminder_for_link(chat_id, link)
                    return
                await self._send_reminders_panel(chat_id, link)
                return
            if cmd in {"/link", "/login"}:
                await self._handle_link_command(chat_id, arg, link)
                return
            if cmd in {"/unlink", "/logout"}:
                link = upsert_telegram_link(chat_id, patient_id=None, active_journey_id=None)
                await self.send_message(
                    chat_id,
                    "🔓 Unlinked your Telegram chat from the previous patient profile. You can start fresh or link anytime via /link.",
                    reply_markup=_main_menu_keyboard(None, bool(link.get("reminders_enabled", 1))),
                )
                return
            if cmd == "/new":
                await self._get_or_create_journey(link, force_new=True)
                await self.send_message(
                    chat_id,
                    "✨ Started a fresh conversation with Asha! How can I help you today?",
                    reply_markup=_main_menu_keyboard(link.get("patient_id"), bool(link.get("reminders_enabled", 1))),
                )
                return
            if cmd == "/voice":
                if arg.lower() in {"on", "1", "true"}:
                    upsert_telegram_link(chat_id, voice_replies=1)
                    await self.send_message(chat_id, "🔊 Voice replies enabled (Asha will send ElevenLabs voice notes when configured).")
                elif arg.lower() in {"off", "0", "false"}:
                    upsert_telegram_link(chat_id, voice_replies=0)
                    await self.send_message(chat_id, "🔇 Voice replies turned off (text-only mode).")
                else:
                    cur = "ON 🔊" if link.get("voice_replies") else "OFF 🔇"
                    await self.send_message(chat_id, f"Voice audio replies are currently <b>{cur}</b>.\nUse <code>/voice on</code> or <code>/voice off</code>.")
                return
            if cmd == "/lang":
                if arg.lower() in {"en", "hi", "hinglish", "auto"}:
                    upsert_telegram_link(chat_id, language=arg.lower())
                    await self.send_message(chat_id, f"🌐 Language preference set to <code>{_esc(arg.lower())}</code>.")
                else:
                    await self.send_message(chat_id, f"🌐 Current language mode: <code>{_esc(link.get('language', 'auto'))}</code>\nUse <code>/lang en</code>, <code>/lang hi</code>, or <code>/lang auto</code>.")
                return

        await self.api_call("sendChatAction", json_payload={"chat_id": str(chat_id), "action": "typing"})
        await self._run_asha_turn(link, text, chat_id=chat_id)

    async def _handle_callback(self, cb: dict[str, Any]) -> None:
        cb_id = cb.get("id")
        data = cb.get("data") or ""
        msg = cb.get("message") or {}
        chat_id = (msg.get("chat") or {}).get("id")
        if cb_id:
            await self.api_call("answerCallbackQuery", json_payload={"callback_query_id": cb_id})
        if chat_id is None:
            return

        from_user = cb.get("from") or {}
        link = upsert_telegram_link(
            chat_id,
            username=from_user.get("username") or "",
            first_name=from_user.get("first_name") or "",
        )

        if data == "cb:appts":
            await self._send_appointments(chat_id, link)
        elif data == "cb:reports":
            await self._send_reports(chat_id, link)
        elif data == "cb:doctors":
            await self._send_doctors(chat_id)
        elif data == "cb:checkin":
            await self._send_checkin(chat_id, link)
        elif data.startswith("cb:checkin:"):
            await self._send_checkin(chat_id, link)
        elif data == "cb:faq":
            await self.send_message(
                chat_id,
                "📋 <b>Ask Asha About Prep or Hospital Policies</b>\n\n"
                "Try asking:\n"
                "• <i>Fasting instructions for lipid profile?</i>\n"
                "• <i>Ultrasound abdomen preparation?</i>\n"
                "• <i>What are OPD timings and parking details?</i>\n"
                "• <i>Which insurance TPA do you accept?</i>",
            )
        elif data == "cb:rem_menu":
            await self._send_reminders_panel(chat_id, link)
        elif data == "cb:rem_now":
            await self._send_instant_reminder_for_link(chat_id, link)
        elif data == "cb:rem_toggle":
            new_val = 0 if link.get("reminders_enabled", 1) else 1
            updated = upsert_telegram_link(chat_id, reminders_enabled=new_val)
            await self._send_reminders_panel(chat_id, updated)
        elif data == "cb:new_chat":
            await self._get_or_create_journey(link, force_new=True)
            await self.send_message(
                chat_id,
                "✨ Started a fresh Asha conversation! How can I assist you?",
                reply_markup=_main_menu_keyboard(link.get("patient_id"), bool(link.get("reminders_enabled", 1))),
            )
        elif data.startswith("cb:demo:"):
            pat_id = data.split(":", 2)[2]
            lookup = lookup_patient(patient_id=pat_id)
            if lookup.get("found") and lookup.get("patient"):
                updated = upsert_telegram_link(chat_id, patient_id=pat_id, active_journey_id=None)
                await self._get_or_create_journey(updated, force_new=True)
                p = lookup["patient"]
                await self.send_message(
                    chat_id,
                    f"✅ Linked Telegram to <b>{_esc(p['full_name'])}</b> (<code>{_esc(pat_id)}</code>).\n"
                    f"Tap <b>My Appointments</b> or message Asha naturally!",
                    reply_markup=_main_menu_keyboard(pat_id, bool(updated.get("reminders_enabled", 1))),
                )
        elif data.startswith("cb:confirm:"):
            appt_id = data.split(":", 2)[2]
            with db_session() as conn:
                conn.execute(
                    "UPDATE appointments SET no_show_risk = 0.05, notes = COALESCE(notes, '') || ' [Confirmed on Telegram]', updated_at = ? "
                    "WHERE appointment_id = ?",
                    (utc_now_iso(), appt_id),
                )
                row = conn.execute(
                    "SELECT a.*, d.name AS doctor_name, d.room_no FROM appointments a JOIN doctors d ON a.doctor_id = d.doctor_id WHERE appointment_id = ?",
                    (appt_id,),
                ).fetchone()
            log_audit(link.get("active_journey_id"), "APPOINTMENT_CONFIRMED_TELEGRAM", "patient_telegram", "INFO", {"appointment_id": appt_id})
            if row:
                await self.send_message(
                    chat_id,
                    f"✅ <b>Attendance Confirmed!</b>\n"
                    f"We'll see you on <b>{_esc(row['slot_date'])} at {_esc(row['slot_time'])}</b> with <b>{_esc(row['doctor_name'])}</b> "
                    f"(Room {_esc(row['room_no'])}, Token <code>{_esc(row['token_number'])}</code>).",
                )
        elif data.startswith("cb:prep:"):
            code = data.split(":", 2)[2]
            txt = _prep_snippet(code, hindi=(link.get("language") in {"hi", "hinglish"}))
            if txt:
                await self.send_message(chat_id, f"📋 <b>Preparation Guide ({_esc(code)}):</b>\n\n{_esc(txt)}")
            else:
                await self._run_asha_turn(link, f"What is the preparation for {code}?", chat_id=chat_id)
        elif data.startswith("cb:resched:"):
            appt_id = data.split(":", 2)[2]
            await self._run_asha_turn(link, f"I want to reschedule my appointment {appt_id}", chat_id=chat_id)
        elif data.startswith("cb:cancel_ask:"):
            appt_id = data.split(":", 2)[2]
            await self.send_message(
                chat_id,
                f"⚠️ Are you sure you want to cancel appointment <code>{_esc(appt_id)}</code>?",
                reply_markup={
                    "inline_keyboard": [
                        [
                            {"text": "Yes, Cancel It", "callback_data": f"cb:cancel_yes:{appt_id}"},
                            {"text": "Keep Appointment", "callback_data": "cb:appts"},
                        ]
                    ]
                },
            )
        elif data.startswith("cb:cancel_yes:"):
            appt_id = data.split(":", 2)[2]
            c_res = cancel_appointment(appt_id, reason="Cancelled by patient via Telegram")
            if c_res.get("ok"):
                await self.send_message(chat_id, f"❌ Appointment <code>{_esc(appt_id)}</code> has been cancelled and the slot released.")
            else:
                await self.send_message(chat_id, f"⚠️ Could not cancel <code>{_esc(appt_id)}</code>.")
        elif data.startswith("cb:prompt:"):
            prompt_text = data.split(":", 2)[2]
            await self._run_asha_turn(link, prompt_text, chat_id=chat_id)

    async def notify_linked_patient(
        self,
        patient_id: str,
        text: str,
        *,
        reply_markup: dict[str, Any] | None = None,
    ) -> int:
        """Deliver an external message (e.g. Supervisor Proactive Outreach) to any Telegram chats linked to patient_id."""
        if not self.is_configured:
            return 0
        chats = get_telegram_chats_for_patient(patient_id)
        delivered = 0
        for ch in chats:
            res = await self.send_message(ch["chat_id"], text, reply_markup=reply_markup)
            if res:
                delivered += 1
        return delivered

    async def run_reminder_pass(self, now_dt: datetime | None = None) -> list[dict[str, Any]]:
        """Evaluate upcoming/missed appointments for Telegram-linked patients and send due reminders once per stage."""
        current = now_dt or datetime.now()
        today_iso = current.date().isoformat()
        tomorrow_iso = (current.date() + timedelta(days=1)).isoformat()

        with db_session() as conn:
            links = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM telegram_links WHERE patient_id IS NOT NULL AND reminders_enabled = 1"
                ).fetchall()
            ]
            if not links:
                return []

            queues = {
                r["department"]: dict(r)
                for r in conn.execute("SELECT * FROM department_queues").fetchall()
            }
            sent_keys = {
                r[0] for r in conn.execute("SELECT reminder_key FROM telegram_reminder_logs").fetchall()
            }

        dispatched: list[dict[str, Any]] = []

        for link in links:
            pat_id = link["patient_id"]
            lookup = lookup_patient(patient_id=pat_id)
            if not lookup.get("found") or not lookup.get("patient"):
                continue
            patient = lookup["patient"]
            appts = lookup.get("appointments", [])

            for appt in appts:
                appt_id = appt["appointment_id"]
                status = appt["status"]
                stage: str | None = None

                if status == "NO_SHOW":
                    stage = "NO_SHOW_RECOVERY"
                elif status in {"BOOKED", "RESCHEDULED"}:
                    try:
                        appt_dt = datetime.strptime(f"{appt['slot_date']} {appt['slot_time']}", "%Y-%m-%d %H:%M")
                    except ValueError:
                        continue
                    diff_min = (appt_dt - current).total_seconds() / 60.0
                    if 0 <= diff_min <= 45:
                        stage = "30M_IMMINENT"
                    elif appt["slot_date"] == today_iso and diff_min > 45:
                        stage = "SAME_DAY_MORNING"
                    elif appt["slot_date"] == tomorrow_iso or (45 < diff_min <= 30 * 60):
                        stage = "24H_PREP"

                if not stage:
                    continue

                reminder_key = f"{appt_id}:{pat_id}:{stage}"
                if reminder_key in sent_keys:
                    continue

                q_info = queues.get(appt["department"])
                msg = build_appointment_reminder_message(patient, appt, stage, q_info)
                kb = _reminder_action_keyboard(
                    appt_id,
                    appt.get("procedure_code") or "",
                    show_reschedule=True,
                )

                ok = True
                if self.is_configured:
                    res = await self.send_message(link["chat_id"], msg, reply_markup=kb)
                    ok = bool(res)

                if ok:
                    sent_at = utc_now_iso()
                    plain_body = _strip_html(msg)
                    with db_session() as conn:
                        conn.execute(
                            "INSERT OR IGNORE INTO telegram_reminder_logs VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (reminder_key, appt_id, pat_id, link["chat_id"], stage, plain_body, sent_at),
                        )
                    sent_keys.add(reminder_key)
                    send_patient_notification(
                        patient_id=pat_id,
                        channel="telegram",
                        message_type=f"REMINDER_{stage}",
                        body=plain_body,
                    )
                    log_audit(
                        None,
                        f"TELEGRAM_REMINDER_{stage}",
                        "reminder_scheduler",
                        "INFO",
                        {"appointment_id": appt_id, "patient_id": pat_id, "chat_id": link["chat_id"]},
                    )
                    await ws_hub.broadcast_supervisor(
                        "telegram_reminder_sent",
                        {
                            "appointment_id": appt_id,
                            "patient_id": pat_id,
                            "stage": stage,
                            "chat_id": link["chat_id"],
                        },
                    )
                    self.reminders_sent += 1
                    dispatched.append(
                        {
                            "reminder_key": reminder_key,
                            "appointment_id": appt_id,
                            "patient_id": pat_id,
                            "chat_id": link["chat_id"],
                            "stage": stage,
                            "body": plain_body,
                        }
                    )

        return dispatched


telegram_bot = TelegramBotService()
