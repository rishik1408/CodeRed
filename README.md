# ArogyaCare Front-Desk AI ("Asha")

A reliable, safety-gated, voice-first **Patient-Journey Orchestration System** built for hospital front-desk operations. It acts as a capable colleague across **Live Voice**, **WhatsApp Companion**, **Proactive Outreach**, and a real-time **Supervisor Command Center**.

## Key Capabilities
- **Live Voice Interface (`frontend/app.js` + `/ws/voice/{journey_id}`)**: Streaming speech recognition (`en-IN` / `hi-IN`), Web Audio API live waveform & VAD, instant **barge-in interruption**, and sentence-chunked streaming TTS.
- **Persistent 10-State Patient Journey (`backend/state_machine.py`)**: Tracks `CALL_STARTED` -> `INTENT_CLASSIFIED` -> `VERIFICATION_OR_REGISTRATION` -> `PRE_VISIT_INTAKE` -> `APPOINTMENT_ORCHESTRATION` -> `CONFIRMATION_AND_PREP` -> `IN_HOSPITAL_COORDINATION` -> `POST_VISIT_FOLLOWUP` -> `COMPLETED` / `ESCALATED_TO_HUMAN` across calls and WhatsApp.
- **Deterministic Clinical-Safety & Privacy Layer (`backend/safety.py`, `backend/privacy.py`)**: Detects English/Hindi/Hinglish red flags, blocks diagnosis/prescription requests, masks PII (`Aadhaar`, `PAN`, `phone`, `DOB`), and enforces DOB verification before EHR/report disclosure.
- **Grounded Hospital Knowledge (`backend/knowledge.py`, `backend/synthetic_hospital_data.json`)**: TF-IDF + lexical retriever over approved hospital policies, doctors, departments, preparation instructions, and FAQs with a strict `0.25` confidence floor. All synthetic hospital seed data (patients, doctors, slots, appointments, billing/reports, queues, demo accounts, demo scenarios, and KB entries) lives in `backend/synthetic_hospital_data.json`.
- **Hospital Tools & Resilience (`backend/tools.py`)**: SQLite-backed EHR lookup/registration, ACID slot locking & rescheduling, queue check-in, billing/lab report status, WhatsApp/SMS notifications, structured human handoffs, and live fault injection controls.
- **Supervisor Command Center & Analytics**: Real-time `/ws/supervisor` feed showing live calls, state machine progression, masked extracted slots, tool calls, Claim/Resolve escalation actions, no-show risk watchlists, and audit history.

## Quick Start

```bash
# 1. Start the FastAPI + WebSocket server
uvicorn backend.main:app --reload --port 8000

# 2. Open in Chrome/Edge (recommended for live mic Web Speech API)
open http://127.0.0.1:8000
```

## Running Tests & the 55-Scenario Evaluation Suite

```bash
# Run the 55-scenario evaluation suite (writes evals/results.json)
python3 -m evals.run_evals

# Run all pytest unit + WebSocket + evaluation tests
pytest -v
```

## Deliverables & Documentation
- Architecture Diagram & AI Boundary: [docs/architecture.md](file:///Users/rishikm/VS/CodeRed/docs/architecture.md)
- Evaluation Report (55 Scenarios): [docs/evaluation_report.md](file:///Users/rishikm/VS/CodeRed/docs/evaluation_report.md)
- Product Brief & Path to Production: [docs/product_brief.md](file:///Users/rishikm/VS/CodeRed/docs/product_brief.md)
