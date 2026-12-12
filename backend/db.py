"""SQLite database initialization, persistence helpers, and realistic hospital seed data."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from backend.config import DB_PATH
from backend.synthetic_data import (
    get_appointments,
    get_audit_logs,
    get_billing_and_reports,
    get_demo_accounts,
    get_department_queues,
    get_doctors,
    get_notifications,
    get_patients,
    get_slot_schedule,
)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def today_str(offset_days: int = 0) -> str:
    return (datetime.now().date() + timedelta(days=offset_days)).isoformat()


SCHEMA_SQL = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS patients (
    patient_id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    dob TEXT NOT NULL,
    gender TEXT DEFAULT 'Unspecified',
    preferred_language TEXT DEFAULT 'en',
    aadhaar_last4 TEXT DEFAULT '',
    insurance_tpa TEXT DEFAULT 'Self-Pay',
    emergency_contact_name TEXT DEFAULT '',
    emergency_contact_phone TEXT DEFAULT '',
    allergies TEXT DEFAULT 'None reported',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS doctors (
    doctor_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    qualification TEXT NOT NULL,
    languages TEXT NOT NULL,
    consultation_fee INTEGER NOT NULL,
    room_no TEXT NOT NULL,
    avg_consult_min INTEGER DEFAULT 15,
    available_days TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS doctor_slots (
    slot_id TEXT PRIMARY KEY,
    doctor_id TEXT NOT NULL,
    slot_date TEXT NOT NULL,
    slot_time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'AVAILABLE',
    appointment_id TEXT,
    FOREIGN KEY (doctor_id) REFERENCES doctors(doctor_id)
);

CREATE TABLE IF NOT EXISTS appointments (
    appointment_id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL,
    doctor_id TEXT NOT NULL,
    department TEXT NOT NULL,
    slot_date TEXT NOT NULL,
    slot_time TEXT NOT NULL,
    visit_type TEXT DEFAULT 'OPD Consultation',
    procedure_code TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'BOOKED',
    prep_sent INTEGER DEFAULT 0,
    token_number TEXT DEFAULT '',
    no_show_risk REAL DEFAULT 0.12,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (patient_id) REFERENCES patients(patient_id),
    FOREIGN KEY (doctor_id) REFERENCES doctors(doctor_id)
);

CREATE TABLE IF NOT EXISTS journeys (
    journey_id TEXT PRIMARY KEY,
    patient_id TEXT,
    active_channel TEXT NOT NULL DEFAULT 'voice',
    language TEXT NOT NULL DEFAULT 'en',
    current_state TEXT NOT NULL DEFAULT 'CALL_STARTED',
    intent TEXT DEFAULT '',
    intent_category TEXT DEFAULT '',
    verified INTEGER DEFAULT 0,
    slots_json TEXT NOT NULL DEFAULT '{}',
    intake_json TEXT NOT NULL DEFAULT '{}',
    confusion_count INTEGER DEFAULT 0,
    turn_count INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_turns (
    turn_id INTEGER PRIMARY KEY AUTOINCREMENT,
    journey_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    speaker TEXT NOT NULL,
    language TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    masked_text TEXT NOT NULL,
    interrupted INTEGER DEFAULT 0,
    latency_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (journey_id) REFERENCES journeys(journey_id)
);

CREATE TABLE IF NOT EXISTS tool_calls (
    call_id INTEGER PRIMARY KEY AUTOINCREMENT,
    journey_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    masked_args_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    status TEXT NOT NULL,
    latency_ms REAL NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (journey_id) REFERENCES journeys(journey_id)
);

CREATE TABLE IF NOT EXISTS escalations (
    escalation_id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL,
    patient_id TEXT,
    urgency TEXT NOT NULL,
    reason TEXT NOT NULL,
    matched_triggers_json TEXT NOT NULL,
    summary TEXT NOT NULL,
    extracted_data_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    assigned_staff TEXT DEFAULT '',
    staff_notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (journey_id) REFERENCES journeys(journey_id)
);

CREATE TABLE IF NOT EXISTS notifications (
    notification_id TEXT PRIMARY KEY,
    journey_id TEXT,
    patient_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    message_type TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SENT',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS billing_and_reports (
    record_id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL,
    record_type TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    amount_inr INTEGER DEFAULT 0,
    summary TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (patient_id) REFERENCES patients(patient_id)
);

CREATE TABLE IF NOT EXISTS department_queues (
    department TEXT PRIMARY KEY,
    current_token TEXT NOT NULL,
    waiting_count INTEGER NOT NULL,
    avg_wait_min INTEGER NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
    journey_id TEXT,
    event_type TEXT NOT NULL,
    actor TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'INFO',
    details_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT 'Front Desk',
    patient_id TEXT,
    phone TEXT,
    hashed_password TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telegram_links (
    chat_id TEXT PRIMARY KEY,
    telegram_username TEXT DEFAULT '',
    telegram_first_name TEXT DEFAULT '',
    patient_id TEXT,
    active_journey_id TEXT,
    language TEXT DEFAULT 'auto',
    voice_replies INTEGER DEFAULT 0,
    reminders_enabled INTEGER DEFAULT 1,
    last_interaction_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telegram_reminder_logs (
    reminder_key TEXT PRIMARY KEY,
    appointment_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    reminder_stage TEXT NOT NULL,
    message_body TEXT NOT NULL,
    sent_at TEXT NOT NULL
);
"""


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    target = db_path or DB_PATH
    conn = sqlite3.connect(str(target), check_same_thread=False, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path | None = None, reset: bool = False) -> None:
    target = db_path or DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    if reset and target.exists():
        target.unlink()

    with db_session(target) as conn:
        conn.executescript(SCHEMA_SQL)
        # Safe additive migration for existing SQLite DBs created before patient_id/phone columns
        cols = {r[1] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
        if "patient_id" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN patient_id TEXT")
        if "phone" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN phone TEXT")

        existing_doctors = conn.execute("SELECT COUNT(*) FROM doctors").fetchone()[0]
        if existing_doctors == 0:
            _seed_data(conn)
        else:
            _ensure_upcoming_slots(conn)
        _seed_demo_users(conn)


_SLOT_SCHEDULE = get_slot_schedule()
DEFAULT_SLOT_TIMES = _SLOT_SCHEDULE.get("slot_times", [])
DEFAULT_SLOT_HORIZON_DAYS = int(_SLOT_SCHEDULE.get("slot_horizon_days", 14))


def _ensure_upcoming_slots(conn: sqlite3.Connection, days: int = DEFAULT_SLOT_HORIZON_DAYS) -> None:
    """Idempotently populate upcoming OPD slots for every doctor so live booking never hits stale dates."""
    doc_ids = [r[0] for r in conn.execute("SELECT doctor_id FROM doctors").fetchall()]
    slot_rows = []
    for doc_id in doc_ids:
        for offset in range(days):
            day = today_str(offset)
            for tm in DEFAULT_SLOT_TIMES:
                slot_id = f"{doc_id}_{day}_{tm.replace(':', '')}"
                slot_rows.append((slot_id, doc_id, day, tm, "AVAILABLE", None))
    if slot_rows:
        conn.executemany(
            "INSERT OR IGNORE INTO doctor_slots VALUES (?, ?, ?, ?, ?, ?)",
            slot_rows,
        )


def _seed_demo_users(conn: sqlite3.Connection) -> None:
    import bcrypt

    now = utc_now_iso()
    demo_accounts = get_demo_accounts()
    existing_ids = {r[0] for r in conn.execute("SELECT user_id FROM users").fetchall()}
    rows = []
    for acc in demo_accounts:
        uid = acc["user_id"]
        if uid in existing_ids:
            continue
        hashed = bcrypt.hashpw(acc["password"].encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        rows.append((
            uid,
            acc["email"],
            acc["full_name"],
            acc["role"],
            acc["department"],
            acc.get("patient_id"),
            acc.get("phone"),
            hashed,
            now,
        ))
    if rows:
        conn.executemany(
            "INSERT OR IGNORE INTO users (user_id, email, full_name, role, department, patient_id, phone, hashed_password, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rows,
        )


def _seed_data(conn: sqlite3.Connection) -> None:
    now = utc_now_iso()

    doctors = [
        (
            d["doctor_id"],
            d["name"],
            d["department"],
            d["qualification"],
            d["languages"],
            d["consultation_fee"],
            d["room_no"],
            d["avg_consult_min"],
            d["available_days"],
        )
        for d in get_doctors()
    ]
    conn.executemany(
        "INSERT INTO doctors VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        doctors,
    )

    _ensure_upcoming_slots(conn)

    patients = [
        (
            p["patient_id"],
            p["full_name"],
            p["phone"],
            p["dob"],
            p["gender"],
            p["preferred_language"],
            p["aadhaar_last4"],
            p["insurance_tpa"],
            p["emergency_contact_name"],
            p["emergency_contact_phone"],
            p["allergies"],
            now,
        )
        for p in get_patients()
    ]
    conn.executemany(
        "INSERT INTO patients VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        patients,
    )

    seed_appts = get_appointments()
    booked_appts = [
        (
            a["appointment_id"],
            a["patient_id"],
            a["doctor_id"],
            a["department"],
            today_str(int(a.get("day_offset", 0))),
            a["slot_time"],
            a["visit_type"],
            a["procedure_code"],
            a["status"],
            a["prep_sent"],
            a["token_number"],
            a["no_show_risk"],
            a["notes"],
            now,
            now,
        )
        for a in seed_appts
    ]
    conn.executemany(
        "INSERT INTO appointments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        booked_appts,
    )

    for a in seed_appts:
        if a.get("lock_slot", True):
            sdate = today_str(int(a.get("day_offset", 0)))
            sid = f"{a['doctor_id']}_{sdate}_{a['slot_time'].replace(':', '')}"
            conn.execute(
                "UPDATE doctor_slots SET status = 'BOOKED', appointment_id = ? WHERE slot_id = ?",
                (a["appointment_id"], sid),
            )

    billing_reports = [
        (
            r["record_id"],
            r["patient_id"],
            r["record_type"],
            r["title"],
            r["status"],
            r["amount_inr"],
            r["summary"],
            now,
        )
        for r in get_billing_and_reports()
    ]
    conn.executemany("INSERT INTO billing_and_reports VALUES (?, ?, ?, ?, ?, ?, ?, ?)", billing_reports)

    queues = [
        (
            q["department"],
            q["current_token"],
            q["waiting_count"],
            q["avg_wait_min"],
            now,
        )
        for q in get_department_queues()
    ]
    conn.executemany("INSERT INTO department_queues VALUES (?, ?, ?, ?, ?)", queues)

    notifications = [
        (
            n["notification_id"],
            n.get("journey_id"),
            n["patient_id"],
            n["channel"],
            n["message_type"],
            n["body"],
            n["status"],
            now,
        )
        for n in get_notifications()
    ]
    if notifications:
        conn.executemany(
            "INSERT INTO notifications VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            notifications,
        )

    audit_entries = [
        (
            log.get("journey_id"),
            log["event_type"],
            log["actor"],
            log.get("severity", "INFO"),
            json.dumps(log.get("details", {})),
            now,
        )
        for log in get_audit_logs()
    ]
    if audit_entries:
        conn.executemany(
            "INSERT INTO audit_logs (journey_id, event_type, actor, severity, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            audit_entries,
        )
