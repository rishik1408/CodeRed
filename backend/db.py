"""SQLite database initialization, persistence helpers, and realistic hospital seed data."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from backend.config import DB_PATH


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


DEFAULT_SLOT_TIMES = [
    "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00",
    "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30",
]


def _ensure_upcoming_slots(conn: sqlite3.Connection, days: int = 14) -> None:
    """Idempotently populate upcoming 14-day OPD slots for every doctor so live booking never hits stale dates."""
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
    demo_accounts = [
        ("USR-001", "reception@covehospital.in", "Ananya Sharma", "staff", "Front Desk Operations", None, None, "cove-demo-2026"),
        ("USR-002", "triage@covehospital.in", "Nurse Priya Nair", "nurse", "Clinical Triage & Handoff", None, None, "cove-demo-2026"),
        ("USR-003", "admin@covehospital.in", "Dr. Vikram Mehta", "admin", "Hospital Operations Command", None, None, "cove-demo-2026"),
        ("USR-P01", "rohan@patient.cove.in", "Rohan Verma", "patient", "Patient Portal", "PAT-1001", "9876543210", "cove-demo-2026"),
        ("USR-P02", "lakshmi@patient.cove.in", "Lakshmi Narayanan", "patient", "Patient Portal", "PAT-1002", "9845012345", "cove-demo-2026"),
    ]
    existing_ids = {r[0] for r in conn.execute("SELECT user_id FROM users").fetchall()}
    rows = []
    for uid, email, name, role, dept, pat_id, phone, raw_pw in demo_accounts:
        if uid in existing_ids:
            continue
        hashed = bcrypt.hashpw(raw_pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        rows.append((uid, email, name, role, dept, pat_id, phone, hashed, now))
    if rows:
        conn.executemany(
            "INSERT OR IGNORE INTO users (user_id, email, full_name, role, department, patient_id, phone, hashed_password, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rows,
        )


def _seed_data(conn: sqlite3.Connection) -> None:
    now = utc_now_iso()
    d0 = today_str(0)
    d1 = today_str(1)
    d2 = today_str(2)

    doctors = [
        ("DOC-CARD-01", "Dr. Rajesh Sharma", "Cardiology", "MD, DM (Cardiology)", "English, Hindi", 900, "OPD-204", 20, "Mon-Sat"),
        ("DOC-GMED-01", "Dr. Ananya Deshmukh", "General Medicine", "MBBS, MD (Internal Medicine)", "English, Hindi, Marathi", 600, "OPD-102", 15, "Mon-Sat"),
        ("DOC-ORTH-01", "Dr. Vikramaditya Rao", "Orthopedics", "MS (Ortho), Fellowship Joint Replacement", "English, Hindi, Kannada", 800, "OPD-301", 15, "Mon-Sat"),
        ("DOC-PEDI-01", "Dr. Meera Iyer", "Pediatrics", "MD (Pediatrics)", "English, Hindi, Tamil", 650, "OPD-110", 15, "Mon-Sat"),
        ("DOC-GYNA-01", "Dr. Priya Nair", "Gynecology", "MD, DNB (OBG)", "English, Hindi, Malayalam", 750, "OPD-212", 20, "Mon-Sat"),
        ("DOC-GAST-01", "Dr. Arjun Kulkarni", "Gastroenterology", "MD, DM (Gastro)", "English, Hindi, Kannada", 850, "OPD-218", 20, "Mon-Fri"),
        ("DOC-RADI-01", "Dr. Kavita Menon", "Radiology & Diagnostics", "MD (Radiodiagnosis)", "English, Hindi", 500, "DIAG-B1", 15, "Mon-Sat"),
    ]
    conn.executemany(
        "INSERT INTO doctors VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        doctors,
    )

    _ensure_upcoming_slots(conn)

    patients = [
        ("PAT-1001", "Rohan Verma", "9876543210", "1988-05-14", "Male", "hinglish", "4821", "Star Health TPA", "Sneha Verma", "9876543211", "Penicillin", now),
        ("PAT-1002", "Lakshmi Narayanan", "9845012345", "1964-11-03", "Female", "en", "7390", "CGHS", "Karthik Narayanan", "9845012346", "Sulfa drugs", now),
        ("PAT-1003", "Amitabh Joshi", "9911223344", "1979-02-19", "Male", "hi", "1904", "HDFC Ergo TPA", "Pooja Joshi", "9911223345", "None reported", now),
        ("PAT-1004", "Fatima Sheikh", "9820098200", "1993-08-22", "Female", "en", "6152", "Self-Pay", "Imran Sheikh", "9820098201", "None reported", now),
    ]
    conn.executemany(
        "INSERT INTO patients VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        patients,
    )

    # Seed realistic appointments (booked + missed/no-show for proactive outreach demo)
    booked_appts = [
        ("APT-5001", "PAT-1001", "DOC-CARD-01", "Cardiology", d1, "10:30", "OPD Consultation", "LIPID_FASTING", "BOOKED", 1, "CARD-14", 0.18, "Follow-up lipid profile & BP review", now, now),
        ("APT-5002", "PAT-1002", "DOC-ORTH-01", "Orthopedics", d0, "14:30", "OPD Consultation", "XRAY_KNEE", "CHECKED_IN", 1, "ORTH-09", 0.05, "Knee pain review", now, now),
        ("APT-5003", "PAT-1003", "DOC-GAST-01", "Gastroenterology", d0, "09:30", "Procedure & OPD", "ULTRASOUND_ABD", "NO_SHOW", 1, "GAST-03", 0.78, "Missed morning fasting ultrasound slot; candidate for proactive recovery", now, now),
        ("APT-5004", "PAT-1004", "DOC-GYNA-01", "Gynecology", d2, "11:30", "OPD Consultation", "", "BOOKED", 0, "GYNA-06", 0.42, "Routine ANC consultation", now, now),
    ]
    conn.executemany(
        "INSERT INTO appointments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        booked_appts,
    )

    for appt_id, _, doc_id, _, sdate, stime, *_ in booked_appts[:2] + booked_appts[3:]:
        sid = f"{doc_id}_{sdate}_{stime.replace(':', '')}"
        conn.execute(
            "UPDATE doctor_slots SET status = 'BOOKED', appointment_id = ? WHERE slot_id = ?",
            (appt_id, sid),
        )

    # Seed billing & lab reports
    billing_reports = [
        ("REC-201", "PAT-1001", "LAB_REPORT", "Fasting Lipid Profile & HbA1c", "READY", 0, "Report verified by Pathology Dept. Available at Diagnostic Counter B1 or Patient Portal.", now),
        ("REC-202", "PAT-1001", "BILLING", "Cardiology OPD + ECG Bill #INV-8841", "PAID", 1450, "Paid via Star Health TPA cashless / copay settled.", now),
        ("REC-203", "PAT-1002", "LAB_REPORT", "Digital X-Ray Right Knee AP/Lat", "IN_PROGRESS", 0, "Imaging completed; radiologist sign-off expected in ~35 minutes.", now),
        ("REC-204", "PAT-1004", "BILLING", "Gynecology Package Deposit #INV-9012", "PENDING", 750, "Consultation fee payable at Reception Desk 2 or UPI link.", now),
    ]
    conn.executemany("INSERT INTO billing_and_reports VALUES (?, ?, ?, ?, ?, ?, ?, ?)", billing_reports)

    # Seed department queues
    queues = [
        ("Cardiology", "CARD-12", 5, 18, now),
        ("General Medicine", "GMED-21", 8, 22, now),
        ("Orthopedics", "ORTH-08", 4, 15, now),
        ("Pediatrics", "PEDI-15", 6, 20, now),
        ("Gynecology", "GYNA-05", 3, 14, now),
        ("Gastroenterology", "GAST-04", 3, 16, now),
        ("Radiology & Diagnostics", "DIAG-19", 7, 25, now),
    ]
    conn.executemany("INSERT INTO department_queues VALUES (?, ?, ?, ?, ?)", queues)

    # Seed initial notifications
    conn.execute(
        "INSERT INTO notifications VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ("NOTIF-101", None, "PAT-1001", "whatsapp", "PREP_REMINDER",
         "Namaste Rohan ji! Reminder for your Cardiology visit with Dr. Rajesh Sharma tomorrow at 10:30 AM. For your Fasting Lipid Profile, please fast 10-12 hours (water allowed).",
         "DELIVERED", now),
    )

    conn.execute(
        "INSERT INTO audit_logs (journey_id, event_type, actor, severity, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (None, "SYSTEM_INITIALIZED", "system", "INFO", json.dumps({"message": "ArogyaCare DB seeded with hospital schedules, patients, and queues"}), now),
    )
