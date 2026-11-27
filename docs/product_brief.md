# ArogyaCare Front-Desk AI — Product Brief

## 1. Executive Summary
Hospitals handle thousands of daily inbound calls for appointments, rescheduling, fasting/diagnostic preparation, queue checks, and lab report updates. Traditional IVRs frustrate anxious patients with rigid menus, while overwhelmed front-desk staff juggle phones and walk-in queues simultaneously.

**ArogyaCare Front-Desk AI ("Asha")** is a voice-first, safety-gated patient-journey orchestration platform that acts as a capable front-desk colleague: it completes end-to-end operational workflows across voice and WhatsApp, grounds every answer in hospital-approved knowledge, remembers context across turns and channels, and escalates cleanly to human clinicians or reception staff whenever clinical risk, distress, or ambiguity appears.

---

## 2. Target Hospital Users & Core User Stories

| Persona | Pain Point Today | Value Delivered by Asha |
| :--- | :--- | :--- |
| **Patient / Caregiver** (Voice & WhatsApp, EN / HI / Hinglish) | Long hold times, confusing IVR trees, repeated details across calls, forgotten fasting prep causing cancelled scans. | Natural bilingual/Hinglish voice call with instant interruption handling, guided registration, verified booking, and automatic WhatsApp prep checklists synced to the same journey. |
| **Front-Desk & Triage Nurse Team** | Interrupted by repetitive FAQ calls, missing context on transferred calls, manual no-show follow-ups. | Real-time Supervisor Command Center with live transcripts, PII-masked patient context, structured escalation briefs (summary, urgency, triggers), and one-click Claim/Resolve controls. |
| **Hospital Operations Administrator** | High OPD no-show rates, uneven queue bottlenecks, zero audit visibility on call safety/latency. | Workflow analytics tracking journey completion, department queue wait times, no-show risk watchlists, proactive outreach triggers, and immutable audit trails. |

---

## 3. End-to-End Patient-Journey Workflow
1. **Inbound Call / Proactive Outreach**: Patient calls in (or receives an automated no-show recovery / prep reminder call).
2. **Safety & Intent Triage (<15 ms)**: Deterministic safety layer screens every utterance for cardiac, respiratory, neurological, bleeding, obstetric, or self-harm red flags—and blocks diagnosis/medication advice or unauthorized PII requests.
3. **Verification or Guided Registration**: Returning patients verify via Phone + DOB before accessing bookings, billing, or reports; new patients are registered step-by-step.
4. **Structured Pre-Visit Intake & Slot Orchestration**: Captures department/visit reason, handles mid-call topic switches without losing context, checks live doctor availability, and locks slots atomically.
5. **Confirmations & Preparation**: Sends grounded procedure prep instructions (e.g., 10–12h fasting for Lipid Profile, 6–8h for Abdominal USG, MRI metal safety) over Voice + WhatsApp.
6. **In-Hospital Coordination & Post-Visit Follow-Up**: Walk-in arrival check-in issues queue tokens and live wait estimates; verified callers check report/billing status; missed visits trigger proactive recovery outreach.
7. **Safe Human Handoff**: Any critical/urgent symptom, caller distress, repeated confusion, or explicit staff request generates a structured escalation ticket with masked context on the Supervisor Dashboard.

---

## 4. Deployment Model & Path to Production

### Phase 1 — Pilot & Shadow Mode (Weeks 1–4)
- **Topology**: Containerized FastAPI + WebSocket orchestrator deployed inside the hospital's VPC / on-prem cluster alongside PostgreSQL (upgraded from SQLite WAL) and Redis pub/sub for horizontal WebSocket fan-out.
- **Telephony Integration**: SIP/PRI trunk or Exotel/Twilio Voice Media Streams bridged via WebSocket to streaming ASR/TTS (e.g., Sarvam/Deepgram `en-IN` & `hi-IN` models for production Indian-accent telephony).
- **Governance**: 100% live supervision on the Supervisor Command Center; daily review of escalated tickets and ungrounded KB queries to expand approved hospital FAQs.

### Phase 2 — Controlled Production (Weeks 5–10)
- **EHR / HMS Adapters**: Replace mock tool layer with HL7 FHIR R4 / hospital HMS REST adapters (`Patient`, `Appointment`, `Slot`, `DiagnosticReport`) behind the existing circuit-breaker & fault-fallback boundary.
- **WhatsApp Business API**: Connect official Meta / BSP webhook to `/api/journeys/{id}/turn` (`channel="whatsapp"`) using the same persistent journey state.
- **Compliance & DPDP Act Readiness**:
  - Data minimization & field-level PII masking in logs, dashboards, and analytics.
  - Explicit patient consent recording at registration and verification gating before record access.
  - Zero training on patient audio/transcripts; immutable audit log retention for clinical safety review.

### Phase 3 — Full Hospital Network Scale (Months 3+)
- Proactive outbound campaigns for high no-show risk clinics, post-discharge follow-ups, and diagnostic prep verification.
- Additional regional languages (Kannada, Tamil, Marathi, Bengali, Telugu) plugged into the same deterministic safety + FSM core.
