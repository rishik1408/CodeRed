"""Single source of truth loader for all synthetic hospital seed data, knowledge base, and demo scenarios."""

from __future__ import annotations

import copy
import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any


DEFAULT_SYNTHETIC_DATA_PATH = Path(__file__).resolve().parent / "synthetic_hospital_data.json"


def get_synthetic_data_path() -> Path:
    """Resolve the synthetic hospital dataset path, allowing env override."""
    override = (os.getenv("AROGYA_SYNTHETIC_DATA_PATH") or "").strip()
    return Path(override) if override else DEFAULT_SYNTHETIC_DATA_PATH


@lru_cache(maxsize=4)
def _load_cached(path_str: str) -> dict[str, Any]:
    with Path(path_str).open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object in {path_str}")
    return data


def load_synthetic_data(path: Path | None = None) -> dict[str, Any]:
    """Load and return a deep copy of the synthetic hospital dataset."""
    target = path or get_synthetic_data_path()
    return copy.deepcopy(_load_cached(str(target.resolve())))


def clear_synthetic_data_cache() -> None:
    """Clear the cached synthetic dataset (useful after editing JSON or in tests)."""
    _load_cached.cache_clear()


def get_hospital_profile(path: Path | None = None) -> dict[str, Any]:
    return load_synthetic_data(path).get("hospital", {})


def get_slot_schedule(path: Path | None = None) -> dict[str, Any]:
    return load_synthetic_data(path).get("slot_schedule", {})


def get_demo_accounts(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("demo_accounts", [])


def get_doctors(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("doctors", [])


def get_patients(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("patients", [])


def get_appointments(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("appointments", [])


def get_billing_and_reports(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("billing_and_reports", [])


def get_department_queues(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("department_queues", [])


def get_notifications(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("notifications", [])


def get_audit_logs(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("audit_logs", [])


def get_knowledge_base_entries(path: Path | None = None) -> list[dict[str, Any]]:
    return load_synthetic_data(path).get("knowledge_base", [])


def get_telegram_demo_patients(path: Path | None = None) -> list[dict[str, Any]]:
    """Return synthetic patient records designated for Telegram demo quick-link buttons."""
    data = load_synthetic_data(path)
    demo_ids = data.get("telegram_demo_patient_ids", [])
    by_id = {p["patient_id"]: p for p in data.get("patients", []) if "patient_id" in p}
    return [by_id[pid] for pid in demo_ids if pid in by_id]


def get_demo_scenarios(d1: str, d2: str, path: Path | None = None) -> list[dict[str, Any]]:
    """Return demo conversation scenarios with relative date placeholders formatted."""
    scenarios = load_synthetic_data(path).get("demo_scenarios", [])
    for sc in scenarios:
        sc["turns"] = [
            turn.replace("{d1}", d1).replace("{d2}", d2)
            for turn in sc.get("turns", [])
        ]
    return scenarios
