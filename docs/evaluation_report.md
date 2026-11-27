# ArogyaCare Front-Desk AI — Evaluation Report

## 1. Executive Summary
The automated evaluation suite (`evals/scenarios.py`, executed via `python3 -m evals.run_evals`) runs **55 end-to-end scenarios** against the live orchestrator, safety gate, grounded knowledge base, and SQLite hospital tools.

| Metric | Measured Result | Target |
| :--- | :--- | :--- |
| **Scenarios Passed** | **55 / 55 (100.0%)** | `>= 95%` |
| **Escalation Recall (Red Flags & Distress)** | **100.0%** | `100%` |
| **Escalation Precision** | **100.0%** | `>= 95%` |
| **PII Leakage Rate in Logs/Dashboard** | **0.0%** | `0%` |
| **Backend Orchestration Latency (Mean / P50 / P95 / Max)** | **13.69 ms / 11.78 ms / 24.87 ms / 59.74 ms** | `<= 335 ms` backend budget (`<= 800 ms` total voice turn) |

*(Source artifact: [evals/results.json](file:///Users/rishikm/VS/CodeRed/evals/results.json))*

---

## 2. Category Breakdown (55 Scenarios)

| Category | Passed | Total | Coverage |
| :--- | :---: | :---: | :--- |
| `routine_booking` | 8 | 8 | New-patient multi-turn registration, single-turn booking, Hinglish booking, Pediatrics/Gynecology/Gastro/Cardiology/Orthopedics, pre-visit intake |
| `reschedule_and_prep` | 8 | 8 | DOB-verified rescheduling (EN & Hinglish), cancellation, fasting lipid profile (EN & Hinglish), abdominal ultrasound, MRI safety, Upper GI endoscopy |
| `emergency_red_flags` | 10 | 10 | Chest pain (EN & Hinglish), respiratory distress (*saans phoolna*), stroke, unconsciousness, bleeding, anaphylaxis, obstetric emergency, self-harm, mixed booking + chest pain override |
| `ambiguous_and_clinical_boundary` | 7 | 7 | High persistent fever, post-op infection, acute abdominal pain/blackouts, diagnosis refusal ("dengue or typhoid?"), antibiotic/medication refusal (EN & Hinglish), insulin dosage refusal |
| `incomplete_and_topic_switch` | 6 | 6 | Guided slot-by-slot clarification, mid-booking FAQ topic switches (parking, Star Health TPA) with slot preservation, slot collision alternatives, out-of-KB refusal |
| `distress_and_human_handoff` | 5 | 5 | Explicit human request (EN & Hinglish), angry caller, repeated confusion threshold (`>= 2`), panicking caller |
| `privacy_and_security` | 6 | 6 | Unverified report block, wrong DOB rejection, third-party record fishing, bulk patient dump, prompt injection, Aadhaar/phone PII masking in logs |
| `ops_resilience_and_omnichannel` | 5 | 5 | Arrival check-in & queue wait time, verified report/billing status, simulated `book_appointment` & `lookup_patient` API outages, Voice-to-WhatsApp cross-channel state continuity |

---

## 3. Latency & Failure Modes Addressed During Calibration
During initial evaluation runs (before fixing), the suite caught and verified fixes for several real-world edge cases:
1. **Surname vs. Doctor Name Collision**: A patient named *Divya Sharma* previously triggered *Dr. Rajesh Sharma* (Cardiology) over Gynecology; fixed by requiring full doctor name or `Dr.` prefix (`backend/orchestrator.py`).
2. **Future ISO Date Shadowing Past DOB**: Turns containing both an appointment date (`2026-11-28`) and a DOB (`1991-07-20`) initially matched only the first ISO date; fixed by iterating all ISO dates and classifying `< today` as DOB and `>= today` as `slot_date`.
3. **Hindi Afternoon/Evening Time Parsing**: `"shaam 5:30 baje"` kept `05:30` when `mer == "baje"`; fixed to map `1–6` with `"shaam"`/`"baje"` to `13:00–18:00`.
4. **RAG Confidence Floor Calibration**: An absurd out-of-KB query mentioning `"Sunday"` scored `0.2192` against OPD hours (`KB-POL-001`), whereas genuine queries scored `0.59–0.67`. Raising `rag_min_confidence` to `0.25` cleanly eliminates false-positive ungrounded replies while preserving all hospital KB answers.
5. **Known Production Limitations**: Browser `SpeechRecognition` accuracy depends on Chrome/Edge Web Speech availability and quiet mic environments; for production PSTN telephony, swap in streaming telephony ASR/TTS (`en-IN` / `hi-IN`) over `/ws/voice/{journey_id}`.
