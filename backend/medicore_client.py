"""Client and sync adapter for the external MediCore Hospital Management System."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

MEDICORE_SNAPSHOT_PATH = Path(__file__).resolve().parent / "medicore_seed_snapshot.json"

DEFAULT_MEDICORE_WEB_URL = "https://medicore-five-woad.vercel.app"
DEFAULT_MEDICORE_SUPABASE_URL = "https://gckvmwwtuvobqnfsehor.supabase.co"
DEFAULT_MEDICORE_SUPABASE_KEY = "sb_publishable_ELwMLXa0cMBIjVTnfaTbUg_r1Em8wPI"
DEFAULT_MEDICORE_EMAIL = "medicore.demo@example.com"
DEFAULT_MEDICORE_PASSWORD = "MediCoreDemo@2026!"


def _is_truthy(val: str | None, default: bool = True) -> bool:
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def _unwrap_list(data: Any, key: str) -> list[dict[str, Any]]:
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        val = data.get(key)
        if isinstance(val, list):
            return val
        val2 = data.get("data")
        if isinstance(val2, list):
            return val2
    return []


def _unwrap_obj(data: Any, key: str) -> dict[str, Any]:
    if isinstance(data, list) and data:
        return data[0] if isinstance(data[0], dict) else {}
    if isinstance(data, dict):
        if isinstance(data.get(key), dict):
            return data[key]
        if isinstance(data.get("data"), dict):
            return data["data"]
        return data
    return {}


class MediCoreClient:
    """Thread-safe client for MediCore's Integration API with Supabase REST fallback."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._token: str | None = None
        self._token_expires_at: float = 0.0
        self.last_synced_at: str | None = None
        self.last_sync_source: str = "uninitialized"
        self.last_error: str | None = None

    @property
    def web_url(self) -> str:
        return (os.getenv("MEDICORE_WEB_URL") or DEFAULT_MEDICORE_WEB_URL).strip().rstrip("/")

    @property
    def integration_api_key(self) -> str:
        return (os.getenv("MEDICORE_INTEGRATION_API_KEY") or "").strip()

    @property
    def supabase_url(self) -> str:
        return (os.getenv("MEDICORE_SUPABASE_URL") or DEFAULT_MEDICORE_SUPABASE_URL).strip().rstrip("/")

    @property
    def supabase_key(self) -> str:
        return (os.getenv("MEDICORE_SUPABASE_KEY") or DEFAULT_MEDICORE_SUPABASE_KEY).strip()

    @property
    def email(self) -> str:
        return (os.getenv("MEDICORE_EMAIL") or DEFAULT_MEDICORE_EMAIL).strip()

    @property
    def password(self) -> str:
        return os.getenv("MEDICORE_PASSWORD") or DEFAULT_MEDICORE_PASSWORD

    def is_enabled(self) -> bool:
        return _is_truthy(os.getenv("MEDICORE_ENABLED"), default=True)

    # ── MediCore Integration API (/api/integration/*) ───────────────────────────

    def _integration_request(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
    ) -> Any:
        api_key = self.integration_api_key
        if not api_key:
            raise RuntimeError("MEDICORE_INTEGRATION_API_KEY is not configured")
        url = f"{self.web_url}/api/integration/{path.lstrip('/')}"
        headers = {
            "x-api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        data_bytes = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data_bytes, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8").strip()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"MediCore Integration API {method} {path} failed ({exc.code}): {err_body}") from exc

    # ── Supabase Auth + REST fallback ───────────────────────────────────────────

    def _authenticate(self, force: bool = False) -> str:
        with self._lock:
            now = time.time()
            if not force and self._token and now < self._token_expires_at - 60:
                return self._token

            url = f"{self.supabase_url}/auth/v1/token?grant_type=password"
            payload = json.dumps({"email": self.email, "password": self.password}).encode("utf-8")
            req = urllib.request.Request(
                url,
                data=payload,
                method="POST",
                headers={
                    "apikey": self.supabase_key,
                    "Content-Type": "application/json",
                },
            )
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            self._token = data["access_token"]
            expires_in = int(data.get("expires_in") or 3600)
            self._token_expires_at = now + expires_in
            self.last_error = None
            return self._token

    def _supabase_request(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        prefer: str | None = None,
    ) -> Any:
        token = self._authenticate()
        url = f"{self.supabase_url}/rest/v1/{path.lstrip('/')}"
        headers = {
            "apikey": self.supabase_key,
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer

        data_bytes = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data_bytes, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8").strip()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            if exc.code == 401:
                token = self._authenticate(force=True)
                headers["Authorization"] = f"Bearer {token}"
                req2 = urllib.request.Request(url, data=data_bytes, method=method, headers=headers)
                with urllib.request.urlopen(req2, timeout=10) as resp:
                    raw = resp.read().decode("utf-8").strip()
                    return json.loads(raw) if raw else None
            err_body = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"MediCore Supabase {method} {path} failed ({exc.code}): {err_body}") from exc

    # ── Read endpoints (Integration API first, Supabase fallback) ───────────────

    def list_doctors(self) -> list[dict[str, Any]]:
        if self.integration_api_key:
            try:
                return _unwrap_list(self._integration_request("GET", "doctors"), "doctors")
            except Exception as exc:
                logger.debug("Integration API /doctors fallback to Supabase: %s", exc)
        return self._supabase_request("GET", "doctors?select=*&order=doctor_number.asc") or []

    def list_patients(self) -> list[dict[str, Any]]:
        if self.integration_api_key:
            try:
                return _unwrap_list(self._integration_request("GET", "patients"), "patients")
            except Exception as exc:
                logger.debug("Integration API /patients fallback to Supabase: %s", exc)
        return self._supabase_request("GET", "patients?select=*&order=patient_number.asc") or []

    def list_appointments(self) -> list[dict[str, Any]]:
        if self.integration_api_key:
            try:
                return _unwrap_list(self._integration_request("GET", "appointments"), "appointments")
            except Exception as exc:
                logger.debug("Integration API /appointments fallback to Supabase: %s", exc)
        return self._supabase_request("GET", "appointments?select=*&order=appointment_date.asc,start_time.asc") or []

    def list_beds(self) -> list[dict[str, Any]]:
        if self.integration_api_key:
            try:
                return _unwrap_list(self._integration_request("GET", "beds"), "beds")
            except Exception as exc:
                logger.debug("Integration API /beds fallback to Supabase: %s", exc)
        return self._supabase_request("GET", "beds?select=*&order=ward_name.asc,room_number.asc") or []

    def list_admissions(self) -> list[dict[str, Any]]:
        if self.integration_api_key:
            try:
                return _unwrap_list(self._integration_request("GET", "admissions"), "admissions")
            except Exception as exc:
                logger.debug("Integration API /admissions fallback to Supabase: %s", exc)
        return self._supabase_request("GET", "admissions?select=*&order=admission_date.desc") or []

    def list_prescriptions(self, patient_id: str | None = None) -> list[dict[str, Any]]:
        q = f"prescriptions?select=*&patient_id=eq.{urllib.parse.quote(patient_id)}" if patient_id else "prescriptions?select=*"
        return self._supabase_request("GET", q) or []

    def list_medical_records(self, patient_id: str | None = None) -> list[dict[str, Any]]:
        q = f"medical_records?select=*&patient_id=eq.{urllib.parse.quote(patient_id)}" if patient_id else "medical_records?select=*"
        return self._supabase_request("GET", q) or []

    def list_vitals(self, patient_id: str | None = None) -> list[dict[str, Any]]:
        q = f"vitals?select=*&patient_id=eq.{urllib.parse.quote(patient_id)}" if patient_id else "vitals?select=*"
        return self._supabase_request("GET", q) or []

    # ── Write endpoints (Integration API first, Supabase fallback) ──────────────

    def create_patient(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self.integration_api_key:
            try:
                res = self._integration_request("POST", "patients", body=payload)
                return _unwrap_obj(res, "patient")
            except Exception as exc:
                logger.debug("Integration API POST /patients fallback to Supabase: %s", exc)
        res = self._supabase_request("POST", "patients", body=payload, prefer="return=representation")
        return res[0] if isinstance(res, list) and res else (res or {})

    def create_appointment(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self.integration_api_key:
            try:
                res = self._integration_request("POST", "appointments", body=payload)
                return _unwrap_obj(res, "appointment")
            except Exception as exc:
                logger.debug("Integration API POST /appointments fallback to Supabase: %s", exc)
        res = self._supabase_request("POST", "appointments", body=payload, prefer="return=representation")
        return res[0] if isinstance(res, list) and res else (res or {})

    def update_appointment(self, appointment_uuid: str, payload: dict[str, Any]) -> dict[str, Any]:
        if self.integration_api_key:
            try:
                res = self._integration_request(
                    "PATCH",
                    f"appointments/{urllib.parse.quote(appointment_uuid)}",
                    body=payload,
                )
                return _unwrap_obj(res, "appointment")
            except Exception as exc:
                logger.debug("Integration API PATCH /appointments fallback to Supabase: %s", exc)
        res = self._supabase_request(
            "PATCH",
            f"appointments?id=eq.{urllib.parse.quote(appointment_uuid)}",
            body=payload,
            prefer="return=representation",
        )
        return res[0] if isinstance(res, list) and res else (res or {})

    # ── Offline snapshot & schema mapping ───────────────────────────────────────

    def load_offline_snapshot(self) -> dict[str, list[dict[str, Any]]]:
        if not MEDICORE_SNAPSHOT_PATH.exists():
            return {"doctors": [], "patients": [], "appointments": [], "beds": [], "admissions": []}
        with open(MEDICORE_SNAPSHOT_PATH, encoding="utf-8") as f:
            return json.load(f)

    def fetch_bundle(self) -> tuple[dict[str, list[dict[str, Any]]], str]:
        """Fetch live MediCore tables, falling back to offline snapshot if unreachable."""
        if self.is_enabled() and not os.getenv("PYTEST_CURRENT_TEST"):
            try:
                bundle = {
                    "doctors": self.list_doctors(),
                    "patients": self.list_patients(),
                    "appointments": self.list_appointments(),
                    "beds": self.list_beds(),
                    "admissions": self.list_admissions(),
                }
                self.last_error = None
                return bundle, "live"
            except Exception as exc:
                self.last_error = str(exc)
                logger.warning("MediCore live fetch failed, using snapshot fallback: %s", exc)
        return self.load_offline_snapshot(), "snapshot"

    @staticmethod
    def map_doctor_row(d: dict[str, Any]) -> tuple[Any, ...]:
        doc_id = d.get("doctor_number") or d.get("id")
        working_days = d.get("working_days") or ["Mon", "Tue", "Wed", "Thu", "Fri"]
        if isinstance(working_days, str):
            days_str = working_days
        else:
            days_str = ",".join(str(x)[:3].title() for x in working_days)
        fee = int(float(d.get("consultation_fee") or 150))
        return (
            doc_id,
            d.get("full_name", ""),
            d.get("department", "General Medicine"),
            d.get("specialization", "Consultant"),
            "English",
            fee,
            d.get("doctor_number") or "OPD-1",
            20,
            days_str,
        )

    @staticmethod
    def map_patient_row(p: dict[str, Any], now_iso: str) -> tuple[Any, ...]:
        pat_id = p.get("patient_number") or p.get("id")
        allergies = p.get("known_allergies") or "None reported"
        if isinstance(allergies, list):
            allergies = ", ".join(str(a) for a in allergies) or "None reported"
        phone = p.get("phone") or "+1-555-0000"
        return (
            pat_id,
            p.get("full_name", ""),
            phone,
            p.get("date_of_birth") or "1990-01-01",
            (p.get("gender") or "other").title(),
            "en",
            "0000",
            p.get("blood_group") or "MediCore",
            p.get("emergency_contact_name") or "",
            p.get("emergency_contact_phone") or "",
            str(allergies),
            p.get("created_at") or now_iso,
        )

    @staticmethod
    def map_appointment_row(
        a: dict[str, Any],
        doc_by_uuid: dict[str, dict[str, Any]],
        pat_by_uuid: dict[str, dict[str, Any]],
        now_iso: str,
    ) -> tuple[Any, ...] | None:
        doc = doc_by_uuid.get(a.get("doctor_id", ""))
        pat = pat_by_uuid.get(a.get("patient_id", ""))
        if not doc or not pat:
            return None
        doc_id = doc.get("doctor_number") or doc.get("id")
        pat_id = pat.get("patient_number") or pat.get("id")
        raw_status = (a.get("status") or "confirmed").upper()
        status_map = {
            "CONFIRMED": "BOOKED",
            "SCHEDULED": "BOOKED",
            "COMPLETED": "COMPLETED",
            "CANCELLED": "CANCELLED",
            "NO_SHOW": "CANCELLED",
            "CHECKED_IN": "CHECKED_IN",
        }
        status = status_map.get(raw_status, "BOOKED")
        start_time = str(a.get("start_time") or "09:00:00")[:5]
        return (
            a.get("id"),
            pat_id,
            doc_id,
            a.get("department") or doc.get("department") or "General Medicine",
            a.get("appointment_date") or "",
            start_time,
            "OPD Consultation",
            "",
            status,
            0,
            None,
            0.1,
            a.get("reason") or a.get("notes") or "",
            a.get("created_at") or now_iso,
            a.get("updated_at") or now_iso,
        )


medicore_client = MediCoreClient()
