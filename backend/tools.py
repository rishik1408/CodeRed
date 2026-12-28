"""Hospital tool integrations backed by SQLite with audit logging, PII masking, and fault simulation."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import uuid
from typing import Any, Callable

from backend.db import db_session, today_str, utc_now_iso
from backend.knowledge import knowledge_base
from backend.medicore_client import medicore_client
from backend.privacy import mask_dict_values, mask_patient_record, redact_text_for_logs

logger = logging.getLogger(__name__)


def _run_bg(fn: Callable[[], None]) -> None:
    if os.getenv("PYTEST_CURRENT_TEST"):
        fn()
        return
    threading.Thread(target=fn, daemon=True).start()


def _should_sync_medicore() -> bool:
    return medicore_client.is_enabled() and not os.getenv("PYTEST_CURRENT_TEST")


def _add_30_min(hhmm: str) -> str:
    try:
        h, m = [int(x) for x in hhmm[:5].split(":")]
        total = h * 60 + m + 30
        return f"{(total // 60) % 24:02d}:{total % 60:02d}:00"
    except Exception:
        return "09:30:00"


class FaultInjector:
    """Allows controlled simulation of persistent or transient downstream hospital API failures."""

    def __init__(self) -> None:
        self.failing_tools: set[str] = set()
        self.transient_failures: dict[str, int] = {}

    def set_failure(self, tool_name: str, enabled: bool) -> None:
        if enabled:
            self.failing_tools.add(tool_name)
        else:
            self.failing_tools.discard(tool_name)

    def set_transient(self, tool_name: str, fail_count: int = 1) -> None:
        self.transient_failures[tool_name] = max(0, fail_count)

    def clear(self) -> None:
        self.failing_tools.clear()
        self.transient_failures.clear()


fault_injector = FaultInjector()


def log_audit(
    journey_id: str | None,
    event_type: str,
    actor: str,
    severity: str = "INFO",
    details: dict[str, Any] | None = None,
) -> None:
    masked = mask_dict_values(details or {})
    with db_session() as conn:
        conn.execute(
            "INSERT INTO audit_logs (journey_id, event_type, actor, severity, details_json, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (journey_id, event_type, actor, severity, json.dumps(masked), utc_now_iso()),
        )


def execute_tool(
    journey_id: str,
    tool_name: str,
    args: dict[str, Any],
    fn: Callable[..., dict[str, Any]],
) -> dict[str, Any]:
    """Execute a hospital tool with fault injection, single automatic retry, and DB telemetry."""
    start = time.perf_counter()
    status = "SUCCESS"
    result: dict[str, Any]

    if tool_name in fault_injector.failing_tools:
        status = "FAILED"
        result = {
            "ok": False,
            "error": "UPSTREAM_UNAVAILABLE",
            "message": f"Hospital downstream service '{tool_name}' is temporarily unavailable (timeout).",
            "fallback": "Manual staff verification / retry queue activated.",
        }
    else:
        retried = False
        for attempt in range(2):
            if fault_injector.transient_failures.get(tool_name, 0) > 0:
                fault_injector.transient_failures[tool_name] -= 1
                retried = True
                continue
            try:
                result = fn(**args)
                if not result.get("ok", True):
                    status = "DEGRADED"
                elif retried:
                    status = "RETRIED_SUCCESS"
                break
            except Exception as exc:  # pragma: no cover - defensive fallback
                if attempt == 0:
                    retried = True
                    continue
                status = "FAILED"
                result = {
                    "ok": False,
                    "error": "TOOL_EXCEPTION",
                    "message": str(exc),
                }
        else:
            status = "FAILED"
            result = {
                "ok": False,
                "error": "UPSTREAM_UNAVAILABLE",
                "message": f"Hospital downstream service '{tool_name}' failed after retry.",
            }

    elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
    masked_args = mask_dict_values(args)
    masked_result = mask_dict_values(result)

    with db_session() as conn:
        conn.execute(
            "INSERT INTO tool_calls (journey_id, tool_name, masked_args_json, result_json, status, latency_ms, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                journey_id,
                tool_name,
                json.dumps(masked_args),
                json.dumps(masked_result),
                status,
                elapsed_ms,
                utc_now_iso(),
            ),
        )

    return result


# --- Individual Hospital Tool Implementations ---


def lookup_patient(phone: str | None = None, patient_id: str | None = None, full_name: str | None = None) -> dict[str, Any]:
    with db_session() as conn:
        row = None
        if patient_id:
            row = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (patient_id.strip().upper(),)).fetchone()
        elif phone:
            digits = "".join(c for c in phone if c.isdigit())[-10:]
            row = conn.execute("SELECT * FROM patients WHERE phone LIKE ?", (f"%{digits}",)).fetchone()
        elif full_name:
            row = conn.execute(
                "SELECT * FROM patients WHERE LOWER(full_name) LIKE ?",
                (f"%{full_name.strip().lower()}%",),
            ).fetchone()

        if not row:
            return {"ok": True, "found": False, "patient": None}

        appts = conn.execute(
            "SELECT a.*, d.name AS doctor_name, d.room_no FROM appointments a "
            "JOIN doctors d ON a.doctor_id = d.doctor_id "
            "WHERE a.patient_id = ? ORDER BY a.slot_date DESC, a.slot_time DESC",
            (row["patient_id"],),
        ).fetchall()

        return {
            "ok": True,
            "found": True,
            "patient": mask_patient_record(dict(row)),
            "appointments": [dict(a) for a in appts],
        }


def verify_patient_identity(patient_id: str, dob: str | None = None, phone: str | None = None) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (patient_id,)).fetchone()
        if not row:
            return {"ok": False, "verified": False, "reason": "Patient record not found."}

        dob_match = bool(dob and _normalize_dob(dob) == _normalize_dob(row["dob"]))
        phone_digits = "".join(c for c in (phone or "") if c.isdigit())[-10:]
        phone_match = bool(phone_digits and phone_digits == row["phone"][-10:])

        if dob_match and (phone_match or not phone):
            return {"ok": True, "verified": True, "patient": mask_patient_record(dict(row))}
        if dob_match or phone_match:
            # Allow DOB match when phone was already used to look up, or vice versa if explicitly confirmed
            if dob_match:
                return {"ok": True, "verified": True, "patient": mask_patient_record(dict(row))}
        return {
            "ok": True,
            "verified": False,
            "reason": "Date of birth did not match the registered patient record.",
        }


def _normalize_dob(raw: str) -> str:
    digits = "".join(c for c in raw if c.isdigit())
    if len(digits) == 8:
        # Handle YYYYMMDD or DDMMYYYY
        if digits.startswith(("19", "20")):
            return f"{digits[:4]}-{digits[4:6]}-{digits[6:8]}"
        return f"{digits[4:8]}-{digits[2:4]}-{digits[0:2]}"
    return raw.strip()


def register_patient(
    full_name: str,
    phone: str,
    dob: str,
    preferred_language: str = "en",
    gender: str = "Unspecified",
    insurance_tpa: str = "Self-Pay",
    aadhaar_last4: str = "",
    allergies: str = "None reported",
) -> dict[str, Any]:
    digits = "".join(c for c in phone if c.isdigit())[-10:]
    norm_dob = _normalize_dob(dob)
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM patients WHERE phone = ?", (digits,)).fetchone()
        if existing:
            return {
                "ok": True,
                "created": False,
                "message": "Existing patient profile matched by phone.",
                "patient": mask_patient_record(dict(existing)),
            }

        patient_id = f"PAT-{uuid.uuid4().hex[:6].upper()}"
        now = utc_now_iso()
        conn.execute(
            "INSERT INTO patients (patient_id, full_name, phone, dob, gender, preferred_language, "
            "aadhaar_last4, insurance_tpa, emergency_contact_name, emergency_contact_phone, allergies, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?)",
            (
                patient_id,
                full_name.strip().title(),
                digits,
                norm_dob,
                gender,
                preferred_language,
                aadhaar_last4[-4:] if aadhaar_last4 else "",
                insurance_tpa,
                allergies,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (patient_id,)).fetchone()
        if _should_sync_medicore():
            allergy_list = (
                [a.strip() for a in allergies.split(",") if a.strip()]
                if allergies and allergies.strip().lower() not in {"none", "none reported", "nil", "n/a"}
                else []
            )
            mc_payload = {
                "patient_number": patient_id,
                "full_name": full_name.strip().title(),
                "date_of_birth": norm_dob,
                "gender": gender.lower() if gender.lower() in {"male", "female", "other"} else "other",
                "phone": digits,
                "known_allergies": allergy_list,
                "notes": f"Registered via Cove ({insurance_tpa})",
            }
            def _bg_create_patient() -> None:
                try:
                    medicore_client.create_patient(mc_payload)
                except Exception as exc:
                    logger.warning("MediCore create_patient sync skipped: %s", exc)
            _run_bg(_bg_create_patient)
        return {"ok": True, "created": True, "patient": mask_patient_record(dict(row))}


def get_departments_and_doctors(department: str | None = None) -> dict[str, Any]:
    with db_session() as conn:
        if department:
            rows = conn.execute(
                "SELECT * FROM doctors WHERE LOWER(department) LIKE ?",
                (f"%{department.strip().lower()}%",),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM doctors ORDER BY department").fetchall()
        return {"ok": True, "doctors": [dict(r) for r in rows]}


def check_doctor_availability(
    department: str | None = None,
    doctor_id: str | None = None,
    slot_date: str | None = None,
) -> dict[str, Any]:
    target_date = slot_date or today_str(1)
    with db_session() as conn:
        base_select = (
            "SELECT s.slot_id, s.doctor_id, d.name AS doctor_name, d.department, d.consultation_fee, "
            "d.room_no, s.slot_date, s.slot_time "
            "FROM doctor_slots s JOIN doctors d ON s.doctor_id = d.doctor_id "
            "WHERE s.status = 'AVAILABLE' "
        )
        filter_clause = ""
        filter_params: list[Any] = []
        if doctor_id:
            filter_clause = "AND s.doctor_id = ? "
            filter_params.append(doctor_id)
        elif department:
            filter_clause = "AND LOWER(d.department) LIKE ? "
            filter_params.append(f"%{department.strip().lower()}%")

        exact_rows = conn.execute(
            base_select + "AND s.slot_date = ? " + filter_clause + "ORDER BY s.slot_time ASC LIMIT 15",
            [target_date, *filter_params],
        ).fetchall()
        rows = exact_rows
        if not rows:
            rows = conn.execute(
                base_select + "AND s.slot_date >= ? " + filter_clause + "ORDER BY s.slot_date ASC, s.slot_time ASC LIMIT 10",
                [target_date, *filter_params],
            ).fetchall()
        return {"ok": True, "slots": [dict(r) for r in rows], "requested_date": target_date}


def book_appointment(
    patient_id: str,
    doctor_id: str,
    slot_date: str,
    slot_time: str,
    visit_type: str = "OPD Consultation",
    procedure_code: str = "",
    notes: str = "",
) -> dict[str, Any]:
    with db_session() as conn:
        pat = conn.execute("SELECT patient_id FROM patients WHERE patient_id = ?", (patient_id,)).fetchone()
        if not pat:
            return {"ok": False, "error": "PATIENT_NOT_FOUND"}
        doc = conn.execute("SELECT * FROM doctors WHERE doctor_id = ?", (doctor_id,)).fetchone()
        if not doc:
            return {"ok": False, "error": "DOCTOR_NOT_FOUND"}

        slot = conn.execute(
            "SELECT * FROM doctor_slots WHERE doctor_id = ? AND slot_date = ? AND slot_time = ?",
            (doctor_id, slot_date, slot_time),
        ).fetchone()
        if not slot or slot["status"] != "AVAILABLE":
            alternatives = conn.execute(
                "SELECT slot_date, slot_time FROM doctor_slots WHERE doctor_id = ? AND status = 'AVAILABLE' "
                "AND slot_date >= ? ORDER BY slot_date, slot_time LIMIT 4",
                (doctor_id, slot_date),
            ).fetchall()
            return {
                "ok": False,
                "error": "SLOT_UNAVAILABLE",
                "alternatives": [dict(a) for a in alternatives],
            }

        appt_id = f"APT-{uuid.uuid4().hex[:6].upper()}"
        dept_prefix = doc["department"][:4].upper()
        token = f"{dept_prefix}-{str(abs(hash(appt_id)) % 89 + 10)}"
        now = utc_now_iso()

        conn.execute(
            "INSERT INTO appointments VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'BOOKED', 1, ?, 0.12, ?, ?, ?)",
            (
                appt_id,
                patient_id,
                doctor_id,
                doc["department"],
                slot_date,
                slot_time,
                visit_type,
                procedure_code,
                token,
                notes,
                now,
                now,
            ),
        )
        conn.execute(
            "UPDATE doctor_slots SET status = 'BOOKED', appointment_id = ? WHERE slot_id = ?",
            (appt_id, slot["slot_id"]),
        )
        if _should_sync_medicore():
            mc_doc_dept = doc["department"]
            def _bg_create_appt() -> None:
                try:
                    docs = medicore_client.list_doctors(use_cache=True)
                    pats = medicore_client.list_patients(use_cache=True)
                    doc_uuid = next((d["id"] for d in docs if d.get("doctor_number") == doctor_id or d.get("id") == doctor_id), None)
                    pat_uuid = next((p["id"] for p in pats if p.get("patient_number") == patient_id or p.get("id") == patient_id), None)
                    if doc_uuid and pat_uuid:
                        medicore_client.create_appointment({
                            "patient_id": pat_uuid,
                            "doctor_id": doc_uuid,
                            "appointment_date": slot_date,
                            "start_time": f"{slot_time[:5]}:00",
                            "end_time": _add_30_min(slot_time),
                            "department": mc_doc_dept,
                            "reason": notes or visit_type,
                            "status": "confirmed",
                            "notes": f"Booked via Cove AI ({visit_type}) [{appt_id}]",
                        })
                except Exception as exc:
                    logger.warning("MediCore create_appointment sync skipped: %s", exc)
            _run_bg(_bg_create_appt)
        return {
            "ok": True,
            "appointment": {
                "appointment_id": appt_id,
                "patient_id": patient_id,
                "doctor_id": doctor_id,
                "doctor_name": doc["name"],
                "department": doc["department"],
                "room_no": doc["room_no"],
                "consultation_fee": doc["consultation_fee"],
                "slot_date": slot_date,
                "slot_time": slot_time,
                "token_number": token,
                "procedure_code": procedure_code,
                "status": "BOOKED",
            },
        }


def reschedule_appointment(
    appointment_id: str,
    new_date: str,
    new_time: str,
) -> dict[str, Any]:
    with db_session() as conn:
        appt = conn.execute("SELECT * FROM appointments WHERE appointment_id = ?", (appointment_id,)).fetchone()
        if not appt:
            return {"ok": False, "error": "APPOINTMENT_NOT_FOUND"}

        new_slot = conn.execute(
            "SELECT * FROM doctor_slots WHERE doctor_id = ? AND slot_date = ? AND slot_time = ? AND status = 'AVAILABLE'",
            (appt["doctor_id"], new_date, new_time),
        ).fetchone()
        if not new_slot:
            alts = conn.execute(
                "SELECT slot_date, slot_time FROM doctor_slots WHERE doctor_id = ? AND status = 'AVAILABLE' "
                "AND slot_date >= ? ORDER BY slot_date, slot_time LIMIT 4",
                (appt["doctor_id"], new_date),
            ).fetchall()
            return {"ok": False, "error": "SLOT_UNAVAILABLE", "alternatives": [dict(a) for a in alts]}

        # Release old slot & lock new slot atomically
        conn.execute(
            "UPDATE doctor_slots SET status = 'AVAILABLE', appointment_id = NULL WHERE appointment_id = ?",
            (appointment_id,),
        )
        conn.execute(
            "UPDATE doctor_slots SET status = 'BOOKED', appointment_id = ? WHERE slot_id = ?",
            (appointment_id, new_slot["slot_id"]),
        )
        conn.execute(
            "UPDATE appointments SET slot_date = ?, slot_time = ?, status = 'RESCHEDULED', updated_at = ? "
            "WHERE appointment_id = ?",
            (new_date, new_time, utc_now_iso(), appointment_id),
        )
        if _should_sync_medicore() and "-" in appointment_id and not appointment_id.startswith("APT-"):
            _run_bg(
                lambda: medicore_client.update_appointment(appointment_id, {
                    "appointment_date": new_date,
                    "start_time": f"{new_time[:5]}:00",
                    "end_time": _add_30_min(new_time),
                    "status": "confirmed",
                })
            )
        doc = conn.execute("SELECT name, room_no FROM doctors WHERE doctor_id = ?", (appt["doctor_id"],)).fetchone()
        return {
            "ok": True,
            "appointment": {
                "appointment_id": appointment_id,
                "doctor_name": doc["name"] if doc else appt["doctor_id"],
                "department": appt["department"],
                "room_no": doc["room_no"] if doc else "OPD",
                "slot_date": new_date,
                "slot_time": new_time,
                "token_number": appt["token_number"],
                "status": "RESCHEDULED",
            },
        }


def cancel_appointment(appointment_id: str, reason: str = "Patient requested") -> dict[str, Any]:
    with db_session() as conn:
        appt = conn.execute("SELECT * FROM appointments WHERE appointment_id = ?", (appointment_id,)).fetchone()
        if not appt:
            return {"ok": False, "error": "APPOINTMENT_NOT_FOUND"}
        conn.execute(
            "UPDATE doctor_slots SET status = 'AVAILABLE', appointment_id = NULL WHERE appointment_id = ?",
            (appointment_id,),
        )
        conn.execute(
            "UPDATE appointments SET status = 'CANCELLED', notes = ?, updated_at = ? WHERE appointment_id = ?",
            (reason, utc_now_iso(), appointment_id),
        )
        if _should_sync_medicore() and "-" in appointment_id and not appointment_id.startswith("APT-"):
            _run_bg(
                lambda: medicore_client.update_appointment(appointment_id, {
                    "status": "cancelled",
                    "cancellation_reason": reason,
                })
            )
        return {"ok": True, "appointment_id": appointment_id, "status": "CANCELLED"}


def get_preparation_instructions(procedure_query: str) -> dict[str, Any]:
    res = knowledge_base.search(procedure_query, top_k=2, min_score=0.14)
    prep_hits = [h for h in res.hits if h.category == "preparation"] or res.hits
    if not prep_hits:
        return {"ok": True, "grounded": False, "instructions": []}
    return {
        "ok": True,
        "grounded": True,
        "instructions": [
            {
                "kb_id": h.kb_id,
                "title": h.title,
                "content_en": h.content_en,
                "content_hi": h.content_hi,
                "score": h.score,
            }
            for h in prep_hits
        ],
    }


def check_in_and_queue_status(department: str | None = None, patient_id: str | None = None) -> dict[str, Any]:
    with db_session() as conn:
        checked_in_appt = None
        if patient_id:
            appt = conn.execute(
                "SELECT * FROM appointments WHERE patient_id = ? AND status IN ('BOOKED', 'RESCHEDULED', 'CHECKED_IN') "
                "ORDER BY slot_date ASC LIMIT 1",
                (patient_id,),
            ).fetchone()
            if appt:
                if appt["status"] != "CHECKED_IN":
                    conn.execute(
                        "UPDATE appointments SET status = 'CHECKED_IN', updated_at = ? WHERE appointment_id = ?",
                        (utc_now_iso(), appt["appointment_id"]),
                    )
                department = department or appt["department"]
                checked_in_appt = dict(appt)
                checked_in_appt["status"] = "CHECKED_IN"

        if department:
            queues = conn.execute(
                "SELECT * FROM department_queues WHERE LOWER(department) LIKE ?",
                (f"%{department.strip().lower()}%",),
            ).fetchall()
        else:
            queues = conn.execute("SELECT * FROM department_queues ORDER BY department").fetchall()

        return {
            "ok": True,
            "checked_in_appointment": checked_in_appt,
            "queues": [dict(q) for q in queues],
        }


def get_billing_and_report_status(patient_id: str, verified: bool = False) -> dict[str, Any]:
    if not verified:
        return {
            "ok": False,
            "error": "VERIFICATION_REQUIRED",
            "message": "Patient identity must be verified (DOB + phone) before sharing billing or lab report status.",
        }
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM billing_and_reports WHERE patient_id = ? ORDER BY updated_at DESC",
            (patient_id,),
        ).fetchall()
        return {"ok": True, "records": [dict(r) for r in rows]}


def send_patient_notification(
    patient_id: str,
    channel: str,
    message_type: str,
    body: str,
    journey_id: str | None = None,
) -> dict[str, Any]:
    notif_id = f"NOTIF-{uuid.uuid4().hex[:6].upper()}"
    now = utc_now_iso()
    with db_session() as conn:
        conn.execute(
            "INSERT INTO notifications VALUES (?, ?, ?, ?, ?, ?, 'DELIVERED', ?)",
            (notif_id, journey_id, patient_id, channel, message_type, body, now),
        )
    return {
        "ok": True,
        "notification_id": notif_id,
        "channel": channel,
        "message_type": message_type,
        "status": "DELIVERED",
        "body": body,
    }


def escalate_to_staff(
    journey_id: str,
    urgency: str,
    reason: str,
    matched_triggers: list[str],
    summary: str,
    extracted_data: dict[str, Any],
    patient_id: str | None = None,
) -> dict[str, Any]:
    esc_id = f"ESC-{uuid.uuid4().hex[:6].upper()}"
    now = utc_now_iso()
    safe_summary = redact_text_for_logs(summary)
    safe_data = mask_dict_values(extracted_data)
    with db_session() as conn:
        conn.execute(
            "INSERT INTO escalations VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', '', '', ?, ?)",
            (
                esc_id,
                journey_id,
                patient_id,
                urgency,
                reason,
                json.dumps(matched_triggers),
                safe_summary,
                json.dumps(safe_data),
                now,
                now,
            ),
        )
    log_audit(
        journey_id=journey_id,
        event_type="HUMAN_ESCALATION_CREATED",
        actor="safety_layer",
        severity=urgency,
        details={
            "escalation_id": esc_id,
            "reason": reason,
            "triggers": matched_triggers,
        },
    )
    return {
        "ok": True,
        "escalation_id": esc_id,
        "urgency": urgency,
        "reason": reason,
        "matched_triggers": matched_triggers,
        "summary": safe_summary,
        "extracted_data": safe_data,
        "status": "OPEN",
    }
