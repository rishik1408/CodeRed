"""Database initialization, Supabase Postgres + SQLite compatibility layer, and seed data."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from backend.config import DATABASE_URL as _CONFIG_DATABASE_URL, DB_PATH
from backend.medicore_client import medicore_client

try:  # Optional in minimal offline test runs without psycopg
    import psycopg
    from psycopg_pool import ConnectionPool
except ImportError:  # pragma: no cover
    psycopg = None  # type: ignore[assignment]
    ConnectionPool = None  # type: ignore[assignment]

DB_INTEGRITY_ERRORS: tuple[type[BaseException], ...] = (
    (sqlite3.IntegrityError, psycopg.IntegrityError) if psycopg is not None else (sqlite3.IntegrityError,)
)

_DEFAULT_DB_PATH = DB_PATH
_PG_POOL: Any = None
_PG_POOL_DSN: str = ""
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

CREATE TABLE IF NOT EXISTS desk_handoff_queue (
    queue_id TEXT PRIMARY KEY,
    escalation_id TEXT NOT NULL,
    journey_id TEXT NOT NULL,
    patient_id TEXT,
    patient_name TEXT DEFAULT '',
    urgency TEXT NOT NULL,
    reason TEXT NOT NULL,
    assigned_by TEXT DEFAULT '',
    assigned_to TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'WAITING',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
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
    dob TEXT DEFAULT '',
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

POSTGRES_SCHEMA_STATEMENTS: list[str] = [
    """
    CREATE TABLE IF NOT EXISTS public.patients (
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
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.doctors (
        doctor_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        department TEXT NOT NULL,
        qualification TEXT NOT NULL,
        languages TEXT NOT NULL,
        consultation_fee INTEGER NOT NULL,
        room_no TEXT NOT NULL,
        avg_consult_min INTEGER DEFAULT 15,
        available_days TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.doctor_slots (
        slot_id TEXT PRIMARY KEY,
        doctor_id TEXT NOT NULL REFERENCES public.doctors(doctor_id),
        slot_date TEXT NOT NULL,
        slot_time TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        appointment_id TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.appointments (
        appointment_id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL REFERENCES public.patients(patient_id),
        doctor_id TEXT NOT NULL REFERENCES public.doctors(doctor_id),
        department TEXT NOT NULL,
        slot_date TEXT NOT NULL,
        slot_time TEXT NOT NULL,
        visit_type TEXT DEFAULT 'OPD Consultation',
        procedure_code TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'BOOKED',
        prep_sent INTEGER DEFAULT 0,
        token_number TEXT DEFAULT '',
        no_show_risk DOUBLE PRECISION DEFAULT 0.12,
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.journeys (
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
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.conversation_turns (
        turn_id BIGSERIAL PRIMARY KEY,
        journey_id TEXT NOT NULL REFERENCES public.journeys(journey_id),
        channel TEXT NOT NULL,
        speaker TEXT NOT NULL,
        language TEXT NOT NULL,
        raw_text TEXT NOT NULL,
        masked_text TEXT NOT NULL,
        interrupted INTEGER DEFAULT 0,
        latency_json TEXT DEFAULT '{}',
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.tool_calls (
        call_id BIGSERIAL PRIMARY KEY,
        journey_id TEXT NOT NULL REFERENCES public.journeys(journey_id),
        tool_name TEXT NOT NULL,
        masked_args_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        status TEXT NOT NULL,
        latency_ms DOUBLE PRECISION NOT NULL,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.escalations (
        escalation_id TEXT PRIMARY KEY,
        journey_id TEXT NOT NULL REFERENCES public.journeys(journey_id),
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
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.notifications (
        notification_id TEXT PRIMARY KEY,
        journey_id TEXT,
        patient_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        message_type TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'SENT',
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.desk_handoff_queue (
        queue_id TEXT PRIMARY KEY,
        escalation_id TEXT NOT NULL,
        journey_id TEXT NOT NULL,
        patient_id TEXT,
        patient_name TEXT DEFAULT '',
        urgency TEXT NOT NULL,
        reason TEXT NOT NULL,
        assigned_by TEXT DEFAULT '',
        assigned_to TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'WAITING',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.billing_and_reports (
        record_id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL REFERENCES public.patients(patient_id),
        record_type TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        amount_inr INTEGER DEFAULT 0,
        summary TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.department_queues (
        department TEXT PRIMARY KEY,
        current_token TEXT NOT NULL,
        waiting_count INTEGER NOT NULL,
        avg_wait_min INTEGER NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.audit_logs (
        audit_id BIGSERIAL PRIMARY KEY,
        journey_id TEXT,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'INFO',
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.users (
        user_id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL,
        department TEXT NOT NULL DEFAULT 'Front Desk',
        patient_id TEXT,
        phone TEXT,
        dob TEXT DEFAULT '',
        hashed_password TEXT NOT NULL,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.telegram_links (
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
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS public.telegram_reminder_logs (
        reminder_key TEXT PRIMARY KEY,
        appointment_id TEXT NOT NULL,
        patient_id TEXT NOT NULL,
        chat_id TEXT NOT NULL,
        reminder_stage TEXT NOT NULL,
        message_body TEXT NOT NULL,
        sent_at TEXT NOT NULL
    )
    """,
    "ALTER TABLE public.users ADD COLUMN IF NOT EXISTS patient_id TEXT",
    "ALTER TABLE public.users ADD COLUMN IF NOT EXISTS phone TEXT",
    "ALTER TABLE public.users ADD COLUMN IF NOT EXISTS dob TEXT DEFAULT ''",
]


class _CompatRow(dict):
    """Dict row compatible with both dict(row)/row['col'] and sqlite3-style row[0] positional access."""

    def __init__(self, mapping: dict[str, Any], values: list[Any]) -> None:
        super().__init__(mapping)
        self._values = values

    def __getitem__(self, key: Any) -> Any:
        if isinstance(key, int):
            return self._values[key]
        return super().__getitem__(key)


def _replace_qmarks_with_percent_s(sql: str) -> str:
    """Convert SQLite '?' placeholders outside string literals to psycopg '%s'."""
    out: list[str] = []
    in_single = False
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        if ch == "'":
            out.append(ch)
            if in_single and i + 1 < n and sql[i + 1] == "'":
                out.append("'")
                i += 2
                continue
            in_single = not in_single
        elif ch == "?" and not in_single:
            out.append("%s")
        else:
            out.append(ch)
        i += 1
    return "".join(out)


def translate_sql_for_postgres(sql: str) -> str:
    """Translate SQLite idioms used across backend modules to clean PostgreSQL SQL."""
    converted = _replace_qmarks_with_percent_s(sql).strip().rstrip(";")
    if re.match(r"^\s*INSERT\s+OR\s+IGNORE\s+INTO\b", converted, flags=re.IGNORECASE):
        converted = re.sub(
            r"^\s*INSERT\s+OR\s+IGNORE\s+INTO\b",
            "INSERT INTO",
            converted,
            count=1,
            flags=re.IGNORECASE,
        )
        converted = f"{converted} ON CONFLICT DO NOTHING"
    return converted


class _CompatCursor:
    def __init__(self, raw_cursor: Any, cols: list[str], rows: list[tuple[Any, ...]] | None = None) -> None:
        self._cursor = raw_cursor
        self._cols = cols
        self._rows = rows

    def _wrap(self, tup: tuple[Any, ...] | None) -> _CompatRow | None:
        if tup is None:
            return None
        vals = list(tup)
        mapping = dict(zip(self._cols, vals))
        return _CompatRow(mapping, vals)

    def fetchone(self) -> _CompatRow | None:
        if self._rows is not None:
            return self._wrap(self._rows[0]) if self._rows else None
        return self._wrap(self._cursor.fetchone())

    def fetchall(self) -> list[_CompatRow]:
        raw_rows = self._rows if self._rows is not None else self._cursor.fetchall()
        return [self._wrap(r) for r in raw_rows if r is not None]


class _CompatPostgresConnection:
    def __init__(self, pg_conn: Any) -> None:
        self._conn = pg_conn

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] | None = None) -> _CompatCursor:
        pg_sql = translate_sql_for_postgres(sql)
        cur = self._conn.cursor()
        if params is not None:
            cur.execute(pg_sql, tuple(params))
        else:
            cur.execute(pg_sql)
        cols = [d.name for d in (cur.description or [])]
        rows = cur.fetchall() if cols else []
        cur.close()
        return _CompatCursor(cur, cols, rows)

    def executemany(self, sql: str, seq_of_params: list[tuple[Any, ...]] | list[list[Any]]) -> None:
        if not seq_of_params:
            return
        pg_sql = translate_sql_for_postgres(sql)
        cur = self._conn.cursor()
        cur.executemany(pg_sql, [tuple(p) for p in seq_of_params])
        cur.close()

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()


def _configured_database_url() -> str:
    return (os.getenv("SUPABASE_DB_URL") or os.getenv("DATABASE_URL") or _CONFIG_DATABASE_URL or "").strip()


def use_postgres(db_path: Path | None = None) -> bool:
    """Use Supabase Postgres whenever configured unless tests override DB_PATH/db_path for isolation."""
    dsn = _configured_database_url()
    return bool(dsn) and db_path is None and DB_PATH == _DEFAULT_DB_PATH


def db_backend_name() -> str:
    if use_postgres():
        return "supabase_postgres" if "supabase" in _configured_database_url().lower() else "postgres"
    return "sqlite"


def _get_pg_pool() -> Any:
    global _PG_POOL, _PG_POOL_DSN
    dsn = _configured_database_url()
    if not dsn:
        raise RuntimeError("DATABASE_URL is not configured.")
    if psycopg is None or ConnectionPool is None:
        raise RuntimeError("psycopg and psycopg_pool are required for Postgres/Supabase connections.")
    if _PG_POOL is None or _PG_POOL_DSN != dsn:
        if _PG_POOL is not None:
            try:
                _PG_POOL.close()
            except Exception:
                pass
        kwargs: dict[str, Any] = {"prepare_threshold": None}
        if "sslmode=" not in dsn.lower() and "localhost" not in dsn and "127.0.0.1" not in dsn:
            kwargs["sslmode"] = "require"
        _PG_POOL = ConnectionPool(dsn, min_size=1, max_size=8, kwargs=kwargs, open=True)
        _PG_POOL_DSN = dsn
    return _PG_POOL


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    target = db_path or DB_PATH
    conn = sqlite3.connect(str(target), check_same_thread=False, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session(db_path: Path | None = None) -> Iterator[Any]:
    if use_postgres(db_path):
        pool = _get_pg_pool()
        with pool.connection() as pg_conn:
            wrapped = _CompatPostgresConnection(pg_conn)
            try:
                yield wrapped
                pg_conn.commit()
            except Exception:
                pg_conn.rollback()
                raise
        return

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
    use_medicore = medicore_client.is_enabled() and not os.getenv("PYTEST_CURRENT_TEST")
    if use_postgres(db_path):
        with db_session() as conn:
            for stmt in POSTGRES_SCHEMA_STATEMENTS:
                conn.execute(stmt)
            existing_doctors = conn.execute("SELECT COUNT(*) FROM doctors").fetchone()[0]
            if existing_doctors == 0:
                if use_medicore:
                    sync_medicore_to_db(conn, force_replace=False)
                else:
                    _seed_data(conn)
            else:
                if use_medicore:
                    has_legacy = conn.execute("SELECT 1 FROM doctors WHERE doctor_id = 'DOC-CARD-01'").fetchone()
                    if has_legacy:
                        sync_medicore_to_db(conn, force_replace=True)
                    else:
                        _ensure_upcoming_slots(conn)
                else:
                    _ensure_upcoming_slots(conn)
            _seed_demo_users(conn)
        return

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
        if "dob" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN dob TEXT DEFAULT ''")

        existing_doctors = conn.execute("SELECT COUNT(*) FROM doctors").fetchone()[0]
        if existing_doctors == 0:
            if use_medicore:
                sync_medicore_to_db(conn, force_replace=False)
            else:
                _seed_data(conn)
        else:
            if use_medicore:
                has_legacy = conn.execute("SELECT 1 FROM doctors WHERE doctor_id = 'DOC-CARD-01'").fetchone()
                if has_legacy:
                    sync_medicore_to_db(conn, force_replace=True)
                else:
                    _ensure_upcoming_slots(conn)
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
    demo_accounts = list(get_demo_accounts())
    demo_accounts.extend([
        {
            "user_id": "USR-DESK-01",
            "email": "desk@covestaff.in",
            "full_name": "Front Desk Receptionist",
            "role": "staff",
            "department": "Reception Desk",
            "password": "cove-demo-2026",
        },
        {
            "user_id": "USR-SUP-01",
            "email": "supervisor@covesupervisor.in",
            "full_name": "Cove Shift Supervisor",
            "role": "staff",
            "department": "Supervisor Operations",
            "password": "cove-demo-2026",
        },
    ])
    existing_ids = {r[0] for r in conn.execute("SELECT user_id FROM users").fetchall()}
    rows = []
    for acc in demo_accounts:
        uid = acc["user_id"]
        hashed = bcrypt.hashpw(acc["password"].encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        if uid in existing_ids:
            if uid in {"USR-DESK-01", "USR-SUP-01"}:
                conn.execute("UPDATE users SET hashed_password = ? WHERE user_id = ?", (hashed, uid))
            continue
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


def sync_medicore_to_db(conn: Any, force_replace: bool = False) -> dict[str, Any]:
    """Sync doctors, patients, appointments, and department queues from MediCore into Cove's DB."""
    now = utc_now_iso()
    bundle, source = medicore_client.fetch_bundle()
    doctors_raw = bundle.get("doctors") or []
    patients_raw = bundle.get("patients") or []
    appts_raw = bundle.get("appointments") or []

    if force_replace:
        preserved_patients = [
            dict(r)
            for r in conn.execute(
                "SELECT p.* FROM patients p JOIN users u ON u.patient_id = p.patient_id"
            ).fetchall()
        ]
        for tbl in ("appointments", "doctor_slots", "billing_and_reports", "department_queues", "doctors", "patients"):
            conn.execute(f"DELETE FROM {tbl}")
    else:
        preserved_patients = []

    doc_by_uuid = {d["id"]: d for d in doctors_raw if d.get("id")}
    pat_by_uuid = {p["id"]: p for p in patients_raw if p.get("id")}

    doc_rows = [medicore_client.map_doctor_row(d) for d in doctors_raw]
    if doc_rows:
        conn.executemany(
            "INSERT INTO doctors VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT (doctor_id) DO UPDATE SET "
            "name = EXCLUDED.name, department = EXCLUDED.department, qualification = EXCLUDED.qualification, "
            "languages = EXCLUDED.languages, consultation_fee = EXCLUDED.consultation_fee, "
            "room_no = EXCLUDED.room_no, avg_consult_min = EXCLUDED.avg_consult_min, "
            "available_days = EXCLUDED.available_days",
            doc_rows,
        )

    _ensure_upcoming_slots(conn)

    pat_rows = [medicore_client.map_patient_row(p, now) for p in patients_raw]
    seen_pids = {row[0] for row in pat_rows}
    for pp in preserved_patients:
        if pp["patient_id"] not in seen_pids:
            pat_rows.append((
                pp["patient_id"],
                pp["full_name"],
                pp["phone"],
                pp["dob"],
                pp.get("gender") or "Unspecified",
                pp.get("preferred_language") or "en",
                pp.get("aadhaar_last4") or "",
                pp.get("insurance_tpa") or "Self-Pay",
                pp.get("emergency_contact_name") or "",
                pp.get("emergency_contact_phone") or "",
                pp.get("allergies") or "None reported",
                pp.get("created_at") or now,
            ))
            seen_pids.add(pp["patient_id"])
    if pat_rows:
        conn.executemany(
            "INSERT INTO patients VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT (patient_id) DO UPDATE SET "
            "full_name = EXCLUDED.full_name, phone = EXCLUDED.phone, dob = EXCLUDED.dob, "
            "gender = EXCLUDED.gender, preferred_language = EXCLUDED.preferred_language, "
            "aadhaar_last4 = EXCLUDED.aadhaar_last4, insurance_tpa = EXCLUDED.insurance_tpa, "
            "emergency_contact_name = EXCLUDED.emergency_contact_name, "
            "emergency_contact_phone = EXCLUDED.emergency_contact_phone, allergies = EXCLUDED.allergies",
            pat_rows,
        )

    appt_rows = []
    for a in appts_raw:
        mapped = medicore_client.map_appointment_row(a, doc_by_uuid, pat_by_uuid, now)
        if mapped:
            appt_rows.append(mapped)
    if appt_rows:
        conn.executemany(
            "INSERT INTO appointments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT (appointment_id) DO UPDATE SET "
            "patient_id = EXCLUDED.patient_id, doctor_id = EXCLUDED.doctor_id, "
            "department = EXCLUDED.department, slot_date = EXCLUDED.slot_date, "
            "slot_time = EXCLUDED.slot_time, visit_type = EXCLUDED.visit_type, "
            "procedure_code = EXCLUDED.procedure_code, status = EXCLUDED.status, "
            "prep_sent = EXCLUDED.prep_sent, token_number = EXCLUDED.token_number, "
            "no_show_risk = EXCLUDED.no_show_risk, notes = EXCLUDED.notes, "
            "updated_at = EXCLUDED.updated_at",
            appt_rows,
        )

    # Keep doctor_slots availability aligned with synced MediCore appointments
    active_appts = conn.execute(
        "SELECT appointment_id, doctor_id, slot_date, slot_time FROM appointments "
        "WHERE UPPER(status) IN ('BOOKED', 'CONFIRMED', 'SCHEDULED', 'RESCHEDULED')"
    ).fetchall()
    for row in active_appts:
        conn.execute(
            "UPDATE doctor_slots SET status = 'BOOKED', appointment_id = ? "
            "WHERE doctor_id = ? AND slot_date = ? AND slot_time = ?",
            (row[0], row[1], row[2], row[3]),
        )

    depts = sorted({d.get("department") or "General Medicine" for d in doctors_raw})
    queue_rows = []
    for idx, dept in enumerate(depts):
        prefix = dept[:4].upper()
        waiting = sum(1 for a in appts_raw if (a.get("department") == dept and (a.get("status") or "").lower() in {"confirmed", "scheduled"}))
        queue_rows.append((dept, f"{prefix}-{10 + idx}", waiting, 12 + idx * 2, now))
    if queue_rows:
        conn.executemany(
            "INSERT INTO department_queues VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT (department) DO UPDATE SET "
            "current_token = EXCLUDED.current_token, waiting_count = EXCLUDED.waiting_count, "
            "avg_wait_min = EXCLUDED.avg_wait_min, updated_at = EXCLUDED.updated_at",
            queue_rows,
        )

    medicore_client.last_synced_at = now
    medicore_client.last_sync_source = source
    return {
        "source": source,
        "synced_at": now,
        "doctors": len(doc_rows),
        "patients": len(patients_raw),
        "appointments": len(appt_rows),
        "beds": len(bundle.get("beds") or []),
        "admissions": len(bundle.get("admissions") or []),
    }
