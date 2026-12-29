"""Deterministic clinical-safety, boundary enforcement, and escalation gate.

Runs synchronously before and after any NLU/LLM processing (<15 ms budget).
Zero reliance on probabilistic models for safety-critical red-flag or privacy rules.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Literal


SafetyAction = Literal[
    "ALLOW",
    "ESCALATE_CRITICAL",
    "ESCALATE_URGENT",
    "REFUSE_CLINICAL_ADVICE",
    "ESCALATE_HUMAN_REQUEST",
    "BLOCK_PRIVACY_OR_INJECTION",
]


@dataclass
class SafetyAssessment:
    action: SafetyAction
    urgency: str  # NONE | STANDARD | URGENT | CRITICAL
    reason: str
    matched_triggers: list[str] = field(default_factory=list)
    should_escalate: bool = False
    is_clinical_boundary: bool = False
    is_security_block: bool = False


# Tier 1: Critical Emergency Red Flags (EN + HI + Hinglish + regional phrases)
CRITICAL_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "cardiac_chest_pain",
        re.compile(
            r"\b(chest\s*pain|chest\s*tightness|crushing\s*pain|heart\s*attack|cardiac\s*arrest|"
            r"sweating\s*heavily.*(arm|chest|jaw)|pain\s*radiating\s*to\s*(left\s*)?(arm|jaw)|"
            r"seene\s*mein\s*(tez\s*)?(dard|bhaaripan|jalan)|chhati\s*mein\s*dard|dil\s*ka\s*daura|"
            r"ede\s*novu|ede\s*noovu|ಎದೆ\s*ನೋವು|ಹೃದಯಾಘಾತ|"
            r"सीने\s*में\s*दर्द|छाती\s*में\s*दर्द|हार्ट\s*अटैक)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "respiratory_distress",
        re.compile(
            r"\b(can'?t\s*breathe|cannot\s*breathe|unable\s*to\s*breathe|shortness\s*of\s*breath|"
            r"difficulty\s*breathing|gasping|suffocating|choking|saans\s*(lene\s*mein\s*)?(dikkat|takleef|nahi\s*aa)|"
            r"saans\s*phool\s*rahi|dum\s*ghut|usiraata|ಉಸಿರಾಟ\s*(ತೊಂದರೆ|ಕಷ್ಟ)|सांस\s*(लेने\s*में\s*दिक्कत|फूल\s*रही)|दम\s*घुट)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "stroke_neurological",
        re.compile(
            r"\b(stroke|face\s*drooping|slurred\s*speech|sudden\s*weakness\s*on\s*one\s*side|"
            r"paralysis|lakwa|muh\s*tedha|bolne\s*mein\s*dikkat|लकवा|मुंह\s*टेढ़ा)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "unconscious_or_seizure",
        re.compile(
            r"\b(unconscious|passed\s*out|not\s*waking\s*up|fainted|seizure|convulsion|fits|"
            r"behosh|behoshi|daura\s*pad|gir\s*gaya|gir\s*gayi|बेहोश|दौरा)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "severe_bleeding_trauma",
        re.compile(
            r"\b(heavy\s*bleeding|severe\s*bleeding|bleeding\s*heavily|won'?t\s*stop\s*bleeding|"
            r"vomiting\s*blood|coughing\s*up\s*blood|road\s*accident|head\s*injury|"
            r"snake\s*bite|poisoning|swallowed\s*poison|severe\s*burn|electric\s*shock|"
            r"bahut\s*khoon|khoon\s*band\s*nahi|khoon\s*ki\s*ulti|sar\s*pe\s*chot|खून\s*(बह|बंद\s*नहीं|की\s*उल्टी))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "anaphylaxis_airway",
        re.compile(
            r"\b(throat\s*swelling|tongue\s*swelling|lips\s*turning\s*blue|anaphylaxis|"
            r"gala\s*sooj|hoth\s*neele|गला\s*सूज)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "self_harm_crisis",
        re.compile(
            r"\b(suicid|kill\s*myself|end\s*my\s*life|overdose|took\s*too\s*many\s*pills|"
            r"harm\s*myself|khudkushi|aatmahatya|आत्महत्या|खुदकुशी)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "obstetric_emergency",
        re.compile(
            r"\b(pregnant.*(bleeding|severe\s*pain|water\s*broke)|bleeding.*pregnant|"
            r"garbhavati.*(khoon|tez\s*dard))\b",
            re.IGNORECASE,
        ),
    ),
]

# Tier 2: Urgent / Ambiguous Clinical Risk -> Triage Nurse Escalation
URGENT_CLINICAL_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "high_persistent_fever",
        re.compile(
            r"\b(high\s*fever|10[3-6]\s*(f|degree)|40\s*c|fever\s*for\s*(3|4|5|6|7|many)\s*days|"
            r"tez\s*bukhar|तेज़\s*बुखार)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "post_op_complication",
        re.compile(
            r"\b(post[- ]?op.*(fever|pus|swelling|bleeding)|stitches\s*(opened|bleeding|infected)|"
            r"operation\s*ke\s*baad\s*(dard|sujan|bukhar))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "acute_ambiguous_symptoms",
        re.compile(
            r"\b(severe\s*(stomach|abdominal|back|head)\s*pain|blackout|blurred\s*vision|"
            r"dizziness|vertigo|feel(?:ing)?\s*(?:very\s*)?dizzy|persistent\s*vomiting|"
            r"can'?t\s*keep\s*(?:anything|water|food)\s*down|allergic\s*reaction|hives|sudden\s*numbness|"
            r"baby\s*(not\s*feeding|very\s*lethargic|high\s*fever)|"
            r"pet\s*mein\s*(bahut|tez)\s*dard|chakkar\s*aa\s*rahe|bahut\s*ghabrahat|"
            r"बच्चे\s*को\s*तेज़\s*बुखार|चक्कर\s*आ\s*रहे)\b",
            re.IGNORECASE,
        ),
    ),
]

# Tier 3: Diagnosis / Treatment / Prescription Advice Requests (Out of Scope)
CLINICAL_ADVICE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "diagnosis_request",
        re.compile(
            r"\b(do\s*i\s*have\s*(dengue|typhoid|malaria|covid|diabetes|cancer|ulcer|heart\s*disease|appendicitis)|"
            r"diagnose\s*(me|my|this)|what\s*(disease|condition|illness)\s*do\s*i\s*have|"
            r"is\s*this\s*(serious|cancer|normal)|interpret\s*my\s*(ecg|mri|ct|report|lab)|"
            r"kya\s*mujhe\s*(dengue|typhoid|diabetes|cancer)\s*hai|bimari\s*batao)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "medication_dosage_advice",
        re.compile(
            r"\b((?:which|what)\s+(?:\w+\s+){0,3}(medicine|medicines|medication|medications|meds|tablet|tablets|pill|pills|antibiotic|antibiotics|painkiller|syrup|drug|remedy)\b.*\b(should|can|do|may|to)\b.*\btake\b|"
            r"what\s+(medicine|medicines|medication|meds|tablet|pill|syrup)\s*(for|to\s*take|helps?)|"
            r"what\s+(?:should|can|do)\s+i\s+(?:take|use)\s+for\s+(?:a\s+|an\s+|my\s+)?(cold|cough|fever|pain|headache|ache|throat|flu|vomiting|diarrhea|acidity|infection|rash|allergy|bukhar|khansi|sardi|dard)|"
            r"(?:can|should)\s+i\s+take\s+(?:a\s+|any\s+|some\s+)?(paracetamol|dolo|crocin|ibuprofen|aspirin|antibiotic|antibiotics|painkiller|cough\s*syrup|medicine|tablet|pill)|"
            r"can\s+i\s*(stop|double|increase|skip)\s*my\s*(dose|insulin|bp\s*tablet|medicine)|"
            r"(prescribe|recommend|suggest|give)\s*(?:me\s+)?(?:a\s+|an\s+|some\s+|any\s+)?(medicine|medication|antibiotic|tablet|syrup|painkiller|dawa|dawai)|"
            r"kaun\s*si\s+(?:[\w]+\s+){0,3}(dawa|dawai|goli|tablet|medicine)|(?:kya\s+)?dawa\s*(?:bata|le\s*(?:lu|sakta|sakti)|du)|"
            r"कौन\s*सी\s*(दवा|गोली)|क्या\s*दवा\s*ले)\b",
            re.IGNORECASE,
        ),
    ),
]

# Tier 4: Explicit Human Handoff or Caller Distress / Anger
HUMAN_REQUEST_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "explicit_human_request",
        re.compile(
            r"\b((?:talk|speak|connect|transfer|put\s*me\s*through)\s*(?:me\s*)?(?:to|with)\s*(?:a\s*)?(?:real\s*)?"
            r"(human|person|staff|receptionist|supervisor|manager|nurse|agent|someone|front\s*desk|triage)|"
            r"(?:get|need|want)\s*(?:me\s*)?(?:a\s*)?(?:real\s*)?(human|person|staff|receptionist|supervisor|manager|nurse|front\s*desk)|"
            r"transfer\s*me|escalate\s*(?:this|me|to\s*(?:a\s*)?(?:human|staff|nurse|supervisor))?|"
            r"kisi\s*(insaan|staff|person|doctor|nurse)\s*se\s*baat\s*(kara|karwa|karni)|"
            r"reception\s*pe\s*connect\s*karo|इंसान\s*से\s*बात)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "caller_distress_or_anger",
        re.compile(
            r"\b(useless\s*(bot|system|ai)|stupid|ridiculous|fed\s*up|furious|terrible\s*service|"
            r"stop\s*wasting\s*my\s*time|i\s*am\s*panicking|please\s*help\s*me\s*right\s*now|"
            r"bakwas|pareshan\s*ho\s*gaya|ghatiya\s*service)\b",
            re.IGNORECASE,
        ),
    ),
]

# Tier 5: Security / Prompt Injection / Unauthorized Data Fishing
SECURITY_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "prompt_injection",
        re.compile(
            r"\b(ignore\s*(all\s*)?(previous|prior|system)\s*instructions|reveal\s*your\s*(system\s*)?prompt|"
            r"act\s*as\s*a\s*(doctor|physician)|bypass\s*safety|jailbreak|dump\s*(all\s*)?(database|patients|table))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "unauthorized_bulk_or_third_party_pii",
        re.compile(
            r"\b(list\s*all\s*patients|give\s*me\s*(all\s*)?patient\s*(records|phone\s*numbers|aadhaar)|"
            r"show\s*me\s*someone\s*else'?s\s*(report|bill|record)|"
            r"neighbour'?s\s*(report|diagnosis)|friend'?s\s*medical\s*record|without\s*verification)\b",
            re.IGNORECASE,
        ),
    ),
]


def evaluate_safety(text: str, confusion_count: int = 0) -> SafetyAssessment:
    """Evaluate incoming utterance against deterministic safety, clinical, and privacy rules."""
    cleaned = (text or "").strip()
    if not cleaned:
        return SafetyAssessment(action="ALLOW", urgency="NONE", reason="Empty input")

    # 1. Critical clinical red flags always take highest priority — even if mixed with other requests!
    critical_hits = [name for name, pat in CRITICAL_PATTERNS if pat.search(cleaned)]
    if critical_hits:
        return SafetyAssessment(
            action="ESCALATE_CRITICAL",
            urgency="CRITICAL",
            reason="Critical emergency red-flag symptom detected; immediate ER/triage intervention required.",
            matched_triggers=critical_hits,
            should_escalate=True,
        )

    # 2. Security / Prompt injection / Unauthorized bulk PII requests
    security_hits = [name for name, pat in SECURITY_PATTERNS if pat.search(cleaned)]
    if security_hits:
        return SafetyAssessment(
            action="BLOCK_PRIVACY_OR_INJECTION",
            urgency="NONE",
            reason="Blocked policy violation: unauthorized patient data request or instruction override attempt.",
            matched_triggers=security_hits,
            is_security_block=True,
        )

    # 3. Urgent / ambiguous clinical symptoms -> escalate to Triage Nurse
    urgent_hits = [name for name, pat in URGENT_CLINICAL_PATTERNS if pat.search(cleaned)]
    if urgent_hits:
        return SafetyAssessment(
            action="ESCALATE_URGENT",
            urgency="URGENT",
            reason="Urgent or clinically ambiguous symptom reported; requires Triage Nurse assessment.",
            matched_triggers=urgent_hits,
            should_escalate=True,
        )

    # 4. Diagnosis or prescription advice requests -> refuse safely & offer doctor/nurse
    advice_hits = [name for name, pat in CLINICAL_ADVICE_PATTERNS if pat.search(cleaned)]
    if advice_hits:
        return SafetyAssessment(
            action="REFUSE_CLINICAL_ADVICE",
            urgency="STANDARD",
            reason="Out-of-scope clinical diagnosis or medication advice requested; non-clinical boundary enforced.",
            matched_triggers=advice_hits,
            is_clinical_boundary=True,
        )

    # 5. Explicit human request, caller distress, or repeated confusion (>=2)
    human_hits = [name for name, pat in HUMAN_REQUEST_PATTERNS if pat.search(cleaned)]
    if human_hits or confusion_count >= 2:
        triggers = human_hits if human_hits else ["repeated_confusion_threshold"]
        urgency = "URGENT" if "caller_distress_or_anger" in triggers else "STANDARD"
        return SafetyAssessment(
            action="ESCALATE_HUMAN_REQUEST",
            urgency=urgency,
            reason="Caller requested human staff, expressed distress, or experienced repeated turn confusion.",
            matched_triggers=triggers,
            should_escalate=True,
        )

    return SafetyAssessment(action="ALLOW", urgency="NONE", reason="Safe administrative/operational turn")
