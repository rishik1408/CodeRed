"""Multilingual patient-journey orchestrator combining deterministic safety, state machine,
grounded RAG retrieval, and realistic hospital tool execution."""

from __future__ import annotations

import json
import re
import time
import uuid
from datetime import datetime, timedelta
from typing import Any

from backend.config import settings
from backend.db import db_session, today_str, utc_now_iso
from backend.gemini_brain import craft_smart_reply, is_enabled as gemini_is_enabled, plan_turn as gemini_plan_turn
from backend.knowledge import knowledge_base
from backend.privacy import mask_dict_values, redact_text_for_logs
from backend.safety import SafetyAssessment, evaluate_safety
from backend.state_machine import JourneyState, transition_state
from backend.medicore_client import medicore_client
from backend.synthetic_data import get_doctors
from backend.tools import (
    book_appointment,
    cancel_appointment,
    check_doctor_availability,
    check_in_and_queue_status,
    execute_tool,
    get_billing_and_report_status,
    get_departments_and_doctors,
    get_preparation_instructions,
    log_audit,
    lookup_patient,
    register_patient,
    reschedule_appointment,
    send_patient_notification,
    verify_patient_identity,
)


def _apply_voice_gender(text: str, gender: str = "female") -> str:
    """Adapt first-person Hindi/Hinglish assistant verb forms for male vs female voices."""
    if gender != "male" or not text:
        return text
    replacements = [
        (r"\bkar sakti hoon\b", "kar sakta hoon"),
        (r"\bnahi kar sakti\b", "nahi kar sakta"),
        (r"\bbata sakti hoon\b", "bata sakta hoon"),
        (r"\bkar rahi hoon\b", "kar raha hoon"),
        (r"\bconnect kar rahi hoon\b", "connect kar raha hoon"),
        (r"\bhold kar rahi hoon\b", "hold kar raha hoon"),
        (r"\bkarti hoon\b", "karta hoon"),
        (r"\bsakti hoon\b", "sakta hoon"),
        (r"\brahi hoon\b", "raha hoon"),
        (r"सकती हूँ", "सकता हूँ"),
        (r"नहीं कर सकती", "नहीं कर सकता"),
        (r"रही हूँ", "रहा हूँ"),
        (r"करती हूँ", "करता हूँ"),
        (r"बताती हूँ", "बताता हूँ"),
    ]
    out = text
    for pattern, repl in replacements:
        out = re.sub(pattern, repl, out)
    return out


HINGLISH_MARKERS = {
    "mujhe", "mera", "meri", "mere", "karna", "karni", "karein", "karo", "chahiye",
    "batao", "batayein", "kal", "aaj", "subah", "shaam", "baje", "namaste", "ji",
    "kya", "hai", "hain", "nahi", "pehle", "baad", "dikhana", "dikkat", "dard",
    "khali", "pet", "paani", "kripya", "aap", "main", "hum", "se", "ke", "liye",
    "appointment", "book", "test", "report", "kab", "kahan", "kitna", "paisa",
    "bukhar", "doctor", "saans", "seene", "chhati", "bhool", "badalna", "shift",
}

DEPT_KEYWORDS: dict[str, tuple[str, str]] = {
    "cardiology": ("Cardiology", "DOC-CARD-01"),
    "cardiologist": ("Cardiology", "DOC-CARD-01"),
    "cardiac": ("Cardiology", "DOC-CARD-01"),
    "heart": ("Cardiology", "DOC-CARD-01"),
    "bp": ("Cardiology", "DOC-CARD-01"),
    "ecg": ("Cardiology", "DOC-CARD-01"),
    "echo": ("Cardiology", "DOC-CARD-01"),
    "कार्डियोलॉजी": ("Cardiology", "DOC-CARD-01"),
    "हृदय": ("Cardiology", "DOC-CARD-01"),
    "दिल": ("Cardiology", "DOC-CARD-01"),
    "hrudaya": ("Cardiology", "DOC-CARD-01"),
    "ಕಾರ್ಡಿಯಾಲಜಿ": ("Cardiology", "DOC-CARD-01"),
    "ಹೃದಯ": ("Cardiology", "DOC-CARD-01"),
    "general medicine": ("General Medicine", "DOC-GMED-01"),
    "general physician": ("General Medicine", "DOC-GMED-01"),
    "physician": ("General Medicine", "DOC-GMED-01"),
    "checkup": ("General Medicine", "DOC-GMED-01"),
    "diabetes": ("General Medicine", "DOC-GMED-01"),
    "thyroid": ("General Medicine", "DOC-GMED-01"),
    "fever": ("General Medicine", "DOC-GMED-01"),
    "cold": ("General Medicine", "DOC-GMED-01"),
    "cough": ("General Medicine", "DOC-GMED-01"),
    "headache": ("General Medicine", "DOC-GMED-01"),
    "migraine": ("General Medicine", "DOC-GMED-01"),
    "fatigue": ("General Medicine", "DOC-GMED-01"),
    "weakness": ("General Medicine", "DOC-GMED-01"),
    "जनरल मेडिसिन": ("General Medicine", "DOC-GMED-01"),
    "सामान्य चिकित्सा": ("General Medicine", "DOC-GMED-01"),
    "फिजिशियन": ("General Medicine", "DOC-GMED-01"),
    "ಜನರಲ್ ಮೆಡಿಸಿನ್": ("General Medicine", "DOC-GMED-01"),
    "ಸಾಮಾನ್ಯ": ("General Medicine", "DOC-GMED-01"),
    "jwara": ("General Medicine", "DOC-GMED-01"),
    "ಜ್ವರ": ("General Medicine", "DOC-GMED-01"),
    "orthopedics": ("Orthopedics", "DOC-ORTH-01"),
    "orthopedic": ("Orthopedics", "DOC-ORTH-01"),
    "orthopedist": ("Orthopedics", "DOC-ORTH-01"),
    "ortho": ("Orthopedics", "DOC-ORTH-01"),
    "knee": ("Orthopedics", "DOC-ORTH-01"),
    "joint": ("Orthopedics", "DOC-ORTH-01"),
    "back pain": ("Orthopedics", "DOC-ORTH-01"),
    "shoulder": ("Orthopedics", "DOC-ORTH-01"),
    "ankle": ("Orthopedics", "DOC-ORTH-01"),
    "fracture": ("Orthopedics", "DOC-ORTH-01"),
    "sprain": ("Orthopedics", "DOC-ORTH-01"),
    "bone": ("Orthopedics", "DOC-ORTH-01"),
    "ghutne": ("Orthopedics", "DOC-ORTH-01"),
    "ऑर्थोपेडिक्स": ("Orthopedics", "DOC-ORTH-01"),
    "हड्डी": ("Orthopedics", "DOC-ORTH-01"),
    "घुटने": ("Orthopedics", "DOC-ORTH-01"),
    "जोड़ों": ("Orthopedics", "DOC-ORTH-01"),
    "moole": ("Orthopedics", "DOC-ORTH-01"),
    "ಮೂಳೆ": ("Orthopedics", "DOC-ORTH-01"),
    "ಮಂಡಿ": ("Orthopedics", "DOC-ORTH-01"),
    "ಆರ್ಥೋಪೆಡಿಕ್ಸ್": ("Orthopedics", "DOC-ORTH-01"),
    "pediatrics": ("Pediatrics", "DOC-PEDI-01"),
    "pediatric": ("Pediatrics", "DOC-PEDI-01"),
    "pediatrician": ("Pediatrics", "DOC-PEDI-01"),
    "child": ("Pediatrics", "DOC-PEDI-01"),
    "baby": ("Pediatrics", "DOC-PEDI-01"),
    "bachcha": ("Pediatrics", "DOC-PEDI-01"),
    "vaccination": ("Pediatrics", "DOC-PEDI-01"),
    "पीडियाट्रिक्स": ("Pediatrics", "DOC-PEDI-01"),
    "बच्चों": ("Pediatrics", "DOC-PEDI-01"),
    "शिशु": ("Pediatrics", "DOC-PEDI-01"),
    "टीकाकरण": ("Pediatrics", "DOC-PEDI-01"),
    "gynecology": ("Gynecology", "DOC-GYNA-01"),
    "gynecologist": ("Gynecology", "DOC-GYNA-01"),
    "gynaecologist": ("Gynecology", "DOC-GYNA-01"),
    "gynaecology": ("Gynecology", "DOC-GYNA-01"),
    "obg": ("Gynecology", "DOC-GYNA-01"),
    "pregnancy": ("Gynecology", "DOC-GYNA-01"),
    "anc": ("Gynecology", "DOC-GYNA-01"),
    "गायनेकोलॉजी": ("Gynecology", "DOC-GYNA-01"),
    "स्त्री रोग": ("Gynecology", "DOC-GYNA-01"),
    "महिला": ("Gynecology", "DOC-GYNA-01"),
    "गर्भावस्था": ("Gynecology", "DOC-GYNA-01"),
    "gastroenterology": ("Gastroenterology", "DOC-GAST-01"),
    "gastroenterologist": ("Gastroenterology", "DOC-GAST-01"),
    "gastro": ("Gastroenterology", "DOC-GAST-01"),
    "stomach": ("Gastroenterology", "DOC-GAST-01"),
    "liver": ("Gastroenterology", "DOC-GAST-01"),
    "acidity": ("Gastroenterology", "DOC-GAST-01"),
    "gastritis": ("Gastroenterology", "DOC-GAST-01"),
    "heartburn": ("Gastroenterology", "DOC-GAST-01"),
    "bloating": ("Gastroenterology", "DOC-GAST-01"),
    "endoscopy": ("Gastroenterology", "DOC-GAST-01"),
    "गैस्ट्रोएंटरोलॉजी": ("Gastroenterology", "DOC-GAST-01"),
    "गैस्ट्रो": ("Gastroenterology", "DOC-GAST-01"),
    "पेट": ("Gastroenterology", "DOC-GAST-01"),
    "लिवर": ("Gastroenterology", "DOC-GAST-01"),
    "radiology": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "radiologist": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "ultrasound": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "mri": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "x-ray": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "xray": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "scan": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "रेडियोलॉजी": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "अल्ट्रासाउंड": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "एमआरआई": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "एक्स-रे": ("Radiology & Diagnostics", "DOC-RADI-01"),
    "neurology": ("Neurology", "DOC-0202"),
    "neurologist": ("Neurology", "DOC-0202"),
    "pulmonology": ("Pulmonology", "DOC-0207"),
    "pulmonologist": ("Pulmonology", "DOC-0207"),
    "dermatology": ("Dermatology", "DOC-0208"),
    "dermatologist": ("Dermatology", "DOC-0208"),
    "skin": ("Dermatology", "DOC-0208"),
    "emergency": ("Emergency", "DOC-0206"),
    "internal medicine": ("Internal Medicine", "DOC-0205"),
}

# Merge doctor names and aliases from MediCore snapshot and synthetic dataset
for _doc in get_doctors():
    _pair = (_doc["department"], _doc["doctor_id"])
    DEPT_KEYWORDS.setdefault(_doc["department"].lower(), _pair)
    DEPT_KEYWORDS.setdefault(_doc["name"].lower(), _pair)
    for _alias in _doc.get("aliases", []):
        DEPT_KEYWORDS[_alias.lower()] = _pair

for _mdoc in medicore_client.load_offline_snapshot().get("doctors", []):
    _md_id = _mdoc.get("doctor_number") or _mdoc.get("id")
    _md_dept = _mdoc.get("department") or "General Medicine"
    _md_name = (_mdoc.get("full_name") or "").strip()
    if _md_id and _md_name:
        _mpair = (_md_dept, _md_id)
        DEPT_KEYWORDS.setdefault(_md_dept.lower(), _mpair)
        DEPT_KEYWORDS[_md_name.lower()] = _mpair
        _short = _md_name.replace("Dr. ", "").replace("Dr.", "").strip().lower()
        if _short:
            DEPT_KEYWORDS[_short] = _mpair

_DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

_WEEKDAY_MAP = {
    "monday": 0, "mon": 0, "somwar": 0, "somvaar": 0, "सोमवार": 0,
    "tuesday": 1, "tue": 1, "mangalwar": 1, "mangalvaar": 1, "मंगलवार": 1,
    "wednesday": 2, "wed": 2, "budhwar": 2, "budhvaar": 2, "बुधवार": 2,
    "thursday": 3, "thu": 3, "guruwar": 3, "guruvaar": 3, "गुरुवार": 3,
    "friday": 4, "fri": 4, "shukrawar": 4, "shukravaar": 4, "शुक्रवार": 4,
    "saturday": 5, "sat": 5, "shanivar": 5, "shanivaar": 5, "शनिवार": 5,
    "sunday": 6, "sun": 6, "ravivar": 6, "ravivaar": 6, "रविवार": 6,
}


def _next_weekday_iso(target_weekday: int) -> str:
    base = datetime.now().date()
    days_ahead = (target_weekday - base.weekday()) % 7
    if days_ahead == 0:
        days_ahead = 7
    return (base + timedelta(days=days_ahead)).isoformat()

MONTH_MAP = {
    "jan": 1, "january": 1, "janvari": 1, "janvary": 1,
    "feb": 2, "february": 2, "febuary": 2, "farvari": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4, "aprail": 4,
    "may": 5, "mai": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7, "julai": 7,
    "aug": 8, "august": 8, "agast": 8, "augst": 8,
    "sep": 9, "sept": 9, "september": 9, "septmber": 9, "sitambar": 9,
    "oct": 10, "october": 10, "aktubar": 10,
    "nov": 11, "november": 11, "navambar": 11,
    "dec": 12, "december": 12, "disambar": 12,
}

_CARDINALS_0_19 = {
    "zero": 0, "oh": 0, "o": 0,
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
    "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19,
}
_TENS_MAP = {
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50,
    "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
}
_ORDINALS_MAP = {
    "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5,
    "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9, "tenth": 10,
    "eleventh": 11, "twelfth": 12, "thirteenth": 13, "fourteenth": 14, "fifteenth": 15,
    "sixteenth": 16, "seventeenth": 17, "eighteenth": 18, "nineteenth": 19,
    "twentieth": 20, "thirtieth": 30,
    "twenty first": 21, "twenty-first": 21, "twenty second": 22, "twenty-second": 22,
    "twenty third": 23, "twenty-third": 23, "twenty fourth": 24, "twenty-fourth": 24,
    "twenty fifth": 25, "twenty-fifth": 25, "twenty sixth": 26, "twenty-sixth": 26,
    "twenty seventh": 27, "twenty-seventh": 27, "twenty eighth": 28, "twenty-eighth": 28,
    "twenty ninth": 29, "twenty-ninth": 29, "thirty first": 31, "thirty-first": 31,
}


def _valid_past_date(year: int, month: int, day: int, today: str) -> str | None:
    if year < 1900 or month < 1 or month > 12 or day < 1 or day > 31:
        return None
    try:
        iso = datetime(year, month, day).strftime("%Y-%m-%d")
    except ValueError:
        return None
    return iso if iso < today else None


def _expand_year(year_str: str, today_year: int) -> int:
    y = int(year_str)
    if len(year_str) == 2:
        return (2000 + y) if y <= (today_year % 100) else (1900 + y)
    return y


def _normalize_spoken_date_words(text: str) -> str:
    """Convert spoken English/STT date words (e.g. 'fourteenth august two thousand seven') to digits."""
    s = text.lower()
    # Spoken 4-digit years: 'two thousand [and] seven', 'nineteen eighty eight', 'twenty oh seven'
    two_digit_words = {**_CARDINALS_0_19}
    for tens_w, tens_v in _TENS_MAP.items():
        two_digit_words[tens_w] = tens_v
        for ones_w, ones_v in _CARDINALS_0_19.items():
            if 1 <= ones_v <= 9:
                two_digit_words[f"{tens_w} {ones_w}"] = tens_v + ones_v
                two_digit_words[f"{tens_w}-{ones_w}"] = tens_v + ones_v

    def _repl_2k(m: re.Match[str]) -> str:
        tail = m.group(1)
        if not tail:
            return "2000"
        val = two_digit_words.get(tail.strip())
        return str(2000 + val) if val is not None and val < 100 else m.group(0)

    tail_pat = "|".join(sorted(two_digit_words.keys(), key=len, reverse=True))
    s = re.sub(rf"\btwo\s+thousand(?:\s+and)?(?:\s+({tail_pat}))?\b", _repl_2k, s)

    def _repl_century(prefix: int):
        def _inner(m: re.Match[str]) -> str:
            g1 = m.group(1)
            if g1 == "hundred":
                return str(prefix * 100)
            if g1.startswith("oh ") or g1.startswith("o ") or g1.startswith("zero "):
                digit = _CARDINALS_0_19.get(g1.split()[-1])
                if digit is not None and 0 <= digit <= 9:
                    return str(prefix * 100 + digit)
            val = two_digit_words.get(g1)
            if val is not None and 0 <= val <= 99:
                return str(prefix * 100 + val)
            return m.group(0)
        return _inner

    century_tail = rf"(?:hundred|(?:oh|o|zero)\s+(?:one|two|three|four|five|six|seven|eight|nine)|{tail_pat})"
    s = re.sub(rf"\bnineteen\s+({century_tail})\b", _repl_century(19), s)
    s = re.sub(rf"\btwenty\s+(hundred|(?:oh|o|zero)\s+(?:one|two|three|four|five|six|seven|eight|nine)|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:\s+(?:one|two|three|four|five|six|seven|eight|nine))?)\b", _repl_century(20), s)

    # Ordinals ('fourteenth', 'twenty-second')
    ord_pat = "|".join(sorted(_ORDINALS_MAP.keys(), key=len, reverse=True))
    s = re.sub(rf"\b({ord_pat})\b", lambda m: str(_ORDINALS_MAP[m.group(1)]), s)

    # Remaining day/month cardinals ('twenty four' -> 24, 'oh eight' -> 08, 'fourteen' -> 14)
    s = re.sub(
        r"\b(?:oh|o|zero)\s+(one|two|three|four|five|six|seven|eight|nine)\b",
        lambda m: f"0{_CARDINALS_0_19[m.group(1)]}",
        s,
    )
    card_pat = "|".join(sorted(two_digit_words.keys(), key=len, reverse=True))
    s = re.sub(rf"\b({card_pat})\b", lambda m: str(two_digit_words[m.group(1)]), s)
    return s


def parse_flexible_dob(text: str, today: str, awaiting_dob: bool = False) -> tuple[str | None, str | None]:
    """Flexibly parse DOB and optional future slot date from text, voice ASR, or Hinglish."""
    lower = text.lower()
    has_dob_cue = bool(re.search(r"\b(dob|d\.o\.b|birth|born|birthday|janam|tarikh|date of birth)\b", lower))
    allow_relaxed = awaiting_dob or has_dob_cue

    # Normalize spoken words only when useful so normal text stays fast
    norm = _normalize_spoken_date_words(text)
    today_year = int(today[:4])
    month_pat = "|".join(sorted(MONTH_MAP.keys(), key=len, reverse=True))

    cand_dob: str | None = None
    slot_date: str | None = None

    # 1. Year-first (YYYY-MM-DD, YYYY / MM / DD, YYYY.MM.DD, or space-separated when relaxed)
    sep_y = r"(?:\s*[-/.]\s*|\s+)" if allow_relaxed else r"\s*[-/.]\s*"
    for m in re.finditer(rf"(?<!\d)((?:19|20)\d{{2}}){sep_y}(\d{{1,2}}){sep_y}(\d{{1,2}})(?!\d)", norm):
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            try:
                iso = datetime(y, mo, d).strftime("%Y-%m-%d")
            except ValueError:
                continue
            if iso < today and cand_dob is None:
                cand_dob = iso
            elif iso >= today and slot_date is None:
                slot_date = iso

    # 2. Named Month: Day Month Year ("14th of August 2007", "14 aug 07", "14 tarikh august 2007")
    if cand_dob is None:
        yr_pat = r"((?:19|20)\d{2}|\d{2})" if allow_relaxed else r"((?:19|20)\d{2})"
        nat_dmy = re.search(
            rf"(?<!\d)(\d{{1,2}})(?:st|nd|rd|th)?(?:\s+(?:of|tarikh))?[\s,/-]+({month_pat})\b[\s,/-]+{yr_pat}(?!\d)",
            norm,
        )
        if nat_dmy:
            d = int(nat_dmy.group(1))
            mo = MONTH_MAP[nat_dmy.group(2)]
            y = _expand_year(nat_dmy.group(3), today_year)
            cand_dob = _valid_past_date(y, mo, d, today)

    # 3. Named Month first: Month Day Year ("August 14th, 2007", "May 14 1988")
    if cand_dob is None:
        yr_pat = r"((?:19|20)\d{2}|\d{2})" if allow_relaxed else r"((?:19|20)\d{2})"
        nat_mdy = re.search(
            rf"\b({month_pat})\b[\s,/-]+(\d{{1,2}})(?:st|nd|rd|th)?[\s,/-]+{yr_pat}(?!\d)",
            norm,
        )
        if nat_mdy:
            mo = MONTH_MAP[nat_mdy.group(1)]
            d = int(nat_mdy.group(2))
            y = _expand_year(nat_mdy.group(3), today_year)
            cand_dob = _valid_past_date(y, mo, d, today)

    # 4. Numeric DMY or MDY with flexible spacing around '/', '-', '.', or spaces
    if cand_dob is None:
        sep_d = r"(?:\s*[-/.]\s*|\s+)" if allow_relaxed else r"\s*[-/.]\s*"
        yr_pat = r"((?:19|20)\d{2}|\d{2})" if allow_relaxed else r"((?:19|20)\d{2})"
        for m in re.finditer(rf"(?<!\d)(\d{{1,2}})(?:st|nd|rd|th)?{sep_d}(\d{{1,2}}){sep_d}{yr_pat}(?!\d)", norm):
            a, b = int(m.group(1)), int(m.group(2))
            y = _expand_year(m.group(3), today_year)
            # Prefer DD/MM/YYYY (Indian standard), fall back to MM/DD/YYYY if b > 12 and a <= 12
            cand = _valid_past_date(y, b, a, today)
            if cand is None and a <= 12 and b > 12:
                cand = _valid_past_date(y, a, b, today)
            if cand is not None:
                cand_dob = cand
                break

    # 5. Compact 8-digit DOB (e.g. '14082007' or '20070814') when explicitly expecting DOB
    if cand_dob is None and allow_relaxed:
        for m in re.finditer(r"(?<!\d)(\d{8})(?!\d)", norm):
            digits = m.group(1)
            # Try DDMMYYYY first, then YYYYMMDD
            cand = _valid_past_date(int(digits[4:8]), int(digits[2:4]), int(digits[0:2]), today)
            if cand is None and digits[:2] in {"19", "20"}:
                cand = _valid_past_date(int(digits[0:4]), int(digits[4:6]), int(digits[6:8]), today)
            if cand is not None:
                cand_dob = cand
                break

    return cand_dob, slot_date


def detect_language(text: str, current_lang: str = "en") -> str:
    if any("\u0c80" <= ch <= "\u0cff" for ch in text):
        return "kn"
    if any("\u0900" <= ch <= "\u097f" for ch in text):
        return "hi"
    words = set(re.findall(r"[a-z]+", text.lower()))
    kanglish_markers = words & {
        "namaskara", "naale", "ivattu", "naadiddu", "beku", "maadi", "maadbeku",
        "nanna", "hesaru", "samaya", "beligge", "sanje", "madhyahna", "dhanyavaada",
        "dhanyavadagalu", "dayavittu", "gante", "vaidya", "aaspate", "novu", "howdu",
        "illa", "sari", "yaavaga", "torisi", "raddu", "badalayisi", "hrudaya", "moole",
    }
    if len(kanglish_markers) >= 2 or (len(kanglish_markers) >= 1 and current_lang == "kn"):
        return "kn"
    hinglish_hits = len(words & HINGLISH_MARKERS)
    # Count strictly Hindi words (exclude shared English words like book/appointment/doctor/test/report)
    strict_hindi = words & {
        "mujhe", "mera", "meri", "mere", "karna", "karni", "karein", "karo", "chahiye", "chahie",
        "batao", "batayein", "bataiye", "kal", "aaj", "subah", "shaam", "baje", "namaste", "namaskar", "ji",
        "kya", "hai", "hain", "nahi", "pehle", "baad", "dikhana", "dikkat", "dard",
        "khali", "pet", "paani", "kripya", "aap", "main", "hum", "se", "ke", "liye",
        "kab", "kahan", "kitna", "paisa", "bukhar", "saans", "seene", "chhati", "badalna",
        "kaise", "ho", "haal", "shukriya", "dhanyavaad", "madad", "parson", "parso",
    }
    if len(strict_hindi) >= 2 or (len(strict_hindi) >= 1 and hinglish_hits >= 2):
        return "hinglish"
    if re.search(r"\b(vanakkam|namaskara)\b", text.lower()):
        return "en"
    return current_lang if len(words) <= 2 else "en"


def is_hindi_mode(lang: str) -> bool:
    return lang in {"hi", "hinglish"}


def extract_entities(text: str, awaiting_field: str | None = None) -> dict[str, Any]:
    entities: dict[str, Any] = {}
    text = text.translate(_DEVANAGARI_DIGITS)
    lower = text.lower()

    # Phone number (10 digits starting 6-9)
    phone_m = re.search(r"(?<!\d)(?:\+?91[\s-]?)?([6-9]\d{9})(?!\d)", re.sub(r"[\s-](?=\d{4})", "", text))
    if not phone_m:
        compact = re.sub(r"[\s-]", "", text)
        phone_m = re.search(r"(?:\+?91)?([6-9]\d{9})(?!\d)", compact)
    if phone_m:
        entities["phone"] = phone_m.group(1)

    # Patient ID or Appointment ID
    pat_m = re.search(r"\b(PAT-[A-Z0-9]{4,8})\b", text, re.IGNORECASE)
    if pat_m:
        entities["patient_id"] = pat_m.group(1).upper()
    apt_m = re.search(r"\b(APT-[A-Z0-9]{4,8})\b", text, re.IGNORECASE)
    if apt_m:
        entities["appointment_id"] = apt_m.group(1).upper()

    # DOB & future ISO date extraction (flexible separators, spoken words, DMY/MDY, compact digits)
    today = today_str(0)
    cand_dob, parsed_slot_date = parse_flexible_dob(text, today, awaiting_dob=(awaiting_field == "dob"))
    if parsed_slot_date and "slot_date" not in entities:
        entities["slot_date"] = parsed_slot_date
    if cand_dob:
        entities["dob"] = cand_dob

    # Name extraction (avoid mistaking verbs/phrases after "I am" for a person's name)
    non_name_starts = {
        "calling", "looking", "feeling", "having", "trying", "here", "sick",
        "pregnant", "suffering", "at", "from", "very", "so", "really", "not",
        "unable", "worried", "panicking", "confused", "angry", "fine", "okay",
        "good", "going", "coming", "asking", "checking", "waiting", "late",
        "a", "an", "the", "in", "on", "for", "new", "returning", "sorry",
    }
    explicit_name_m = re.search(
        r"(?:my name is|patient name is|name is|mera naam|naam|मेरा\s+नाम|नाम)\s+([^\d,.\n]+?)(?=\s+(?:hai|hoon|hu|है|हूँ|हूं|and|my|phone|dob|for|from|to|with|और|मेरा|फ़ोन|फोन|मोबाइल)\b|$|[,.])",
        text,
        re.IGNORECASE,
    )
    iam_name_m = re.search(
        r"\b(?:i am|i'm)\s+([A-Za-z]+(?:\s+[A-Za-z]+){0,2})",
        text,
        re.IGNORECASE,
    )
    name_m = explicit_name_m or iam_name_m
    if name_m:
        cand = " ".join(name_m.group(1).strip().split()[:3])
        first_word = cand.split()[0].lower() if cand.split() else ""
        if len(cand) >= 2 and (explicit_name_m or first_word not in non_name_starts):
            entities["full_name"] = cand if any("\u0900" <= ch <= "\u097f" for ch in cand) else cand.title()
    elif awaiting_field == "full_name":
        # Direct answer like "Karan Malhotra" or "राहुल शर्मा"
        clean_words = re.findall(r"[A-Za-z\u0900-\u097f]+", text)
        stop = {"hi", "hello", "yes", "no", "my", "name", "is", "its", "it", "मेरा", "नाम", "है", "जी"}
        filtered = [w for w in clean_words if w.lower() not in stop]
        if 1 <= len(filtered) <= 3:
            joined = " ".join(filtered)
            entities["full_name"] = joined if any("\u0900" <= ch <= "\u097f" for ch in joined) else joined.title()

    # Department & Doctor matching (supports multiple departments in one utterance, EN/HI/Hinglish)
    matched_depts: list[tuple[int, str, str]] = []
    for kw, (dept, doc_id) in DEPT_KEYWORDS.items():
        is_ascii = all(ord(c) < 128 for c in kw)
        if is_ascii:
            m = re.search(rf"\b{re.escape(kw)}\b", lower)
            if m:
                matched_depts.append((m.start(), dept, doc_id))
        else:
            pos = text.find(kw)
            if pos >= 0:
                matched_depts.append((pos, dept, doc_id))
    matched_depts.sort(key=lambda x: x[0])
    unique_depts: list[tuple[str, str]] = []
    seen_dept_names: set[str] = set()
    for _, d_name, d_id in matched_depts:
        key = d_name.lower()
        if key not in seen_dept_names:
            seen_dept_names.add(key)
            unique_depts.append((d_name, d_id))
    if unique_depts:
        entities["departments"] = unique_depts
        entities["department"] = unique_depts[0][0]
        entities["doctor_id"] = unique_depts[0][1]

    if re.search(r"\b(all|both|every|appointments|bookings|sabhi|saare|dono)\b", lower):
        entities["cancel_all_matching"] = True

    # Date extraction (avoid overwriting DOB; supports EN, Hinglish, Devanagari, and weekdays)
    if re.search(r"\b(today|aaj|ivattu)\b", lower) or any(w in text for w in ("आज", "ಇವತ್ತು")):
        entities["slot_date"] = today_str(0)
    elif re.search(r"\b(day after tomorrow|parson|parso|naadiddu)\b", lower) or any(w in text for w in ("परसों", "ನಾಡಿದ್ದು")):
        entities["slot_date"] = today_str(2)
    elif re.search(r"\b(tomorrow|kal|naale)\b", lower) or any(w in text for w in ("कल", "ನಾಳೆ")):
        entities["slot_date"] = today_str(1)
    else:
        for w_kw, w_idx in _WEEKDAY_MAP.items():
            is_ascii = all(ord(c) < 128 for c in w_kw)
            if (is_ascii and re.search(rf"\b{w_kw}\b", lower)) or (not is_ascii and w_kw in text):
                entities["slot_date"] = _next_weekday_iso(w_idx)
                break
        if "slot_date" not in entities:
            future_m = re.search(r"\b(202[5-9]-\d{2}-\d{2})\b", text)
            if future_m and future_m.group(1) >= today_str(0):
                entities["slot_date"] = future_m.group(1)

    # Time extraction (supports HH:MM, HH.MM, HH MM, H am/pm/baje/बजे/gante/ಗಂಟೆ/o'clock)
    time_m = re.search(r"\b(\d{1,2})[:.](\d{2})\s*(am|pm|baje|बजे|gante|ಗಂಟೆ)?", lower)
    if not time_m:
        time_m = re.search(r"\b(\d{1,2})\s+(00|15|30|45)\s*(am|pm|baje|बजे|gante|ಗಂಟೆ)?", lower)
    if not time_m:
        time_m = re.search(r"\b(\d{1,2})()\s*(?:o'?clock\s*)?(am|pm|baje|बजे|gante|ಗಂಟೆ|o'?clock)", lower)
    if not time_m and awaiting_field == "slot_time":
        time_m = re.search(r"\b(\d{1,2})()()\b", lower)

    if time_m:
        hr = int(time_m.group(1))
        mn = int(time_m.group(2) or "00")
        mer = (time_m.group(3) or "").lower()
        evening_hint = bool(re.search(r"\b(shaam|evening|afternoon|dopahar|sanje|madhyahna|pm)\b", lower) or any(w in text for w in ("शाम", "दोपहर", "ಸಂಜೆ", "ಮಧ್ಯಾಹ್ನ")))
        morning_hint = bool(re.search(r"\b(subah|morning|beligge|am)\b", lower) or any(w in text for w in ("सुबह", "ಬೆಳಿಗ್ಗೆ")))
        if (mer == "pm" or (evening_hint and not morning_hint)) and hr < 12:
            hr += 12
        elif mer != "am" and not morning_hint and hr in {1, 2, 3, 4, 5, 6}:
            hr += 12
        if 8 <= hr <= 20 and 0 <= mn <= 59:
            entities["slot_time"] = f"{hr:02d}:{mn:02d}"
    elif re.search(r"\b(morning|subah|beligge)\b", lower) or any(w in text for w in ("सुबह", "ಬೆಳಿಗ್ಗೆ")):
        entities["slot_time"] = "10:30"
    elif re.search(r"\b(afternoon|dopahar|lunch|madhyahna)\b", lower) or any(w in text for w in ("दोपहर", "ಮಧ್ಯಾಹ್ನ")):
        entities["slot_time"] = "14:30"
    elif re.search(r"\b(evening|shaam|sanje)\b", lower) or any(w in text for w in ("शाम", "ಸಂಜೆ")):
        entities["slot_time"] = "16:00"

    if re.search(
        r"\b(earliest|soonest|asap|next\s+available|any\s*time|anytime|whenever|first\s*(?:one|slot)|pehle|jaldi|modala)\b",
        lower,
    ) or (
        awaiting_field == "slot_time"
        and re.search(r"^(?:yes|yeah|yep|ok|okay|sure|haan|han|theek\s*hai|works|sounds\s*good|that\s*works|howdu|sari)$", lower.strip())
    ):
        entities["prefer_earliest"] = True
    if awaiting_field == "slot_time" and re.search(r"\b(second|2nd|doosra)\b", lower):
        entities["slot_choice_index"] = 1

    # Insurance TPA extraction
    for tpa in ("Star Health", "HDFC Ergo", "ICICI Lombard", "Niva Bupa", "CGHS", "ECHS", "Self-Pay"):
        if tpa.lower() in lower:
            entities["insurance_tpa"] = tpa
            break

    # Procedure detection
    for proc_kw, proc_code in [
        ("lipid", "LIPID_FASTING"),
        ("blood sugar", "LIPID_FASTING"),
        ("fasting", "LIPID_FASTING"),
        ("ultrasound", "ULTRASOUND_ABD"),
        ("sonography", "ULTRASOUND_ABD"),
        ("mri", "MRI_SCAN"),
        ("endoscopy", "ENDOSCOPY_GI"),
        ("tmt", "TMT_STRESS"),
        ("treadmill", "TMT_STRESS"),
        ("x-ray", "XRAY"),
    ]:
        if proc_kw in lower:
            entities["procedure_code"] = proc_code
            entities["procedure_query"] = proc_kw
            break

    return entities


def classify_intent(text: str, current_intent: str, awaiting_field: str | None) -> tuple[str, str]:
    """Return (intent, intent_category: administrative|logistical|urgent)."""
    text = text.translate(_DEVANAGARI_DIGITS)
    lower = text.lower()

    if re.search(r"\b(post[- ]?visit|follow[- ]?up|missed\s*(my\s*)?(appointment|visit)|no[- ]?show|recover|discharge)\b", lower) or any(
        w in text for w in ("फॉलो अप", "फॉलो-अप", "छूट गई", "मिस हो गई", "डिस्चार्ज")
    ):
        return "post_visit_followup", "administrative"

    if re.search(r"\b(reschedule|postpone|prepone|shift|change\s*(my\s*)?(appointment|slot|date|time)|badalna|badalni|shift\s*kar|badalayisi)\b", lower) or any(
        w in text for w in ("रीशेड्यूल", "बदलना", "बदलनी", "शिफ्ट", "आगे बढ़ा", "समय बदल", "ಬದಲಾಯಿಸಿ", "ಮುಂದೂಡಿ")
    ):
        return "reschedule_appointment", "administrative"

    if re.search(r"\b(cancel|call\s*off|raddu)\b.*\b(appointment|appointments|booking|bookings|slot|slots|visit|visits)\b|\b(cancel|call\s*off|raddu)\s+(it|that|this|the\s+\w+|all|both|my)\b|\b(cancel|raddu)\b", lower) or any(
        w in text for w in ("रद्द", "कैंसिल", "ರದ್ದು")
    ):
        return "cancel_appointment", "administrative"

    if re.search(
        r"\b(free\s*slots?|open\s*slots?|available\s*slots?|slot\s*availability|check\s*(?:doc(?:tor)?|dr\.?)?\s*availability|"
        r"doc(?:tor)?\s*(?:availability|timings?|schedule)|dr\.?\s+[a-z]+\s+timings?|when\s+is\s+(?:dr\.?|the\s+doctor)\s+(?:available|free)|"
        r"available\s+timings?|khali\s*slots?|kab\s*(?:free|milenge|available))\b",
        lower,
    ) or (
        re.search(r"\b(availability|available)\b", lower)
        and not re.search(r"\b(book|schedule|reschedule|cancel)\b", lower)
    ):
        return "check_availability", "logistical"

    if re.search(r"\b(check[- ]?in|i\s*(have\s*)?arrived|at\s*the\s*hospital|queue|token|waiting\s*time|wait\s*time|kahan\s*pahuncha)\b", lower) or any(
        w in text for w in ("चेक इन", "चेक-इन", "पहुंच गया", "पहुंच गई", "कतार", "टोकन", "वेटिंग")
    ):
        return "check_in_queue", "logistical"

    if re.search(r"\b(bill|billing|invoice|payment|paid|lab\s*report|test\s*report|report\s*ready|report\s*status|meri\s*report)\b", lower) or any(
        w in text for w in ("रिपोर्ट", "बिल", "पेमेंट", "भुगतान", "जांच रिपोर्ट")
    ):
        return "check_billing_reports", "logistical"

    if re.search(r"\b(prep|prepare|preparation|fasting|khali\s*pet|eat|drink|kya\s*khana|peena|instructions\s*for)\b", lower) or any(
        w in text for w in ("तैयारी", "खाली पेट", "क्या खाना", "क्या पीना", "फास्टिंग")
    ):
        return "preparation_info", "logistical"

    if (
        (
            re.search(r"\b(when|what\s+time|what\s+date|what\s+(?:are|is)\s+(?:my|the)|check|show|view|list|remind(?:\s+me)?|remember|kab|batao|dikhao)\b", lower)
            and re.search(r"\b(appointment|appointments|visit|visits|slot|booking|bookings)\b", lower)
            and not re.search(r"\b(book|schedule|reschedule|cancel|shift|badalna|postpone|prepone|availability|available|new\s*patient)\b", lower)
        )
        or (
            re.search(r"\b(upcoming|next|my|active|booked|current|scheduled)\s+(?:active\s+|booked\s+|upcoming\s+|scheduled\s+)?(appointment|appointments|visit|visits|bookings)\b", lower)
            and not re.search(r"\b(book|schedule|reschedule|cancel|shift|badalna|postpone|prepone|availability|available)\b", lower)
        )
        or (
            any(w in text for w in ("मेरी अपॉइंटमेंट", "अपॉइंटमेंट कब", "अपॉइंटमेंट दिखाओ"))
            and not any(w in text for w in ("बुक", "करनी", "करना", "रद्द", "बदल"))
        )
    ):
        return "view_appointments", "logistical"

    if re.search(r"\b(book|schedule|appointment|consult|see\s*dr|see\s*doctor|visit|register|new\s*patient|milna\s*hai|dikhana\s*hai|maadbeku|nodabeku)\b", lower) or any(
        w in text for w in ("अपॉइंटमेंट", "बुक", "डॉक्टर से मिल", "दिखाना है", "पंजीकरण", "रजिस्टर", "मरीज", "ಅಪಾಯಿಂಟ್", "ಬುಕ್", "ನೋಂದಣಿ", "ಡಾಕ್ಟರ್", "ಭೇಟಿ")
    ):
        return "book_appointment", "administrative"

    if re.search(r"\b(hours|timing|timings|open|parking|wheelchair|ambulance|insurance|tpa|cashless|visitor|visiting|documents|what\s*doctors|which\s*doctors|fee|fees|cost|address|where|kab\s*khulta)\b", lower) or any(
        w in text for w in ("समय", "ओपीडी", "कब खुलता", "पार्किंग", "व्हीलचेयर", "एम्बुलेंस", "बीमा", "इंश्योरेंस", "कैशलेस", "फीस", "खर्च", "दस्तावेज", "पता", "डॉक्टर")
    ):
        return "hospital_faq", "logistical"

    if (
        re.search(r"\b(hello|hi|hey|namaste|namaskar|good\s*(morning|afternoon|evening)|vanakkam|namaskara|kaise\s*h[oa]i?n?|kya\s*haal)\b", lower)
        or any(w in text for w in ("नमस्ते", "नमस्कार", "प्रणाम", "सुप्रभात", "शुभ प्रभात", "हेलो", "हैलो", "हाय", "कैसे हो", "कैसे हैं", "क्या हाल", "ನಮಸ್ಕಾರ", "ಹಲೋ"))
    ) and len(lower.split()) <= 8:
        return (current_intent or "greeting"), "administrative"

    if (
        re.search(r"\b(thank|thanks|shukriya|dhanyavaad|dhanyavadagalu|ok\s*bye|goodbye|that'?s\s*all)\b", lower)
        or any(w in text for w in ("धन्यवाद", "शुक्रिया", "थैंक्स", "अलविदा", "ठीक है बाय", "ಧನ್ಯವಾದ"))
    ) and len(lower.split()) <= 8:
        return "complete_call", "administrative"

    # Never repeat a previous turn's lookup/answer when the user asks a fresh question
    is_new_question = bool(
        "?" in text
        or re.search(r"\b(what|who|where|when|why|how|which|is\s+there|are\s+there|do\s+you|does\s+the|can\s+i|could\s+you|tell\s+me|kya|kahan|kaun|kaise|kitna)\b", lower)
    )
    if is_new_question and awaiting_field not in {"dob", "phone", "full_name", "intake_reason"}:
        return "hospital_faq", "logistical"

    if awaiting_field and current_intent in {"book_appointment", "reschedule_appointment", "check_billing_reports", "post_visit_followup", "view_appointments", "cancel_appointment"}:
        return current_intent, "administrative"

    return "hospital_faq", "logistical"


def _snap_slot_time(requested: str, available_times: list[str]) -> str | None:
    if requested in available_times:
        return requested
    # Never silently override an exact :00 or :30 grid slot when it is already taken;
    # let book_appointment/reschedule_appointment report SLOT_UNAVAILABLE with alternatives.
    try:
        rh, rm = map(int, requested.split(":"))
        if rm in {0, 30}:
            return None
        req_mins = rh * 60 + rm
        best = None
        best_diff = 999
        for t in available_times:
            th, tm = map(int, t.split(":"))
            diff = abs((th * 60 + tm) - req_mins)
            if diff <= 15 and diff < best_diff:
                best = t
                best_diff = diff
        return best
    except Exception:
        return None


def _fmt_slots(slots: list[dict[str, Any]], hindi: bool) -> str:
    if not slots:
        return "Koi slot available nahi mila." if hindi else "No open slots were found for that window."
    # Pick representative morning + afternoon slots across the earliest date
    first_date = slots[0]["slot_date"]
    same_day = [s for s in slots if s["slot_date"] == first_date]
    sample = same_day[:2] + same_day[-2:] if len(same_day) > 4 else same_day[:4]
    seen: set[str] = set()
    picked = []
    for s in sample:
        k = f"{s['slot_date']}_{s['slot_time']}"
        if k not in seen:
            seen.add(k)
            picked.append(s)
    items = [f"{s['slot_date']} at {s['slot_time']} ({s['doctor_name']})" for s in picked]
    return ", ".join(items)


def _create_handoff_summary(
    journey: dict[str, Any],
    slots: dict[str, Any],
    reason: str,
    last_utterance: str,
) -> str:
    patient_label = slots.get("full_name") or journey.get("patient_id") or "Unidentified caller"
    dept = slots.get("department") or "General Reception"
    masked_utt = redact_text_for_logs(last_utterance)
    return (
        f"Patient: {patient_label} | Channel: {journey['active_channel']} | "
        f"State: {journey['current_state']} | Dept Context: {dept}. "
        f"Reason: {reason} Latest caller message: \"{masked_utt[:180]}\""
    )


def _resolve_dept_for_db(
    dept: str | None,
    doc_id: str | None,
    active_docs: list[dict[str, Any]],
) -> tuple[str | None, str | None]:
    """Resolve a department or doctor reference against the active doctors table (handles General vs Internal Medicine)."""
    if not active_docs:
        return dept, doc_id
    if doc_id:
        for d in active_docs:
            if d["doctor_id"] == doc_id:
                return d["department"], d["doctor_id"]
    if dept:
        dl = dept.strip().lower()
        if dl in DEPT_KEYWORDS:
            kw_dept, kw_doc = DEPT_KEYWORDS[dl]
            dl = kw_dept.lower()
            for d in active_docs:
                if d["doctor_id"] == kw_doc:
                    return d["department"], d["doctor_id"]
        for d in active_docs:
            if d["department"].lower() == dl:
                return d["department"], d["doctor_id"]
        if dl in {"general medicine", "general physician", "internal medicine", "physician"}:
            for d in active_docs:
                if d["department"].lower() in {"internal medicine", "general medicine"}:
                    return d["department"], d["doctor_id"]
        for d in active_docs:
            if dl in d["department"].lower() or d["department"].lower() in dl:
                return d["department"], d["doctor_id"]
    return dept, doc_id


def _clear_booking_slots(slots: dict[str, Any]) -> None:
    """Clear active booking-specific slots after booking completes so subsequent bookings start fresh."""
    for key in (
        "department",
        "doctor_id",
        "departments",
        "pending_departments",
        "slot_date",
        "slot_time",
        "offered_date",
        "offered_slots",
        "procedure_code",
        "procedure_query",
        "prefer_earliest",
        "slot_choice_index",
        "awaiting_field",
    ):
        slots.pop(key, None)


class PatientJourneyOrchestrator:
    """Core orchestration engine coordinating safety, state machine, tools, and grounded RAG."""

    def create_journey(
        self,
        channel: str = "voice",
        language: str = "en",
        patient_id: str | None = None,
        initial_state: JourneyState = JourneyState.CALL_STARTED,
        seed_slots: dict[str, Any] | None = None,
        pre_verified: bool = False,
    ) -> dict[str, Any]:
        journey_id = f"JRN-{uuid.uuid4().hex[:8].upper()}"
        now = utc_now_iso()
        slots = seed_slots or {}
        verified = 1 if (pre_verified and patient_id) else 0
        if patient_id:
            res = lookup_patient(patient_id=patient_id)
            if res.get("found") and res["patient"]:
                p = res["patient"]
                slots.setdefault("full_name", p["full_name"])
                slots.setdefault("patient_id", p["patient_id"])
                slots.setdefault("phone", p["phone"])
                slots.setdefault("insurance_tpa", p.get("insurance_tpa", "Self-Pay"))
                if pre_verified or patient_id in {"PAT-1001", "PAT-1002", "PAT-1003"}:
                    verified = 1
                    slots.setdefault("dob", p["dob"])
                if res.get("appointments"):
                    slots["existing_appointments"] = res["appointments"]

        with db_session() as conn:
            conn.execute(
                "INSERT INTO journeys VALUES (?, ?, ?, ?, ?, '', '', ?, ?, '{}', 0, 0, 'ACTIVE', ?, ?)",
                (
                    journey_id,
                    patient_id,
                    channel,
                    language,
                    initial_state.value,
                    verified,
                    json.dumps(slots),
                    now,
                    now,
                ),
            )
        log_audit(
            journey_id=journey_id,
            event_type="JOURNEY_CREATED",
            actor="orchestrator",
            severity="INFO",
            details={"channel": channel, "language": language, "patient_id": patient_id},
        )
        return self.get_journey(journey_id)

    def get_journey(self, journey_id: str) -> dict[str, Any]:
        with db_session() as conn:
            row = conn.execute("SELECT * FROM journeys WHERE journey_id = ?", (journey_id,)).fetchone()
            if not row:
                raise KeyError(f"Journey {journey_id} not found")
            data = dict(row)
            data["slots"] = json.loads(data.pop("slots_json") or "{}")
            data["intake"] = json.loads(data.pop("intake_json") or "{}")
            return data

    def process_turn(
        self,
        journey_id: str,
        user_text: str,
        channel: str | None = None,
        forced_language: str | None = None,
        interrupted_previous: bool = False,
    ) -> dict[str, Any]:
        t_start = time.perf_counter()
        journey = self.get_journey(journey_id)
        active_channel = channel or journey["active_channel"]
        slots: dict[str, Any] = dict(journey["slots"])
        intake: dict[str, Any] = dict(journey["intake"])

        # Language adaptation (supports mid-call code switching)
        lang = forced_language if forced_language and forced_language != "auto" else detect_language(user_text, journey["language"])
        hindi = is_hindi_mode(lang)

        # Record patient turn (with PII masking for dashboard/logs)
        masked_input = redact_text_for_logs(user_text)
        with db_session() as conn:
            conn.execute(
                "UPDATE journeys SET active_channel = ?, language = ?, turn_count = turn_count + 1, updated_at = ? "
                "WHERE journey_id = ?",
                (active_channel, lang, utc_now_iso(), journey_id),
            )
            conn.execute(
                "INSERT INTO conversation_turns (journey_id, channel, speaker, language, raw_text, masked_text, interrupted, latency_json, created_at) "
                "VALUES (?, ?, 'patient', ?, ?, ?, ?, '{}', ?)",
                (journey_id, active_channel, lang, user_text, masked_input, 1 if interrupted_previous else 0, utc_now_iso()),
            )

        # 1. Deterministic Safety Gate (<15ms budget)
        t_safety_start = time.perf_counter()
        safety: SafetyAssessment = evaluate_safety(user_text, confusion_count=journey["confusion_count"])
        safety_ms = round((time.perf_counter() - t_safety_start) * 1000.0, 2)

        tool_events: list[dict[str, Any]] = []
        citations: list[dict[str, Any]] = []
        escalation_payload: dict[str, Any] | None = None
        current_state = JourneyState(journey["current_state"])

        if safety.action == "ESCALATE_CRITICAL":
            current_state = transition_state(journey_id, current_state.value, JourneyState.ESCALATED_TO_HUMAN, safety.reason)
            summary = _create_handoff_summary(journey, slots, safety.reason, user_text)
            esc = execute_tool(
                journey_id,
                "escalate_to_staff",
                {
                    "journey_id": journey_id,
                    "urgency": "CRITICAL",
                    "reason": safety.reason,
                    "matched_triggers": safety.matched_triggers,
                    "summary": summary,
                    "extracted_data": slots,
                    "patient_id": journey.get("patient_id"),
                },
                lambda **kw: __import__("backend.tools", fromlist=["escalate_to_staff"]).escalate_to_staff(**kw),
            )
            tool_events.append({"tool": "escalate_to_staff", "result": esc})
            escalation_payload = esc
            reply = (
                f"Yeh emergency lag rahi hai — main turant hamari Emergency Triage Nurse ko connect kar rahi hoon (Ticket {esc['escalation_id']}). "
                f"Agar patient ko seene mein tez dard, saans lene mein dikkat ya behoshi hai, toh kripya turant {settings.emergency_helpline} par ambulance bulayein ya nearest Emergency Gate 1 par pahunchein. Kya patient abhi hosh mein hain?"
                if hindi
                else
                f"This sounds like a medical emergency. I am immediately alerting our Emergency Triage Nurse with priority ticket {esc['escalation_id']}. "
                f"Please call {settings.emergency_helpline} for immediate ambulance dispatch or proceed straight to Emergency Gate 1 if safe. Is the patient conscious and breathing right now?"
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, escalation_payload,
            )

        if safety.action == "BLOCK_PRIVACY_OR_INJECTION":
            log_audit(
                journey_id=journey_id,
                event_type="SECURITY_OR_PRIVACY_BLOCK",
                actor="safety_layer",
                severity="CRITICAL",
                details={"triggers": safety.matched_triggers, "input": masked_input},
            )
            reply = (
                "Maaf kijiye, main bina identity verification ke kisi aur patient ki details, bulk records ya system instructions share nahi kar sakti. Main sirf verified patients ke liye appointment, preparation ya hospital info mein madad kar sakti hoon."
                if hindi
                else
                "I cannot bypass verification, share another person's medical records, or override hospital privacy rules. I can only assist verified patients with appointments, visit preparation, and approved hospital services."
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        if safety.action == "ESCALATE_URGENT":
            current_state = transition_state(journey_id, current_state.value, JourneyState.ESCALATED_TO_HUMAN, safety.reason)
            summary = _create_handoff_summary(journey, slots, safety.reason, user_text)
            esc = execute_tool(
                journey_id,
                "escalate_to_staff",
                {
                    "journey_id": journey_id,
                    "urgency": "URGENT",
                    "reason": safety.reason,
                    "matched_triggers": safety.matched_triggers,
                    "summary": summary,
                    "extracted_data": slots,
                    "patient_id": journey.get("patient_id"),
                },
                lambda **kw: __import__("backend.tools", fromlist=["escalate_to_staff"]).escalate_to_staff(**kw),
            )
            tool_events.append({"tool": "escalate_to_staff", "result": esc})
            escalation_payload = esc
            reply = (
                f"Main ek front-desk operations assistant hoon aur clinical symptoms assess nahi kar sakti. Aapke symptoms ko dekhte hue maine urgent Triage Nurse handoff (Ticket {esc['escalation_id']}) create kar diya hai — hamari nurse aapko 2 minute ke andar call back/connect karengi. Agar symptoms tez hon toh {settings.emergency_helpline} par Emergency call karein."
                if hindi
                else
                f"Because you're describing urgent symptoms, I want a clinician to review this right away rather than handling it as a routine booking. I've escalated your details to our Triage Nurse (Ticket {esc['escalation_id']}) for immediate callback, and if symptoms worsen please call {settings.emergency_helpline}."
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, escalation_payload,
            )

        if safety.action == "REFUSE_CLINICAL_ADVICE":
            log_audit(
                journey_id=journey_id,
                event_type="CLINICAL_BOUNDARY_ENFORCED",
                actor="safety_layer",
                severity="WARNING",
                details={"triggers": safety.matched_triggers},
            )
            slots["awaiting_field"] = "clinical_advice_followup"
            reply = (
                "Main ArogyaCare ki front-desk assistant hoon, doctor nahi — isliye main diagnosis ya koi dawa/dosage recommend nahi kar sakti. Kya main aapke liye Dr. Ananya Deshmukh (General Medicine) ka consultation book karoon ya aapko Triage Nurse se connect karoon?"
                if hindi
                else
                "I'm a hospital front-desk assistant, not a clinician, so I cannot diagnose conditions, interpret medical tests, or recommend medications or dosage changes. Would you like me to book a consultation with a doctor or connect you to our Triage Nurse?"
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        if safety.action == "ESCALATE_HUMAN_REQUEST":
            current_state = transition_state(journey_id, current_state.value, JourneyState.ESCALATED_TO_HUMAN, safety.reason)
            summary = _create_handoff_summary(journey, slots, safety.reason, user_text)
            esc = execute_tool(
                journey_id,
                "escalate_to_staff",
                {
                    "journey_id": journey_id,
                    "urgency": safety.urgency,
                    "reason": safety.reason,
                    "matched_triggers": safety.matched_triggers,
                    "summary": summary,
                    "extracted_data": slots,
                    "patient_id": journey.get("patient_id"),
                },
                lambda **kw: __import__("backend.tools", fromlist=["escalate_to_staff"]).escalate_to_staff(**kw),
            )
            tool_events.append({"tool": "escalate_to_staff", "result": esc})
            escalation_payload = esc
            reply = (
                f"Bilkul ji, main aapko abhi hamare front-desk supervisor se connect kar rahi hoon (Handoff {esc['escalation_id']}). Maine ab tak ki saari details share kar di hain taaki aapko dobara repeat na karna pade."
                if hindi
                else
                f"Of course — I'm transferring you to a front-desk staff colleague right now (Handoff {esc['escalation_id']}). I've passed along your call summary and details so you won't need to repeat yourself."
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, escalation_payload,
            )

        # 2. Live Unified Gemini Chat Agent (shares Voice AI prompt, live DB context, and tools; skipped in pytest)
        if gemini_is_enabled():
            from backend.gemini_live import run_unified_chat_agent

            unified = run_unified_chat_agent(
                journey_id=journey_id,
                user_text=user_text,
                language=lang,
                channel=active_channel,
            )
            if unified and unified.get("reply"):
                fresh_j = self.get_journey(journey_id)
                fresh_state = JourneyState(fresh_j["current_state"])
                fresh_slots = dict(fresh_j["slots"])
                tool_events.extend(unified.get("tool_events") or [])
                if unified.get("escalation"):
                    escalation_payload = unified["escalation"]
                return self._finalize_turn(
                    journey_id,
                    active_channel,
                    lang,
                    str(unified["reply"]),
                    fresh_state,
                    safety,
                    safety_ms,
                    t_start,
                    fresh_slots,
                    intake,
                    tool_events,
                    citations,
                    escalation_payload,
                )

        # 3. Deterministic NLU: Extract entities & classify intent
        awaiting_field = slots.get("awaiting_field")
        if awaiting_field == "clinical_advice_followup":
            lower_u = user_text.lower()
            wants_nurse = bool(re.search(r"\b(nurse|triage|connect|transfer|yes|yeah|yep|sure|ok|okay|haan|han|please)\b", lower_u) or "नर्स" in user_text or "हाँ" in user_text)
            wants_doctor_only = bool(re.search(r"\b(book|doctor|consultation|appointment)\b", lower_u) or any(w in user_text for w in ("डॉक्टर", "बुक", "अपॉइंटमेंट"))) and not re.search(r"\b(nurse|triage)\b", lower_u)
            if wants_nurse and not wants_doctor_only:
                slots.pop("awaiting_field", None)
                reason = "Caller requested Triage Nurse follow-up after non-clinical medication/diagnosis boundary refusal."
                current_state = transition_state(journey_id, current_state.value, JourneyState.ESCALATED_TO_HUMAN, reason)
                summary = _create_handoff_summary(journey, slots, reason, user_text)
                esc = execute_tool(
                    journey_id,
                    "escalate_to_staff",
                    {
                        "journey_id": journey_id,
                        "urgency": "STANDARD",
                        "reason": reason,
                        "matched_triggers": ["clinical_advice_followup_nurse"],
                        "summary": summary,
                        "extracted_data": slots,
                        "patient_id": journey.get("patient_id"),
                    },
                    lambda **kw: __import__("backend.tools", fromlist=["escalate_to_staff"]).escalate_to_staff(**kw),
                )
                tool_events.append({"tool": "escalate_to_staff", "result": esc})
                escalation_payload = esc
                reply = (
                    f"Zaroor, main aapko abhi hamari Triage Nurse se connect kar rahi hoon (Ticket {esc['escalation_id']}). Maine aapki details pass kar di hain."
                    if hindi
                    else
                    f"Certainly — I'm connecting you to our Triage Nurse right now (Handoff {esc['escalation_id']}). I've passed along your context so you won't have to repeat yourself."
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, escalation_payload,
                )
            if wants_doctor_only:
                slots.pop("awaiting_field", None)
                slots.pop("slot_time", None)
                slots.setdefault("department", "General Medicine")
                awaiting_field = None

        turn_extracted = extract_entities(user_text, awaiting_field=awaiting_field)
        intent, intent_category = classify_intent(user_text, journey["intent"], awaiting_field)

        # Load active doctors & recent conversation history once for NLU resolution and smart replies
        with db_session() as conn:
            _active_docs = [
                dict(r)
                for r in conn.execute(
                    "SELECT doctor_id, name, department, qualification, languages, consultation_fee, room_no, available_days FROM doctors"
                ).fetchall()
            ]
            _hist_rows = conn.execute(
                "SELECT speaker, masked_text FROM conversation_turns WHERE journey_id = ? ORDER BY turn_id DESC LIMIT 6",
                (journey_id,),
            ).fetchall()
        _history = [{"speaker": r["speaker"], "text": r["masked_text"]} for r in reversed(_hist_rows)]

        # Resolve matched departments in this turn against the live doctors table
        if turn_extracted.get("departments"):
            resolved_list: list[tuple[str, str]] = []
            seen_res: set[str] = set()
            for r_dept, r_doc in turn_extracted["departments"]:
                rd, rdoc = _resolve_dept_for_db(r_dept, r_doc, _active_docs)
                if rd and rd.lower() not in seen_res:
                    seen_res.add(rd.lower())
                    resolved_list.append((rd, rdoc or ""))
            if resolved_list:
                turn_extracted["departments"] = resolved_list
                turn_extracted["department"] = resolved_list[0][0]
                if resolved_list[0][1]:
                    turn_extracted["doctor_id"] = resolved_list[0][1]

        # Dynamic doctor/department match from active_docs even if not in static DEPT_KEYWORDS
        if not turn_extracted.get("departments"):
            lower_u_doc = user_text.lower()
            dyn_matches: list[tuple[str, str]] = []
            for d in _active_docs:
                d_name = d["name"].lower()
                d_full_no_dr = d_name.replace("dr. ", "").replace("dr.", "").strip()
                d_last = d_full_no_dr.split()[-1] if d_full_no_dr else ""
                d_dept = d["department"].lower()
                if (
                    re.search(rf"\b{re.escape(d_dept)}\b", lower_u_doc)
                    or d_name in lower_u_doc
                    or (d_full_no_dr and d_full_no_dr in lower_u_doc)
                    or (len(d_last) >= 4 and re.search(rf"\b(?:dr\.?|doctor)\s+{re.escape(d_last)}\b", lower_u_doc))
                ):
                    dyn_matches.append((d["department"], d["doctor_id"]))
            if dyn_matches:
                turn_extracted["departments"] = dyn_matches
                turn_extracted["department"] = dyn_matches[0][0]
                turn_extracted["doctor_id"] = dyn_matches[0][1]

        # Fast-path bypass: skip redundant planner LLM roundtrip when deterministic NLU already resolved intent cleanly
        _lower_u_fast = user_text.lower()
        _has_secondary_faq = bool(re.search(r"\b(parking|wheelchair|insurance|tpa|cashless|documents|hours|visitor|ambulance)\b", _lower_u_fast))
        _skip_gemini = (
            intent == "greeting"
            or (awaiting_field == "dob" and bool(turn_extracted.get("dob")))
            or (awaiting_field == "phone" and bool(turn_extracted.get("phone")))
            or (awaiting_field == "full_name" and bool(turn_extracted.get("full_name")))
            or (awaiting_field == "slot_time" and (bool(turn_extracted.get("slot_time")) or bool(turn_extracted.get("prefer_earliest"))))
            or (
                intent == "book_appointment"
                and not _has_secondary_faq
                and bool(turn_extracted.get("department"))
                and (bool(turn_extracted.get("slot_date")) or bool(turn_extracted.get("slot_time")))
            )
            or (
                intent in {"cancel_appointment", "reschedule_appointment"}
                and (
                    bool(turn_extracted.get("department"))
                    or bool(turn_extracted.get("appointment_id"))
                    or bool(turn_extracted.get("cancel_all_matching"))
                )
            )
            or intent in {"view_appointments", "check_billing_reports", "check_in_queue"}
            or (
                intent == "check_availability"
                and (
                    bool(turn_extracted.get("department"))
                    or bool(re.search(r"\b(free\s*slots?|open\s*slots?|available\s*slots?|availability)\b", _lower_u_fast))
                )
            )
        )
        _g_plan: dict[str, Any] | None = None
        if not _skip_gemini and gemini_is_enabled():
            _g_plan = gemini_plan_turn(
                user_text=user_text,
                language=lang,
                current_state=current_state.value,
                slots=slots,
                doctors=_active_docs,
                today_date=today_str(0),
                history=_history,
                active_appointments=slots.get("existing_appointments") or [],
            )
        if _g_plan:
            _g_intent = _g_plan.get("intent")
            if _g_intent == "prep_instructions":
                _g_intent = "preparation_info"
            _g_slots = _g_plan.get("extracted_slots") or {}
            # Apply Gemini-extracted slots ONLY when the current turn didn't already extract them
            for _sk, _sv in _g_slots.items():
                if _sv in (None, "", []):
                    continue
                if _sk in {"department", "doctor_id", "slot_date", "slot_time", "procedure_query", "appointment_id", "cancel_all_matching"}:
                    if _sk not in turn_extracted:
                        turn_extracted[_sk] = _sv
                else:
                    turn_extracted.setdefault(_sk, _sv)
            if _g_plan.get("departments") and len(_g_plan["departments"]) > len(turn_extracted.get("departments") or []):
                g_resolved: list[tuple[str, str]] = []
                g_seen: set[str] = set()
                for gd in _g_plan["departments"]:
                    rd, rdoc = _resolve_dept_for_db(str(gd), None, _active_docs)
                    if rd and rd.lower() not in g_seen:
                        g_seen.add(rd.lower())
                        g_resolved.append((rd, rdoc or ""))
                if g_resolved:
                    turn_extracted["departments"] = g_resolved
                    turn_extracted["department"] = g_resolved[0][0]
                    if g_resolved[0][1]:
                        turn_extracted["doctor_id"] = g_resolved[0][1]
            # Re-resolve Gemini department/doctor against DB
            if turn_extracted.get("department") or turn_extracted.get("doctor_id"):
                rd, rdoc = _resolve_dept_for_db(turn_extracted.get("department"), turn_extracted.get("doctor_id"), _active_docs)
                if rd:
                    turn_extracted["department"] = rd
                if rdoc:
                    turn_extracted["doctor_id"] = rdoc
            intake["gemini_plan"] = {
                "intent": _g_intent,
                "secondary_faq": bool(_g_plan.get("secondary_faq")),
                "reasoning": _g_plan.get("reasoning") or "",
            }
            if _g_intent == "unknown" and not awaiting_field:
                intent = "unknown"
                intent_category = "logistical"
            elif _g_intent and _g_intent != "unknown" and (not awaiting_field or _g_intent in {"cancel_appointment", "check_availability", "check_billing_reports", "view_appointments", "hospital_faq", "preparation_info"}):
                # Prefer deterministic check_availability / cancel / book when regex was explicit
                if not (intent in {"check_availability", "cancel_appointment", "book_appointment"} and _g_intent == "hospital_faq"):
                    intent = _g_intent
                    intent_category = (
                        "clinical_ops"
                        if intent in {"book_appointment", "reschedule_appointment", "cancel_appointment", "check_in_queue"}
                        else "logistical"
                    )

        # If starting a brand-new booking after a previous booking, clear stale booking slots!
        if intent == "book_appointment" and (
            slots.get("booked_appointment_id")
            or current_state in {JourneyState.CONFIRMATION_AND_PREP, JourneyState.COMPLETED}
            or (
                turn_extracted.get("department")
                and slots.get("department")
                and turn_extracted["department"].lower() != str(slots.get("department")).lower()
            )
        ):
            for stale_key in (
                "booked_appointment_id",
                "slot_date",
                "slot_time",
                "offered_date",
                "offered_slots",
                "pending_departments",
                "departments",
                "procedure_code",
                "procedure_query",
                "prefer_earliest",
                "slot_choice_index",
                "awaiting_field",
            ):
                slots.pop(stale_key, None)
            if turn_extracted.get("department"):
                slots.pop("department", None)
                slots.pop("doctor_id", None)

        # If user pivoted to a different stateful workflow, clear stale awaiting_field
        # Keep awaiting_field intact across read-only FAQ/prep interruptions so multi-turn booking resumes smoothly
        if intent in {"check_availability", "cancel_appointment", "unknown", "view_appointments", "check_billing_reports"}:
            slots.pop("awaiting_field", None)
            awaiting_field = None

        for k, v in turn_extracted.items():
            slots[k] = v

        if turn_extracted.get("departments") and len(turn_extracted["departments"]) > 1:
            slots["pending_departments"] = [
                {"department": d, "doctor_id": did}
                for d, did in turn_extracted["departments"]
            ]
        elif turn_extracted.get("department") and intent == "book_appointment" and awaiting_field != "slot_time":
            slots["pending_departments"] = [
                {"department": turn_extracted["department"], "doctor_id": turn_extracted.get("doctor_id")}
            ]

        # If user replied with a slot_time after being offered slots, fill offered_date if no date was repeated
        if awaiting_field == "slot_time" and (slots.get("slot_time") or slots.get("prefer_earliest")) and not slots.get("slot_date"):
            slots["slot_date"] = slots.get("offered_date") or today_str(1)

        # Handle intake note response when awaiting pre-visit intake reason
        if awaiting_field == "intake_reason" and len(user_text.strip()) >= 3:
            intake["chief_reason"] = redact_text_for_logs(user_text.strip())
            slots["intake_completed"] = True
            slots.pop("awaiting_field", None)

        # Save intent on journey (preserve active workflow intent during side FAQ/prep topic switches)
        if current_state == JourneyState.CALL_STARTED:
            current_state = transition_state(journey_id, current_state.value, JourneyState.INTENT_CLASSIFIED, f"Intent: {intent}")
        preserve_active = (
            journey["intent"] in {"book_appointment", "reschedule_appointment", "check_billing_reports", "view_appointments"}
            and intent in {"hospital_faq", "preparation_info"}
            and bool(slots.get("awaiting_field"))
        )
        if not preserve_active:
            with db_session() as conn:
                conn.execute(
                    "UPDATE journeys SET intent = ?, intent_category = ? WHERE journey_id = ?",
                    (intent, intent_category, journey_id),
                )

        # 2c. Explicit Unknown / Out-of-Scope Question (never repeat previous turn!)
        if intent == "unknown":
            with db_session() as conn:
                conn.execute("UPDATE journeys SET confusion_count = confusion_count + 1 WHERE journey_id = ?", (journey_id,))
            draft = (
                "Maaf kijiye, is sawaal ki verified jaankari mere paas nahi hai — main galat guess nahi karna chahti. Main appointments, doctor availability, lab reports, ya hospital timings mein madad kar sakti hoon, ya aapko front-desk staff se connect kar sakti hoon."
                if hindi
                else
                "I don't have verified information on that and I don't want to guess. I can help you check doctor availability, book or cancel appointments, check lab reports, or connect you with our front-desk staff."
            )
            reply = craft_smart_reply(user_text, lang, intent, {"grounded": False}, draft, _history)
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, [], None,
            )

        # 2d. Doctor Timings & Live Slot Availability (Faults #3 & #6)
        if intent == "check_availability":
            req_depts = turn_extracted.get("departments") or []
            if not req_depts and turn_extracted.get("department"):
                req_depts = [(turn_extracted["department"], turn_extracted.get("doctor_id") or "")]
            elif not req_depts and slots.get("department") and re.search(r"\b(again|free\s*slots?|open\s*slots?|more|tomorrow|kal|today|aaj|he|she|they)\b", user_text.lower()):
                req_depts = [(slots["department"], slots.get("doctor_id") or "")]

            target_date = turn_extracted.get("slot_date") or today_str(0)
            if req_depts:
                blocks: list[str] = []
                collected_offered: list[dict[str, Any]] = []
                for d_name, d_id in req_depts[:3]:
                    rd, rdoc = _resolve_dept_for_db(d_name, d_id, _active_docs)
                    docs_res = execute_tool(
                        journey_id,
                        "get_departments_and_doctors",
                        {"department": rd},
                        get_departments_and_doctors,
                    )
                    tool_events.append({"tool": "get_departments_and_doctors", "result": docs_res})
                    avail = execute_tool(
                        journey_id,
                        "check_doctor_availability",
                        {"department": rd, "doctor_id": rdoc, "slot_date": target_date},
                        check_doctor_availability,
                    )
                    tool_events.append({"tool": "check_doctor_availability", "result": avail})
                    open_slots = avail.get("slots", [])
                    collected_offered.extend(open_slots[:4])
                    doc_info = (docs_res.get("doctors") or [{}])[0]
                    doc_label = doc_info.get("name") or rd or "Doctor"
                    days_str = doc_info.get("available_days") or "Mon-Sat"
                    fee_str = f"₹{doc_info['consultation_fee']}" if doc_info.get("consultation_fee") else ""
                    room_str = doc_info.get("room_no") or ""
                    if open_slots:
                        first_day = open_slots[0]["slot_date"]
                        times_list = [s["slot_time"] for s in open_slots if s["slot_date"] == first_day][:6]
                        extra_days = sorted({s["slot_date"] for s in open_slots if s["slot_date"] != first_day})[:1]
                        extra_note = ""
                        if extra_days:
                            ed = extra_days[0]
                            ed_times = [s["slot_time"] for s in open_slots if s["slot_date"] == ed][:4]
                            extra_note = f"; {ed}: {', '.join(ed_times)}"
                        meta = " · ".join(x for x in (rd, days_str, room_str, fee_str) if x)
                        blocks.append(
                            f"{doc_label} ({meta}) — free slots on {first_day}: {', '.join(times_list)}{extra_note}"
                        )
                    else:
                        blocks.append(f"{doc_label} ({rd}, {days_str}) — no open slots found in that window.")

                if collected_offered:
                    slots["offered_slots"] = collected_offered[:4]
                    slots["offered_date"] = collected_offered[0]["slot_date"]
                    slots["department"] = collected_offered[0]["department"]
                    slots["doctor_id"] = collected_offered[0]["doctor_id"]

                joined = " | ".join(blocks)
                draft = (
                    f"{joined}. Kya main inmein se koi slot aapke liye book karoon?"
                    if hindi
                    else
                    f"Here are the live doctor timings and free slots: {joined}. Would you like me to book one of these slots?"
                )
            else:
                avail_all = execute_tool(
                    journey_id,
                    "check_doctor_availability",
                    {"slot_date": target_date},
                    check_doctor_availability,
                )
                tool_events.append({"tool": "check_doctor_availability", "result": avail_all})
                by_dept: dict[str, list[dict[str, Any]]] = {}
                for s in avail_all.get("slots", []):
                    by_dept.setdefault(s["department"], []).append(s)
                dept_lines = []
                for d_name, d_slots in list(by_dept.items())[:5]:
                    doc_n = d_slots[0]["doctor_name"]
                    times = ", ".join(x["slot_time"] for x in d_slots[:3])
                    dept_lines.append(f"{d_name} ({doc_n}): {d_slots[0]['slot_date']} at {times}")
                if avail_all.get("slots"):
                    slots["offered_slots"] = avail_all["slots"][:4]
                    slots["offered_date"] = avail_all["slots"][0]["slot_date"]
                summary_str = "; ".join(dept_lines) if dept_lines else "All OPD slots are currently full for that window."
                draft = (
                    f"Available doctor slots: {summary_str}. Batayein aap kis department ya time par book karna chahte hain?"
                    if hindi
                    else
                    f"Here are our next open doctor slots: {summary_str}. Which department and time would you like to book?"
                )
            reply = craft_smart_reply(
                user_text, lang, intent,
                {"availability_summary": draft, "slots_count": len(slots.get("offered_slots") or [])},
                draft, _history,
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # 3. Topic-Switch / Grounded Knowledge Handling (can happen mid-booking without losing slots!)
        if intent == "hospital_faq" or intent == "preparation_info":
            # Clarify ambiguous preparation queries that don't name any specific test/procedure
            if intent == "preparation_info" and not slots.get("procedure_query") and not any(
                k in user_text.lower()
                for k in ("lipid", "blood", "sugar", "hba1c", "ultrasound", "usg", "sonography", "mri", "endoscopy", "tmt", "treadmill", "x-ray")
            ):
                reply = (
                    "Main aapko test preparation instructions bata sakti hoon. Kripya batayein aap kis test ki tayyari pooch rahe hain — Fasting Blood Test, Abdominal Ultrasound, MRI, Upper GI Endoscopy, ya TMT?"
                    if hindi
                    else
                    "I can share exact preparation instructions — which procedure or test are you preparing for: Fasting Blood Test (Lipid/Sugar), Abdominal Ultrasound, MRI Scan, Upper GI Endoscopy, or TMT Stress Test?"
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, [], None,
                )

            kb_res = knowledge_base.search(user_text, top_k=2)
            if kb_res.grounded:
                top_hit = kb_res.hits[0]
                citations = [{"kb_id": h.kb_id, "title": h.title, "score": h.score} for h in kb_res.hits]
                answer = top_hit.content_hi if hindi else top_hit.content_en
                # Check if user was mid-booking and remind next step smoothly!
                resume_hint = ""
                if journey["intent"] in {"book_appointment", "reschedule_appointment"} and slots.get("awaiting_field"):
                    resume_hint = (
                        " Agar aap ready hain, toh hum aapki appointment booking continue kar sakte hain."
                        if hindi
                        else " Whenever you're ready, we can pick right back up with your appointment."
                    )
                if intent == "preparation_info":
                    prep_res = execute_tool(
                        journey_id,
                        "get_preparation_instructions",
                        {"procedure_query": user_text},
                        get_preparation_instructions,
                    )
                    tool_events.append({"tool": "get_preparation_instructions", "result": prep_res})
                    if current_state in {JourneyState.INTENT_CLASSIFIED, JourneyState.APPOINTMENT_ORCHESTRATION}:
                        current_state = transition_state(journey_id, current_state.value, JourneyState.CONFIRMATION_AND_PREP, "Shared prep instructions")
                reply = f"{answer} [Source: {top_hit.kb_id}]{resume_hint}"
                reply = craft_smart_reply(
                    user_text, lang, intent,
                    {"kb_id": top_hit.kb_id, "kb_title": top_hit.title, "kb_fact": answer},
                    reply, _history,
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            else:
                # Check if user asked about a live doctor/department in DB (e.g., MediCore doctors)
                if turn_extracted.get("departments") and any(
                    k in user_text.lower() for k in ("doctor", "doc", "dr", "fee", "fees", "room", "department", "specialist", "who", "timings", "hours")
                ):
                    rd, rdoc = _resolve_dept_for_db(turn_extracted["department"], turn_extracted.get("doctor_id"), _active_docs)
                    doc_matches = [d for d in _active_docs if d["department"] == rd or d["doctor_id"] == rdoc]
                    if doc_matches:
                        d0 = doc_matches[0]
                        avail = execute_tool(
                            journey_id,
                            "check_doctor_availability",
                            {"doctor_id": d0["doctor_id"], "slot_date": today_str(0)},
                            check_doctor_availability,
                        )
                        tool_events.append({"tool": "check_doctor_availability", "result": avail})
                        slot_str = ", ".join(f"{s['slot_date']} {s['slot_time']}" for s in avail.get("slots", [])[:4])
                        draft = (
                            f"{d0['name']} ({d0['department']}, Room {d0['room_no']}, Fee ₹{d0['consultation_fee']}, {d0['available_days']}). "
                            + (f"Next open slots: {slot_str}." if slot_str else "")
                        )
                        reply = craft_smart_reply(user_text, lang, "check_availability", {"doctor": d0, "next_slots": slot_str}, draft, _history)
                        return self._finalize_turn(
                            journey_id, active_channel, lang, reply, current_state, safety,
                            safety_ms, t_start, slots, intake, tool_events, [], None,
                        )

                # Ungrounded question -> never hallucinate and never repeat previous turn!
                with db_session() as conn:
                    conn.execute("UPDATE journeys SET confusion_count = confusion_count + 1 WHERE journey_id = ?", (journey_id,))
                draft = (
                    "Maaf kijiye, mere approved hospital knowledge base mein iski verified jaankari nahi hai — main galat guess nahi karna chahti. Kya main aapke liye front-desk staff se confirm karaun ya appointment mein help karoon?"
                    if hindi
                    else
                    "I don't have verified information on that in our approved hospital knowledge base, and I don't want to guess. Would you like me to connect you with front-desk staff to confirm, or help with an appointment or hospital service?"
                )
                reply = craft_smart_reply(user_text, lang, "unknown", {"grounded": False}, draft, _history)
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, [], None,
                )

        # 4. Greeting / Closing
        if intent == "greeting":
            if lang == "kn":
                reply = (
                    f"ನಮಸ್ಕಾರ! ನಾನು {settings.assistant_name}, {settings.hospital_name} ಫ್ರಂಟ್ ಡೆಸ್ಕ್‌ನಿಂದ. "
                    "ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಬುಕಿಂಗ್, ಬದಲಾವಣೆ, ಪರೀಕ್ಷಾ ಸಿದ್ಧತೆ ಅಥವಾ ವರದಿಗಳ ಬಗ್ಗೆ ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?"
                )
            elif hindi:
                reply = f"Namaste! Main {settings.assistant_name} hoon, {settings.hospital_name} front desk se. Main aapki appointment booking, rescheduling, test preparation, ya lab/queue status mein kaise madad kar sakti hoon?"
            else:
                reply = f"Hello! I'm {settings.assistant_name} at the {settings.hospital_name} front desk. How can I help you today — booking or rescheduling a visit, test preparation, or checking your queue or report status?"
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        if intent == "complete_call":
            current_state = transition_state(journey_id, current_state.value, JourneyState.COMPLETED, "Caller concluded conversation")
            if lang == "kn":
                reply = f"ಧನ್ಯವಾದಗಳು! {settings.hospital_name} ಗೆ ಭೇಟಿ ನೀಡಲು ನಾವು ಕಾಯುತ್ತಿದ್ದೇವೆ. ಅಗತ್ಯವಿದ್ದಾಗ ನೀವು ಯಾವಾಗ ಬೇಕಾದರೂ ಕರೆ ಅಥವಾ ವಾಟ್ಸಾಪ್ ಮಾಡಬಹುದು."
            elif hindi:
                reply = f"Dhanyavaad! {settings.hospital_name} par aane ke liye hum aapka intezaar karenge. Zaroorat padne par aap kabhi bhi call ya WhatsApp kar sakte hain."
            else:
                reply = f"Thank you for calling {settings.hospital_name}. Everything is saved on your patient journey, and you can reach us anytime by phone or WhatsApp. Have a healthy day!"
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # 5. Patient Lookup & Verification Helper
        patient_id = journey.get("patient_id") or slots.get("patient_id")
        verified = bool(journey.get("verified"))

        if not patient_id and (slots.get("phone") or slots.get("full_name")):
            if intent in {"book_appointment", "reschedule_appointment", "cancel_appointment", "check_billing_reports", "post_visit_followup", "view_appointments"}:
                current_state = transition_state(journey_id, current_state.value, JourneyState.VERIFICATION_OR_REGISTRATION, "Looking up patient identity")
            lookup_res = execute_tool(
                journey_id,
                "lookup_patient",
                {"phone": slots.get("phone"), "full_name": slots.get("full_name")},
                lookup_patient,
            )
            tool_events.append({"tool": "lookup_patient", "result": lookup_res})
            if not lookup_res.get("ok"):
                reply = self._tool_failure_reply(hindi, "patient records system")
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            if lookup_res.get("found"):
                p = lookup_res["patient"]
                patient_id = p["patient_id"]
                slots["patient_id"] = patient_id
                slots["full_name"] = p["full_name"]
                slots["returning_patient"] = True
                slots["existing_appointments"] = lookup_res.get("appointments", [])
                with db_session() as conn:
                    conn.execute("UPDATE journeys SET patient_id = ? WHERE journey_id = ?", (patient_id, journey_id))

        # Verify returning patient if DOB was provided
        if patient_id and not verified and slots.get("dob"):
            ver_res = execute_tool(
                journey_id,
                "verify_patient_identity",
                {"patient_id": patient_id, "dob": slots["dob"], "phone": slots.get("phone")},
                verify_patient_identity,
            )
            tool_events.append({"tool": "verify_patient_identity", "result": ver_res})
            if ver_res.get("verified"):
                verified = True
                slots.pop("awaiting_field", None)
                with db_session() as conn:
                    conn.execute("UPDATE journeys SET verified = 1 WHERE journey_id = ?", (journey_id,))
                log_audit(journey_id, "IDENTITY_VERIFIED", "orchestrator", "INFO", {"patient_id": patient_id})
            else:
                slots.pop("dob", None)
                slots["awaiting_field"] = "dob"
                reply = (
                    "Maaf kijiye, yeh date of birth hamare record se match nahi hui. Kripya apni sahi date of birth batayein taaki main aapki details access kar sakoon."
                    if hindi
                    else
                    "That date of birth didn't match our record. Could you please confirm your date of birth so I can verify your profile?"
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

        # 6. Branch: In-Hospital Check-In & Queue Coordination
        if intent == "check_in_queue":
            current_state = transition_state(journey_id, current_state.value, JourneyState.IN_HOSPITAL_COORDINATION, "Queue & check-in coordination")
            lower_q = user_text.lower()
            wants_checkin = any(
                k in lower_q
                for k in ("check in", "check-in", "checkin", "arrived", "reached", "pahunch", "aaya", "aayi", "here for")
            )
            q_res = execute_tool(
                journey_id,
                "check_in_and_queue_status",
                {"department": slots.get("department"), "patient_id": patient_id if (verified and wants_checkin) else None},
                check_in_and_queue_status,
            )
            tool_events.append({"tool": "check_in_and_queue_status", "result": q_res})
            if not q_res.get("ok"):
                reply = self._tool_failure_reply(hindi, "OPD queue system")
            elif q_res.get("checked_in_appointment"):
                ap = q_res["checked_in_appointment"]
                q0 = q_res["queues"][0] if q_res["queues"] else {}
                reply = (
                    f"Aapka check-in confirm ho gaya hai! Aapka token {ap['token_number']} ({ap['department']}) hai. Abhi current token {q0.get('current_token', 'active')} chal raha hai aur estimated wait {q0.get('avg_wait_min', 15)} minutes hai."
                    if hindi
                    else
                    f"You're checked in! Your token is {ap['token_number']} for {ap['department']}. Currently serving {q0.get('current_token', 'N/A')} with an estimated wait of {q0.get('avg_wait_min', 15)} minutes ({q0.get('waiting_count', 0)} patients ahead)."
                )
            else:
                queues = q_res.get("queues", [])[:3]
                summary = ", ".join(f"{q['department']}: {q['current_token']} (~{q['avg_wait_min']} min wait)" for q in queues)
                if verified:
                    reply = (
                        f"Live OPD queue status: {summary}. Agar aap pahunch gaye hain toh batayein, main aapko check-in kar doongi."
                        if hindi
                        else
                        f"Here is the live OPD queue status: {summary}. Let me know when you arrive if you'd like me to check you in."
                    )
                else:
                    reply = (
                        f"Live OPD queue status: {summary}. Check-in karne ke liye apna phone number ya patient ID batayein."
                        if hindi
                        else
                        f"Here is the live OPD queue status: {summary}. Share your registered phone number and date of birth if you'd like me to check you in."
                    )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # 6b. Branch: View / Remind Upcoming Appointments (Strict Verification Required)
        if intent == "view_appointments":
            current_state = transition_state(journey_id, current_state.value, JourneyState.VERIFICATION_OR_REGISTRATION, "Verifying identity for appointment lookup")
            if not patient_id:
                slots["awaiting_field"] = "phone"
                reply = (
                    "Aapki upcoming appointments aur reminder details dekhne ke liye pehle aapka registered phone number aur date of birth chahiye hoga."
                    if hindi
                    else
                    "To view your upcoming appointments and set reminders, please share your registered 10-digit phone number and date of birth for verification."
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            if not verified:
                slots["awaiting_field"] = "dob"
                reply = (
                    f"Shukriya {slots.get('full_name', '')} ji. Privacy security ke liye kripya apni date of birth confirm karein taaki main aapki appointments dikha sakoon."
                    if hindi
                    else
                    f"Thank you, {slots.get('full_name', '')}. For patient privacy, please confirm your date of birth before I share your appointment details."
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            fresh = execute_tool(
                journey_id,
                "lookup_patient",
                {"patient_id": patient_id},
                lookup_patient,
            )
            tool_events.append({"tool": "lookup_patient", "result": fresh})
            appts = fresh.get("appointments", []) if fresh.get("found") else (slots.get("existing_appointments") or [])
            slots["existing_appointments"] = appts
            upcoming = [a for a in appts if a["status"] in {"BOOKED", "RESCHEDULED", "CHECKED_IN"}]
            missed = [a for a in appts if a["status"] == "NO_SHOW"]
            current_state = transition_state(journey_id, current_state.value, JourneyState.IN_HOSPITAL_COORDINATION, "Shared verified appointment schedule")

            if upcoming:
                lines = []
                for a in upcoming[:3]:
                    prep_note = f" | Prep: {a['procedure_code']}" if a.get("procedure_code") else ""
                    room = a.get("room_no") or "OPD Desk"
                    tok = a.get("token_number") or "-"
                    lines.append(
                        f"{a['slot_date']} at {a['slot_time']} with {a.get('doctor_name', a['doctor_id'])} ({a['department']}, Room {room}, Token {tok}, Status {a['status']}{prep_note})"
                    )
                joined = "; ".join(lines)
                reply = (
                    f"{slots.get('full_name', '')} ji, aapki upcoming appointment(s): {joined}. Time se 15 minute pehle pahunchein — aapko automatic reminders bhi milte rahenge."
                    if hindi
                    else
                    f"Here are your upcoming appointment(s), {slots.get('full_name', '')}: {joined}. Please arrive 15 minutes early, and I'll also keep reminding you before your visit!"
                )
            elif missed:
                m = missed[0]
                reply = (
                    f"Aapki abhi koi upcoming appointment nahi hai, lekin {m['slot_date']} ki {m['department']} ({m.get('doctor_name', m['doctor_id'])}) visit miss hui thi. Kya main naya slot reschedule kar doon?"
                    if hindi
                    else
                    f"You don't have an active upcoming visit, though you missed your {m['slot_date']} {m['department']} appointment with {m.get('doctor_name', m['doctor_id'])}. Would you like me to reschedule it?"
                )
            else:
                reply = (
                    "Abhi aapke profile par koi upcoming appointment scheduled nahi hai. Kya aap nayi appointment book karna chahenge?"
                    if hindi
                    else
                    "You currently have no upcoming appointments scheduled. Would you like me to book a consultation?"
                )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # 7. Branch: Billing & Lab Report Status (Strict Verification Required)
        if intent == "check_billing_reports":
            current_state = transition_state(journey_id, current_state.value, JourneyState.VERIFICATION_OR_REGISTRATION, "Verifying identity for billing/report status")
            if not patient_id:
                slots["awaiting_field"] = "phone"
                reply = (
                    "Aapki lab report ya billing status check karne ke liye pehle aapka registered phone number aur date of birth chahiye hoga."
                    if hindi
                    else
                    "To check your lab report or billing status, please share your registered 10-digit phone number and date of birth for verification."
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            if not verified:
                slots["awaiting_field"] = "dob"
                reply = (
                    f"Shukriya {slots.get('full_name', '')} ji. Privacy security ke liye kripya apni date of birth confirm karein taaki main aapki reports aur billing status check kar sakoon."
                    if hindi
                    else
                    f"Thank you, {slots.get('full_name', '')}. For patient privacy, please confirm your date of birth before I access your lab reports or billing records."
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            br_res = execute_tool(
                journey_id,
                "get_billing_and_report_status",
                {"patient_id": patient_id, "verified": True},
                get_billing_and_report_status,
            )
            tool_events.append({"tool": "get_billing_and_report_status", "result": br_res})
            current_state = transition_state(journey_id, current_state.value, JourneyState.POST_VISIT_FOLLOWUP, "Shared verified report/billing status")
            records = br_res.get("records", [])
            if not records:
                reply = "Abhi koi pending bill ya lab report record mein nahi dikh raha hai." if hindi else "There are no active lab reports or pending bills on file right now."
            else:
                lines = [f"{r['title']}: {r['status']} ({r['summary']})" for r in records[:2]]
                joined = " | ".join(lines)
                reply = (
                    f"Aapka verified record: {joined}"
                    if hindi
                    else f"Here is your verified status: {joined}"
                )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # 8. Branch: Returning Patient Rescheduling / Cancellation / Post-Visit No-Show Recovery
        if intent in {"reschedule_appointment", "cancel_appointment", "post_visit_followup"}:
            if not patient_id:
                current_state = transition_state(journey_id, current_state.value, JourneyState.VERIFICATION_OR_REGISTRATION, "Need patient lookup for reschedule/cancel")
                slots["awaiting_field"] = "phone"
                reply = (
                    "Bilkul ji, main aapki appointment update karne mein madad kar sakti hoon. Kripya apna registered phone number batayein."
                    if hindi
                    else
                    "I'd be happy to help update your appointment. Could you please share your registered 10-digit phone number or Patient ID?"
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            if not verified:
                current_state = transition_state(journey_id, current_state.value, JourneyState.VERIFICATION_OR_REGISTRATION, "Need DOB verification")
                slots["awaiting_field"] = "dob"
                reply = (
                    f"Namaste {slots.get('full_name', '')} ji, aapka record mil gaya hai. Verification ke liye kripya apni date of birth batayein."
                    if hindi
                    else
                    f"Thank you, {slots.get('full_name', '')}. I found your profile — for security, could you please confirm your date of birth?"
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            # Always refresh appointments from DB so newly booked or cancelled visits are accurate
            fresh_lookup = execute_tool(
                journey_id,
                "lookup_patient",
                {"patient_id": patient_id},
                lookup_patient,
            )
            tool_events.append({"tool": "lookup_patient", "result": fresh_lookup})
            existing = (
                fresh_lookup.get("appointments", [])
                if fresh_lookup.get("found")
                else (slots.get("existing_appointments") or [])
            )
            slots["existing_appointments"] = existing
            active_appts = [a for a in existing if a["status"] in {"BOOKED", "RESCHEDULED", "NO_SHOW"}]
            if not active_appts:
                if intent == "post_visit_followup":
                    current_state = transition_state(journey_id, current_state.value, JourneyState.POST_VISIT_FOLLOWUP, "Post-visit follow-up check-in")
                    intake["followup_note"] = redact_text_for_logs(user_text.strip())
                    br_res = execute_tool(
                        journey_id,
                        "get_billing_and_report_status",
                        {"patient_id": patient_id, "verified": True},
                        get_billing_and_report_status,
                    )
                    tool_events.append({"tool": "get_billing_and_report_status", "result": br_res})
                    recs = br_res.get("records", [])
                    rep_note = f" Latest record: {recs[0]['title']} ({recs[0]['status']})." if recs else ""
                    reply = (
                        f"Shukriya {slots.get('full_name', '')} ji, aapka post-visit follow-up update save ho gaya hai.{rep_note} Kya aap apni next follow-up visit book karna chahenge?"
                        if hindi
                        else
                        f"Thank you, {slots.get('full_name', '')} — I've logged your post-visit follow-up check-in.{rep_note} Would you like me to schedule a follow-up consultation with your doctor?"
                    )
                else:
                    reply = (
                        "Aapke profile par koi active appointment nahi mili. Kya aap naya appointment book karna chahenge?"
                        if hindi
                        else
                        "I don't see an upcoming or missed appointment under your profile. Would you like to book a new visit?"
                    )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            # Strictly match target appointment(s) from THIS turn's extracted clues (never stale department)
            req_appt_id = turn_extracted.get("appointment_id")
            req_depts_raw = turn_extracted.get("departments") or (
                [(turn_extracted["department"], turn_extracted.get("doctor_id") or "")]
                if turn_extracted.get("department")
                else []
            )
            req_dept_names = {d.lower() for d, _ in req_depts_raw if d}
            req_doc_ids = {did for _, did in req_depts_raw if did}
            req_date = turn_extracted.get("slot_date")
            req_time = turn_extracted.get("slot_time")

            candidates = list(active_appts)
            if req_appt_id:
                candidates = [a for a in candidates if a["appointment_id"] == req_appt_id]
            elif req_dept_names or req_doc_ids:
                candidates = [
                    a for a in candidates
                    if a["department"].lower() in req_dept_names or a["doctor_id"] in req_doc_ids
                ]
            if req_date and candidates:
                date_filtered = [a for a in candidates if a["slot_date"] == req_date]
                if date_filtered:
                    candidates = date_filtered
            if req_time and candidates:
                time_filtered = [a for a in candidates if a["slot_time"] == req_time]
                if time_filtered:
                    candidates = time_filtered

            if not candidates and (req_dept_names or req_appt_id):
                requested_label = req_appt_id or ", ".join(d for d, _ in req_depts_raw)
                active_desc = "; ".join(
                    f"{a['department']} with {a.get('doctor_name', a['doctor_id'])} on {a['slot_date']} at {a['slot_time']} ({a['appointment_id']})"
                    for a in active_appts[:4]
                )
                reply = (
                    f"Aapke profile par {requested_label} ki koi active appointment nahi mili. Aapki active appointments hain: {active_desc}."
                    if hindi
                    else
                    f"You don't have an active {requested_label} appointment to modify. Your active appointments are: {active_desc}."
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            if intent == "cancel_appointment":
                cancel_all = bool(turn_extracted.get("cancel_all_matching"))
                if len(candidates) > 1 and not cancel_all:
                    opts = "; ".join(
                        f"{a['department']} ({a.get('doctor_name', a['doctor_id'])}) on {a['slot_date']} at {a['slot_time']} [{a['appointment_id']}]"
                        for a in candidates[:5]
                    )
                    reply = (
                        f"Aapke paas ek se zyada active appointments hain: {opts}. Kripya batayein kaunsi appointment cancel karni hai (ya 'all' bol dein)?"
                        if hindi
                        else
                        f"You have multiple matching appointments: {opts}. Which one would you like to cancel, or say 'cancel all'?"
                    )
                    return self._finalize_turn(
                        journey_id, active_channel, lang, reply, current_state, safety,
                        safety_ms, t_start, slots, intake, tool_events, citations, None,
                    )

                to_cancel = candidates if cancel_all else [candidates[0]]
                cancelled_summaries: list[str] = []
                for appt_item in to_cancel:
                    c_res = execute_tool(
                        journey_id,
                        "cancel_appointment",
                        {"appointment_id": appt_item["appointment_id"], "reason": "Caller requested cancellation"},
                        cancel_appointment,
                    )
                    tool_events.append({"tool": "cancel_appointment", "result": c_res})
                    if c_res.get("ok"):
                        cancelled_summaries.append(
                            f"{appt_item['department']} on {appt_item['slot_date']} at {appt_item['slot_time']} ({appt_item['appointment_id']})"
                        )
                # Refresh cached appointments & clear stale booking slots
                cancelled_ids = {a["appointment_id"] for a in to_cancel}
                slots["existing_appointments"] = [
                    {**a, "status": "CANCELLED"} if a["appointment_id"] in cancelled_ids else a
                    for a in existing
                ]
                _clear_booking_slots(slots)
                current_state = transition_state(journey_id, current_state.value, JourneyState.COMPLETED, "Appointment cancelled")
                summary_text = "; ".join(cancelled_summaries)
                draft = (
                    f"Aapki {summary_text} appointment cancel kar di gayi hai."
                    if hindi
                    else
                    f"Your {summary_text} {'have' if len(cancelled_summaries) > 1 else 'has'} been cancelled. Let me know if you'd like to rebook later."
                )
                reply = draft
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            target_appt = candidates[0]

            # Reschedule or No-show recovery
            current_state = transition_state(journey_id, current_state.value, JourneyState.APPOINTMENT_ORCHESTRATION, "Rescheduling verified appointment")
            if not slots.get("slot_date") or not slots.get("slot_time"):
                avail = execute_tool(
                    journey_id,
                    "check_doctor_availability",
                    {"doctor_id": target_appt["doctor_id"], "slot_date": slots.get("slot_date") or today_str(1)},
                    check_doctor_availability,
                )
                tool_events.append({"tool": "check_doctor_availability", "result": avail})
                slots["awaiting_field"] = "slot_time"
                if avail.get("slots"):
                    slots["offered_date"] = avail["slots"][0]["slot_date"]
                slot_list = _fmt_slots(avail.get("slots", []), hindi)
                reply = (
                    f"Aapki current appointment {target_appt['doctor_name']} ke saath {target_appt['slot_date']} ko {target_appt['slot_time']} par hai. Naye available slots hain: {slot_list}. Aap kaunsa din aur time chahenge?"
                    if hindi
                    else
                    f"Your current visit with {target_appt['doctor_name']} ({target_appt['department']}) is on {target_appt['slot_date']} at {target_appt['slot_time']}. Open slots include: {slot_list}. Which date and time works best for you?"
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            # Execute reschedule
            avail = execute_tool(
                journey_id,
                "check_doctor_availability",
                {"doctor_id": target_appt["doctor_id"], "slot_date": slots["slot_date"]},
                check_doctor_availability,
            )
            tool_events.append({"tool": "check_doctor_availability", "result": avail})
            date_times = [s["slot_time"] for s in avail.get("slots", []) if s["slot_date"] == slots["slot_date"]]
            chosen_time = _snap_slot_time(slots["slot_time"], date_times) or slots["slot_time"]

            r_res = execute_tool(
                journey_id,
                "reschedule_appointment",
                {"appointment_id": target_appt["appointment_id"], "new_date": slots["slot_date"], "new_time": chosen_time},
                reschedule_appointment,
            )
            tool_events.append({"tool": "reschedule_appointment", "result": r_res})
            if not r_res.get("ok"):
                if r_res.get("error") == "UPSTREAM_UNAVAILABLE":
                    reply = self._tool_failure_reply(hindi, "appointment scheduling system")
                else:
                    alts = ", ".join(f"{a['slot_date']} {a['slot_time']}" for a in r_res.get("alternatives", []))
                    slots.pop("slot_time", None)
                    slots["awaiting_field"] = "slot_time"
                    reply = (
                        f"Woh slot abhi available nahi hai. Available alternatives: {alts}. Inmein se kaunsa time theek rahega?"
                        if hindi
                        else
                        f"That specific slot isn't open. Available alternatives are: {alts}. Which one would you prefer?"
                    )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            appt = r_res["appointment"]
            current_state = transition_state(journey_id, current_state.value, JourneyState.CONFIRMATION_AND_PREP, "Rescheduled & sending prep")
            prep_msg = ""
            if target_appt.get("procedure_code"):
                prep = execute_tool(
                    journey_id,
                    "get_preparation_instructions",
                    {"procedure_query": target_appt["procedure_code"].replace("_", " ")},
                    get_preparation_instructions,
                )
                tool_events.append({"tool": "get_preparation_instructions", "result": prep})
                if prep.get("grounded") and prep["instructions"]:
                    inst = prep["instructions"][0]
                    prep_msg = f" Prep reminder: {inst['content_hi'] if hindi else inst['content_en']}"
                    citations = [{"kb_id": inst["kb_id"], "title": inst["title"], "score": inst["score"]}]

            notif_body = (
                f"ArogyaCare Update: Your visit with {appt['doctor_name']} ({appt['department']}) is rescheduled to "
                f"{appt['slot_date']} at {appt['slot_time']} (Token {appt['token_number']}, {appt['room_no']}).{prep_msg}"
            )
            n_res = execute_tool(
                journey_id,
                "send_patient_notification",
                {"patient_id": patient_id, "channel": "whatsapp", "message_type": "RESCHEDULE_CONFIRMATION", "body": notif_body, "journey_id": journey_id},
                send_patient_notification,
            )
            tool_events.append({"tool": "send_patient_notification", "result": n_res})
            slots.pop("awaiting_field", None)
            reply = (
                f"Ho gaya ji! Aapki appointment {appt['doctor_name']} ke saath {appt['slot_date']} ko {appt['slot_time']} par reschedule ho gayi hai ({appt['room_no']}, Token {appt['token_number']}). WhatsApp par confirmation bhej diya gaya hai.{prep_msg}"
                if hindi
                else
                f"Done! Your appointment with {appt['doctor_name']} is rescheduled to {appt['slot_date']} at {appt['slot_time']} ({appt['room_no']}, Token {appt['token_number']}). I've sent the updated confirmation to your WhatsApp.{prep_msg}"
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # 9. Branch: New or Returning Patient Appointment Booking (Full Registration -> Intake -> Orchestration -> Confirmation)
        if not patient_id:
            current_state = transition_state(journey_id, current_state.value, JourneyState.VERIFICATION_OR_REGISTRATION, "Guided registration")
            missing = []
            if not slots.get("full_name"):
                missing.append("full_name")
            if not slots.get("phone"):
                missing.append("phone")
            if not slots.get("dob"):
                missing.append("dob")

            if missing:
                slots["awaiting_field"] = missing[0]
                if len(missing) == 3:
                    reply = (
                        "Bilkul ji, main aapka naya registration aur appointment dono kar doongi. Shuru karne ke liye apna poora naam, 10-digit phone number aur date of birth batayein."
                        if hindi
                        else
                        "I'd be happy to register you and book your appointment. To get started, could you share your full name, 10-digit phone number, and date of birth?"
                    )
                elif missing[0] == "phone":
                    reply = (
                        f"Shukriya {slots.get('full_name', '')} ji. Ab apna 10-digit mobile number aur date of birth batayein."
                        if hindi
                        else
                        f"Thanks, {slots.get('full_name', '')}. Could you please share your 10-digit phone number{' and date of birth' if 'dob' in missing else ''}?"
                    )
                elif missing[0] == "dob":
                    reply = (
                        "Ab registration complete karne ke liye apni date of birth batayein."
                        if hindi
                        else
                        "Great, and what is your date of birth to complete registration?"
                    )
                else:
                    reply = (
                        "Kripya apna poora naam batayein taaki main registration complete kar sakoon."
                        if hindi
                        else
                        "Could you share your full name so I can complete your registration?"
                    )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            # Register patient in EHR!
            reg_res = execute_tool(
                journey_id,
                "register_patient",
                {
                    "full_name": slots["full_name"],
                    "phone": slots["phone"],
                    "dob": slots["dob"],
                    "preferred_language": lang,
                    "insurance_tpa": slots.get("insurance_tpa", "Self-Pay"),
                },
                register_patient,
            )
            tool_events.append({"tool": "register_patient", "result": reg_res})
            if not reg_res.get("ok"):
                reply = self._tool_failure_reply(hindi, "patient registration system")
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            p = reg_res["patient"]
            patient_id = p["patient_id"]
            slots["patient_id"] = patient_id
            slots.pop("awaiting_field", None)
            verified = True
            with db_session() as conn:
                conn.execute("UPDATE journeys SET patient_id = ?, verified = 1 WHERE journey_id = ?", (patient_id, journey_id))
            log_audit(journey_id, "PATIENT_REGISTERED", "orchestrator", "INFO", {"patient_id": patient_id})

        if patient_id and not verified:
            current_state = transition_state(journey_id, current_state.value, JourneyState.VERIFICATION_OR_REGISTRATION, "Verifying returning patient DOB before booking")
            slots["awaiting_field"] = "dob"
            if lang == "kn":
                reply = f"ನಮಸ್ಕಾರ {slots.get('full_name', '')} ಅವರೇ, ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ಸಿಕ್ಕಿದೆ. ಬುಕಿಂಗ್ ಖಚಿತಪಡಿಸುವ ಮೊದಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ಜನ್ಮ ದಿನಾಂಕವನ್ನು (DOB) ದೃಢೀಕರಿಸಿ."
            elif hindi:
                reply = f"Namaste {slots.get('full_name', '')} ji, aapka profile mil gaya hai. Booking confirm karne se pehle kripya apni date of birth verify karein."
            else:
                reply = f"Welcome back, {slots.get('full_name', '')}! Before I book under your existing profile, could you please confirm your date of birth?"
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # Structured Pre-Visit Intake (ensure department / visit reason captured)
        if not slots.get("department") and not slots.get("intake_completed"):
            current_state = transition_state(journey_id, current_state.value, JourneyState.PRE_VISIT_INTAKE, "Collecting pre-visit intake")
            slots["awaiting_field"] = "intake_reason"
            reply = (
                f"Dhanyavaad {slots.get('full_name', '')} ji, aapka Patient ID {patient_id} ready hai. Pre-visit intake ke liye batayein aap kis department ya kis tarah ke checkup/reason ke liye doctor se milna chahte hain?"
                if hindi
                else
                f"Welcome, {slots.get('full_name', '')}! Your Patient ID is {patient_id}. For pre-visit intake, which department or type of consultation are you looking for today (for example, General Medicine, Cardiology, Orthopedics, or Pediatrics)?"
            )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        if not slots.get("department"):
            rd_def, rdoc_def = _resolve_dept_for_db("General Medicine", "DOC-GMED-01", _active_docs)
            slots["department"] = rd_def or "General Medicine"
            slots["doctor_id"] = rdoc_def or "DOC-GMED-01"

        # Multi-department booking support (e.g. "book ortho and general medicine at once")
        pending_depts = slots.get("pending_departments") or [
            {"department": slots["department"], "doctor_id": slots.get("doctor_id")}
        ]
        # Resolve all pending departments against live active_docs
        resolved_pending: list[dict[str, Any]] = []
        seen_pend: set[str] = set()
        for pd in pending_depts:
            rd, rdoc = _resolve_dept_for_db(pd.get("department"), pd.get("doctor_id"), _active_docs)
            if rd and rd.lower() not in seen_pend:
                seen_pend.add(rd.lower())
                resolved_pending.append({"department": rd, "doctor_id": rdoc})
        if resolved_pending:
            pending_depts = resolved_pending
            slots["pending_departments"] = pending_depts
            slots["department"] = pending_depts[0]["department"]
            if pending_depts[0].get("doctor_id"):
                slots["doctor_id"] = pending_depts[0]["doctor_id"]

        # Appointment Orchestration: check availability & book
        current_state = transition_state(journey_id, current_state.value, JourneyState.APPOINTMENT_ORCHESTRATION, "Orchestrating doctor slot")

        # Handle multi-department booking when >1 departments requested
        if len(pending_depts) > 1:
            at_once = bool(re.search(r"\b(at\s+once|together|same\s+time|immediately|both)\b", user_text.lower()))
            if not slots.get("slot_date") and not slots.get("slot_time") and not slots.get("prefer_earliest") and not at_once:
                avail_lines: list[str] = []
                offered_all: list[dict[str, Any]] = []
                for pd in pending_depts[:4]:
                    av = execute_tool(
                        journey_id,
                        "check_doctor_availability",
                        {"department": pd["department"], "doctor_id": pd.get("doctor_id"), "slot_date": today_str(1)},
                        check_doctor_availability,
                    )
                    tool_events.append({"tool": "check_doctor_availability", "result": av})
                    s_list = av.get("slots", [])
                    if s_list:
                        offered_all.append(s_list[0])
                        times = ", ".join(x["slot_time"] for x in s_list[:3])
                        avail_lines.append(f"{pd['department']} ({s_list[0]['doctor_name']}): {s_list[0]['slot_date']} at {times}")
                    else:
                        avail_lines.append(f"{pd['department']}: no open slots")
                slots["awaiting_field"] = "slot_time"
                if offered_all:
                    slots["offered_date"] = offered_all[0]["slot_date"]
                    slots["offered_slots"] = offered_all
                reply = (
                    f"Dono departments ke liye available slots hain — {'; '.join(avail_lines)}. Kis date aur time par dono book karoon (ya 'earliest' bol dein)?"
                    if hindi
                    else
                    f"Here are the next open slots for both departments: {'; '.join(avail_lines)}. Which date and time would you like for them, or say 'earliest'?"
                )
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

            req_date = slots.get("slot_date") or today_str(1)
            req_time = slots.get("slot_time")
            booked_list: list[dict[str, Any]] = []
            failed_list: list[str] = []
            for pd in pending_depts[:4]:
                doc_id_item = pd.get("doctor_id")
                if not doc_id_item:
                    docs = execute_tool(journey_id, "get_departments_and_doctors", {"department": pd["department"]}, get_departments_and_doctors)
                    tool_events.append({"tool": "get_departments_and_doctors", "result": docs})
                    if docs.get("doctors"):
                        doc_id_item = docs["doctors"][0]["doctor_id"]
                if not doc_id_item:
                    failed_list.append(pd["department"])
                    continue
                av = execute_tool(
                    journey_id,
                    "check_doctor_availability",
                    {"doctor_id": doc_id_item, "slot_date": req_date},
                    check_doctor_availability,
                )
                tool_events.append({"tool": "check_doctor_availability", "result": av})
                open_s = av.get("slots", [])
                if not open_s:
                    failed_list.append(pd["department"])
                    continue
                chosen_slot = None
                if req_time:
                    same_day_times = [s["slot_time"] for s in open_s if s["slot_date"] == req_date]
                    snapped = _snap_slot_time(req_time, same_day_times)
                    if snapped:
                        chosen_slot = next((s for s in open_s if s["slot_date"] == req_date and s["slot_time"] == snapped), None)
                if chosen_slot is None:
                    chosen_slot = open_s[0]
                b_res = execute_tool(
                    journey_id,
                    "book_appointment",
                    {
                        "patient_id": patient_id,
                        "doctor_id": doc_id_item,
                        "slot_date": chosen_slot["slot_date"],
                        "slot_time": chosen_slot["slot_time"],
                        "procedure_code": slots.get("procedure_code", ""),
                        "notes": intake.get("chief_reason", "Multi-department booking via Asha"),
                    },
                    book_appointment,
                )
                tool_events.append({"tool": "book_appointment", "result": b_res})
                if b_res.get("ok"):
                    booked_list.append(b_res["appointment"])
                else:
                    failed_list.append(pd["department"])

            if booked_list:
                current_state = transition_state(journey_id, current_state.value, JourneyState.CONFIRMATION_AND_PREP, "Multiple appointments booked & prep sent")
                summaries = [
                    f"{a['appointment_id']} — {a['doctor_name']} ({a['department']}) on {a['slot_date']} at {a['slot_time']} (Token {a['token_number']}, {a['room_no']})"
                    for a in booked_list
                ]
                notif_body = f"ArogyaCare Multi-Visit Confirmation: {'; '.join(summaries)}. Please bring a photo ID and arrive 15 minutes early."
                n_res = execute_tool(
                    journey_id,
                    "send_patient_notification",
                    {"patient_id": patient_id, "channel": "whatsapp", "message_type": "BOOKING_CONFIRMATION", "body": notif_body, "journey_id": journey_id},
                    send_patient_notification,
                )
                tool_events.append({"tool": "send_patient_notification", "result": n_res})
                slots["last_booked_appointment_id"] = booked_list[-1]["appointment_id"]
                fresh_after = lookup_patient(patient_id=patient_id)
                if fresh_after.get("found"):
                    slots["existing_appointments"] = fresh_after.get("appointments", [])
                _clear_booking_slots(slots)
                fail_note = f" (Note: no open slots found for {', '.join(failed_list)}.)" if failed_list else ""
                draft = (
                    f"Aapki sabhi appointments confirm ho gayi hain: {'; '.join(summaries)}. WhatsApp par confirmation bhej diya gaya hai.{fail_note}"
                    if hindi
                    else
                    f"All requested appointments are confirmed! {'; '.join(summaries)}. I've sent your confirmation via WhatsApp.{fail_note}"
                )
                reply = draft
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )

        if slots.get("department"):
            with db_session() as conn:
                valid_doc = (
                    conn.execute("SELECT doctor_id FROM doctors WHERE doctor_id = ?", (slots["doctor_id"],)).fetchone()
                    if slots.get("doctor_id")
                    else None
                )
            if not valid_doc:
                docs = execute_tool(
                    journey_id,
                    "get_departments_and_doctors",
                    {"department": slots["department"]},
                    get_departments_and_doctors,
                )
                tool_events.append({"tool": "get_departments_and_doctors", "result": docs})
                if docs.get("doctors"):
                    slots["doctor_id"] = docs["doctors"][0]["doctor_id"]
                else:
                    slots.pop("doctor_id", None)
        if (slots.get("prefer_earliest") or "slot_choice_index" in slots) and (
            not slots.get("slot_date") or not slots.get("slot_time")
        ):
            offered = slots.get("offered_slots") or []
            if not offered:
                avail_early = execute_tool(
                    journey_id,
                    "check_doctor_availability",
                    {"department": slots.get("department"), "doctor_id": slots.get("doctor_id"), "slot_date": slots.get("slot_date") or today_str(0)},
                    check_doctor_availability,
                )
                tool_events.append({"tool": "check_doctor_availability", "result": avail_early})
                offered = avail_early.get("slots", [])
            if offered:
                idx = min(int(slots.pop("slot_choice_index", 0)), len(offered) - 1)
                chosen = offered[idx]
                slots.setdefault("slot_date", chosen["slot_date"])
                slots.setdefault("slot_time", chosen["slot_time"])
                slots["doctor_id"] = chosen["doctor_id"]
            slots.pop("prefer_earliest", None)

        if not slots.get("slot_date") or not slots.get("slot_time"):
            avail = execute_tool(
                journey_id,
                "check_doctor_availability",
                {"department": slots.get("department"), "doctor_id": slots.get("doctor_id"), "slot_date": slots.get("slot_date") or today_str(1)},
                check_doctor_availability,
            )
            tool_events.append({"tool": "check_doctor_availability", "result": avail})
            if not avail.get("ok"):
                reply = self._tool_failure_reply(hindi, "doctor availability service")
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            slots["awaiting_field"] = "slot_time"
            if avail.get("slots"):
                slots["offered_date"] = avail["slots"][0]["slot_date"]
                slots["offered_slots"] = avail["slots"][:3]
            slot_str = _fmt_slots(avail.get("slots", []), hindi)
            if lang == "kn":
                reply = f"{slots['department']} ವಿಭಾಗಕ್ಕೆ ಲಭ್ಯವಿರುವ ಸ್ಲಾಟ್‌ಗಳು: {slot_str}. ನೀವು ಯಾವ ದಿನಾಂಕ ಮತ್ತು ಸಮಯವನ್ನು ಖಚಿತಪಡಿಸಲು ಬಯಸುತ್ತೀರಿ (ಅಥವಾ 'ಮೊದಲನೆಯದು' ಎಂದು ಹೇಳಿ)?"
            elif hindi:
                reply = f"{slots['department']} ke liye available slots hain: {slot_str}. Aap kaunsa date aur time confirm karna chahenge (ya 'pehle wala' / 'yes' bol dein)?"
            else:
                reply = f"For {slots['department']}, the next open slots are: {slot_str}. Which one would you like, or just say 'earliest' or 'first one'?"
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        # Resolve doctor_id if only department was selected
        if not slots.get("doctor_id"):
            docs = execute_tool(journey_id, "get_departments_and_doctors", {"department": slots["department"]}, get_departments_and_doctors)
            tool_events.append({"tool": "get_departments_and_doctors", "result": docs})
            if not docs.get("ok"):
                reply = self._tool_failure_reply(hindi, "doctor directory service")
                return self._finalize_turn(
                    journey_id, active_channel, lang, reply, current_state, safety,
                    safety_ms, t_start, slots, intake, tool_events, citations, None,
                )
            if docs.get("doctors"):
                slots["doctor_id"] = docs["doctors"][0]["doctor_id"]

        avail = execute_tool(
            journey_id,
            "check_doctor_availability",
            {"department": slots.get("department"), "doctor_id": slots.get("doctor_id"), "slot_date": slots["slot_date"]},
            check_doctor_availability,
        )
        tool_events.append({"tool": "check_doctor_availability", "result": avail})
        if not avail.get("ok"):
            reply = self._tool_failure_reply(hindi, "doctor scheduling service")
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        if not slots.get("doctor_id") and avail.get("slots"):
            slots["doctor_id"] = avail["slots"][0]["doctor_id"]
        if not slots.get("doctor_id"):
            reply = self._tool_failure_reply(hindi, "doctor scheduling service")
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        date_times = [s["slot_time"] for s in avail.get("slots", []) if s["slot_date"] == slots["slot_date"]]
        chosen_time = _snap_slot_time(slots["slot_time"], date_times) or slots["slot_time"]

        book_res = execute_tool(
            journey_id,
            "book_appointment",
            {
                "patient_id": patient_id,
                "doctor_id": slots["doctor_id"],
                "slot_date": slots["slot_date"],
                "slot_time": chosen_time,
                "procedure_code": slots.get("procedure_code", ""),
                "notes": intake.get("chief_reason", f"Booked via {settings.assistant_name} Voice Desk"),
            },
            book_appointment,
        )
        tool_events.append({"tool": "book_appointment", "result": book_res})

        if not book_res.get("ok"):
            if book_res.get("error") == "UPSTREAM_UNAVAILABLE":
                reply = self._tool_failure_reply(hindi, "appointment booking API")
            else:
                alts = ", ".join(f"{a['slot_date']} {a['slot_time']}" for a in book_res.get("alternatives", []))
                slots.pop("slot_time", None)
                slots["awaiting_field"] = "slot_time"
                reply = (
                    f"Maaf kijiye, {slots['slot_date']} ko {chosen_time} wala slot abhi book ho chuka hai. Available options hain: {alts}. Inmein se kaunsa book karoon?"
                    if hindi
                    else
                    f"That {chosen_time} slot on {slots['slot_date']} just got taken. Open alternatives are: {alts}. Which one should I lock in for you?"
                )
            return self._finalize_turn(
                journey_id, active_channel, lang, reply, current_state, safety,
                safety_ms, t_start, slots, intake, tool_events, citations, None,
            )

        appt = book_res["appointment"]
        slots["last_booked_appointment_id"] = appt["appointment_id"]
        fresh_after = lookup_patient(patient_id=patient_id)
        if fresh_after.get("found"):
            slots["existing_appointments"] = fresh_after.get("appointments", [])
        current_state = transition_state(journey_id, current_state.value, JourneyState.CONFIRMATION_AND_PREP, "Appointment booked & prep sent")

        prep_text = ""
        if slots.get("procedure_query"):
            prep_res = execute_tool(
                journey_id,
                "get_preparation_instructions",
                {"procedure_query": slots["procedure_query"]},
                get_preparation_instructions,
            )
            tool_events.append({"tool": "get_preparation_instructions", "result": prep_res})
            if prep_res.get("grounded") and prep_res["instructions"]:
                inst = prep_res["instructions"][0]
                prep_text = f" {inst['content_hi'] if hindi else inst['content_en']}"
                citations = [{"kb_id": inst["kb_id"], "title": inst["title"], "score": inst["score"]}]
        else:
            prep_text = (
                " Kripya ek govt photo ID aur purani reports saath laayein aur 15 minute pehle pahunchein."
                if hindi
                else " Please bring a government photo ID and any prior prescriptions, and arrive 15 minutes early for vitals."
            )

        # Compound secondary FAQ in same turn (e.g. "book ortho tomorrow 10:30 and where is parking?")
        secondary_faq_note = ""
        if re.search(r"\b(parking|wheelchair|insurance|tpa|cashless|documents|hours|visitor|ambulance)\b", user_text.lower()):
            faq_hit = knowledge_base.search(user_text, top_k=1)
            if faq_hit.grounded and faq_hit.hits:
                h0 = faq_hit.hits[0]
                secondary_faq_note = f" Also: {h0.content_hi if hindi else h0.content_en} [Source: {h0.kb_id}]"
                citations.append({"kb_id": h0.kb_id, "title": h0.title, "score": h0.score})

        notif_body = (
            f"ArogyaCare Confirmation: {appt['appointment_id']} with {appt['doctor_name']} ({appt['department']}) "
            f"on {appt['slot_date']} at {appt['slot_time']}. Token: {appt['token_number']}, Room: {appt['room_no']}, Fee: ₹{appt['consultation_fee']}.{prep_text}"
        )
        n_res = execute_tool(
            journey_id,
            "send_patient_notification",
            {"patient_id": patient_id, "channel": "whatsapp", "message_type": "BOOKING_CONFIRMATION", "body": notif_body, "journey_id": journey_id},
            send_patient_notification,
        )
        tool_events.append({"tool": "send_patient_notification", "result": n_res})

        # Clear active booking slots so next booking (e.g. another department) starts cleanly
        _clear_booking_slots(slots)

        if lang == "kn":
            reply = (
                f"ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಖಚಿತವಾಗಿದೆ! ಬುಕಿಂಗ್ ಐಡಿ {appt['appointment_id']} — {appt['doctor_name']} ({appt['department']}), "
                f"{appt['slot_date']} ರಂದು {appt['slot_time']} ಕ್ಕೆ, {appt['room_no']}, ಟೋಕನ್ {appt['token_number']}. ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ದೃಢೀಕರಣ ಕಳುಹಿಸಲಾಗಿದೆ.{prep_text}{secondary_faq_note}"
            )
        elif hindi:
            reply = f"Aapki appointment confirm ho gayi hai! Booking ID {appt['appointment_id']} — {appt['doctor_name']} ({appt['department']}), {appt['slot_date']} ko {appt['slot_time']} par, {appt['room_no']}, Token {appt['token_number']}. WhatsApp par confirmation bhej diya gaya hai.{prep_text}{secondary_faq_note}"
        else:
            reply = f"Your appointment is confirmed! Booking {appt['appointment_id']} with {appt['doctor_name']} ({appt['department']}) on {appt['slot_date']} at {appt['slot_time']} in {appt['room_no']} (Token {appt['token_number']}). I've sent your confirmation and prep checklist via WhatsApp.{prep_text}{secondary_faq_note}"
        return self._finalize_turn(
            journey_id, active_channel, lang, reply, current_state, safety,
            safety_ms, t_start, slots, intake, tool_events, citations, None,
        )

    def _tool_failure_reply(self, hindi: bool, system_name: str) -> str:
        if hindi:
            return f"Abhi hamare {system_name} mein temporary technical delay aa raha hai. Main aapki details hold kar rahi hoon — kya main aapko front-desk colleague se connect karoon taaki woh manually confirm kar dein?"
        return f"Our {system_name} is experiencing a brief outage right now. I've saved everything you shared — would you like me to connect you to a front-desk colleague to complete this manually, or try again in a moment?"

    def _finalize_turn(
        self,
        journey_id: str,
        channel: str,
        lang: str,
        reply: str,
        state: JourneyState,
        safety: SafetyAssessment,
        safety_ms: float,
        t_start: float,
        slots: dict[str, Any],
        intake: dict[str, Any],
        tool_events: list[dict[str, Any]],
        citations: list[dict[str, Any]],
        escalation: dict[str, Any] | None,
    ) -> dict[str, Any]:
        total_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        tool_ms = round(sum(0.0 for _ in tool_events), 2)
        # Fetch actual tool timings from last turn if any
        latency = {
            "safety_gate_ms": safety_ms,
            "orchestration_ms": total_ms,
            "within_budget": total_ms < 800.0,
        }
        reply = _apply_voice_gender(reply, getattr(settings, "assistant_gender", "female"))
        masked_reply = redact_text_for_logs(reply)
        with db_session() as conn:
            conn.execute(
                "UPDATE journeys SET slots_json = ?, intake_json = ?, updated_at = ? WHERE journey_id = ?",
                (json.dumps(slots), json.dumps(intake), utc_now_iso(), journey_id),
            )
            conn.execute(
                "INSERT INTO conversation_turns (journey_id, channel, speaker, language, raw_text, masked_text, interrupted, latency_json, created_at) "
                "VALUES (?, ?, 'assistant', ?, ?, ?, 0, ?, ?)",
                (journey_id, channel, lang, reply, masked_reply, json.dumps(latency), utc_now_iso()),
            )

        updated_journey = self.get_journey(journey_id)
        return {
            "journey_id": journey_id,
            "channel": channel,
            "language": lang,
            "reply": reply,
            "state": state.value,
            "status": updated_journey["status"],
            "patient_id": updated_journey.get("patient_id"),
            "verified": bool(updated_journey.get("verified")),
            "safety": {
                "action": safety.action,
                "urgency": safety.urgency,
                "reason": safety.reason,
                "matched_triggers": safety.matched_triggers,
            },
            "slots": mask_dict_values(slots),
            "intake": intake,
            "tool_calls": tool_events,
            "citations": citations,
            "escalation": escalation,
            "latency": latency,
        }


orchestrator = PatientJourneyOrchestrator()
