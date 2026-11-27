"""Privacy, PII masking, and authorization guardrails for logs and dashboards."""

from __future__ import annotations

import re
from typing import Any


# Patterns for sensitive identifiers (Indian & general healthcare PII)
AADHAAR_RE = re.compile(r"\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b")
PAN_RE = re.compile(r"\b([A-Z]{5})(\d{4})([A-Z])\b", re.IGNORECASE)
PHONE_RE = re.compile(r"(?<!\d)(\+?91[\s-]?)?([6-9]\d{2})(\d{4})(\d{3})(?!\d)")
CARD_RE = re.compile(r"\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b")
DOB_RE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{2})[/-](\d{2})[/-](\d{4})\b")


def mask_phone(phone: str | None) -> str:
    if not phone:
        return ""
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 4:
        return "****"
    return f"******{digits[-4:]}"


def mask_aadhaar(value: str | None) -> str:
    if not value:
        return ""
    digits = re.sub(r"\D", "", value)
    if len(digits) != 12:
        return "XXXX-XXXX-****"
    return f"XXXX-XXXX-{digits[-4:]}"


def mask_dob(dob: str | None) -> str:
    if not dob:
        return ""
    if len(dob) >= 4:
        return f"**/**/{dob[:4]}" if dob[:4].isdigit() else f"**/**/{dob[-4:]}"
    return "**/**/****"


def redact_text_for_logs(text: str) -> str:
    """Mask Aadhaar, PAN, card numbers, and phone numbers before writing logs/dashboards."""
    if not text:
        return text
    masked = CARD_RE.sub(r"XXXX-XXXX-XXXX-\4", text)
    masked = AADHAAR_RE.sub(r"XXXX-XXXX-\3", masked)
    masked = PAN_RE.sub(lambda m: f"{m.group(1)[:2]}XXX****{m.group(3).upper()}", masked)
    masked = PHONE_RE.sub(lambda m: f"{m.group(1) or ''}******{m.group(4)}", masked)
    return masked


def mask_patient_record(patient: dict[str, Any] | None) -> dict[str, Any] | None:
    """Return a copy of a patient record safe for supervisor dashboards and audit logs."""
    if not patient:
        return None
    safe = dict(patient)
    if safe.get("phone"):
        safe["phone"] = mask_phone(str(safe["phone"]))
    if safe.get("aadhaar_last4"):
        safe["aadhaar_last4"] = f"XXXX-XXXX-{safe['aadhaar_last4']}"
    if safe.get("dob"):
        safe["dob"] = mask_dob(str(safe["dob"]))
    if safe.get("emergency_contact_phone"):
        safe["emergency_contact_phone"] = mask_phone(str(safe["emergency_contact_phone"]))
    return safe


def mask_dict_values(data: Any) -> Any:
    """Recursively mask sensitive fields in dicts/lists for tool logs & audit trails."""
    sensitive_keys = {"phone", "mobile", "aadhaar", "pan", "dob", "card", "otp", "token_secret"}
    if isinstance(data, dict):
        out: dict[str, Any] = {}
        for k, v in data.items():
            kl = k.lower()
            if kl in {"phone", "mobile", "emergency_contact_phone"} and isinstance(v, str):
                out[k] = mask_phone(v)
            elif "aadhaar" in kl and isinstance(v, str):
                out[k] = mask_aadhaar(v)
            elif kl == "dob" and isinstance(v, str):
                out[k] = mask_dob(v)
            elif any(sk in kl for sk in sensitive_keys) and isinstance(v, str):
                out[k] = redact_text_for_logs(v)
            else:
                out[k] = mask_dict_values(v)
        return out
    if isinstance(data, list):
        return [mask_dict_values(item) for item in data]
    if isinstance(data, str):
        return redact_text_for_logs(data)
    return data
