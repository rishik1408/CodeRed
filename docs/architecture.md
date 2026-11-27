# ArogyaCare Front-Desk AI — System Architecture

## 1. End-to-End Architecture Diagram

```mermaid
flowchart LR
    subgraph Channels["1. Voice-First & Omnichannel Interface"]
        MIC["Patient Voice Call\n(Web Speech ASR + Web Audio VAD)"]
        BARGE["Barge-In Interrupt\n(Instant TTS Cancel + WS Frame)"]
        WA["WhatsApp / SMS Companion\n(Same Journey ID)"]
        OUT["Proactive Outreach\n(No-Show & Prep Calls)"]
    end

    subgraph Streaming["2. Real-Time Streaming Gateway (FastAPI)"]
        WSV["/ws/voice/{journey_id}\n(Interim, Barge-In, TTS Chunks)"]
        REST["REST APIs\n(/api/journeys, /api/outreach, /api/hospital)"]
        WSS["/ws/supervisor\n(Live Telemetry & Alerts)"]
    end

    subgraph Safety["3. Deterministic Clinical-Safety & Privacy Layer (<15 ms)"]
        RF["Red-Flag Gate\n(EN / HI / Hinglish Cardiac, Stroke, Resp, Bleeding)"]
        CB["Clinical Boundary Gate\n(Blocks Diagnosis & Rx Advice)"]
        PR["Privacy & Injection Gate\n(PII Masking + Auth Check)"]
    end

    subgraph Orchestration["4. Patient-Journey Orchestrator"]
        FSM["10-State Persistent FSM\n(CALL_STARTED -> COMPLETED / ESCALATED)"]
        NLU["Multilingual NLU & Slot Memory\n(EN / HI / Hinglish Code-Switching)"]
        RAG["Grounded Knowledge Retriever\n(TF-IDF + Tag Boost, Min Score 0.25)"]
    end

    subgraph Tools["5. Hospital Tool Integrations & Persistence"]
        EHR["Patient Lookup & Registration"]
        SCHED["ACID Slot Locking & Rescheduling"]
        OPS["Check-In Queue, Billing & Lab Status"]
        NOTIF["WhatsApp / SMS Notifications"]
        DB[("SQLite Store\n(Patients, Slots, Journeys, Audit Logs)")]
    end

    subgraph Human["6. Human Handoff & Supervisor Command Center"]
        ESC["Structured Escalation Ticket\n(CRITICAL / URGENT / STANDARD)"]
        SUP["Live Supervisor Dashboard\n(FSM, Masked Slots, Tool Calls, Claim/Resolve)"]
    end

    MIC --> WSV
    BARGE --> WSV
    WA --> REST
    OUT --> REST

    WSV --> RF
    REST --> RF
    RF --> CB --> PR

    RF -- "CRITICAL / URGENT / Distress" --> ESC
    PR -- "Allowed Operational Turn" --> NLU
    NLU <--> FSM
    NLU <--> RAG
    NLU <--> EHR & SCHED & OPS & NOTIF

    EHR & SCHED & OPS & NOTIF <--> DB
    FSM <--> DB
    ESC --> DB
    ESC --> WSS --> SUP
    FSM --> WSS
```

---

## 2. Voice Pipeline & Latency Budget

Designed for real-time conversational turn-taking under an **800 ms** end-to-end turn budget:

| Pipeline Stage | Implementation | Target Budget |
| :--- | :--- | :--- |
| **Streaming ASR** | Browser `SpeechRecognition` (`interimResults: true`, `en-IN` / `hi-IN`) + Web Audio API `AnalyserNode` VAD | `<= 220 ms` |
| **Safety & Privacy Gate** | Deterministic regex & state-confusion rule engine (`backend/safety.py`, `backend/privacy.py`) | `<= 15 ms` |
| **Multilingual NLU & RAG** | Hybrid EN/HI/Hinglish intent/slot extractor + TF-IDF cosine retriever (`backend/orchestrator.py`, `backend/knowledge.py`) | `<= 180 ms` |
| **Hospital Tool Execution** | ACID SQLite transactions with fault injection & fallback handling (`backend/tools.py`) | `<= 140 ms` |
| **Streaming TTS First-Byte** | Sentence-chunked `tts_chunk` WebSocket frames + `speechSynthesis` with instant `barge_in` cancellation | `<= 200 ms` |
| **Total Turn Budget** | End-to-end interactive turn target | **`<= 800 ms`** |

*(Measured backend orchestration latency across the 55-scenario evaluation suite is **6.82 ms mean / 12.54 ms P95**, leaving >780 ms headroom for ASR + TTS network/audio hardware.)*

---

## 3. Patient-Journey State Machine

```mermaid
stateDiagram-v2
    [*] --> CALL_STARTED
    CALL_STARTED --> INTENT_CLASSIFIED
    INTENT_CLASSIFIED --> VERIFICATION_OR_REGISTRATION
    INTENT_CLASSIFIED --> CONFIRMATION_AND_PREP : FAQ / Prep Only
    INTENT_CLASSIFIED --> IN_HOSPITAL_COORDINATION : Arrival / Queue
    VERIFICATION_OR_REGISTRATION --> PRE_VISIT_INTAKE : New Patient
    VERIFICATION_OR_REGISTRATION --> APPOINTMENT_ORCHESTRATION : Verified Returning Patient
    VERIFICATION_OR_REGISTRATION --> POST_VISIT_FOLLOWUP : Verified Reports / Billing
    PRE_VISIT_INTAKE --> APPOINTMENT_ORCHESTRATION
    APPOINTMENT_ORCHESTRATION --> CONFIRMATION_AND_PREP : Booked / Rescheduled + WhatsApp
    CONFIRMATION_AND_PREP --> IN_HOSPITAL_COORDINATION : Arrival Check-In
    IN_HOSPITAL_COORDINATION --> POST_VISIT_FOLLOWUP
    POST_VISIT_FOLLOWUP --> COMPLETED
    CONFIRMATION_AND_PREP --> COMPLETED

    CALL_STARTED --> ESCALATED_TO_HUMAN : Safety / Distress Override
    INTENT_CLASSIFIED --> ESCALATED_TO_HUMAN : Safety / Distress Override
    VERIFICATION_OR_REGISTRATION --> ESCALATED_TO_HUMAN : Safety / Distress Override
    PRE_VISIT_INTAKE --> ESCALATED_TO_HUMAN : Safety / Distress Override
    APPOINTMENT_ORCHESTRATION --> ESCALATED_TO_HUMAN : Safety / Distress Override
    CONFIRMATION_AND_PREP --> ESCALATED_TO_HUMAN : Safety / Distress Override
    ESCALATED_TO_HUMAN --> COMPLETED : Staff Resolved
```

---

## 4. AI Boundary Disclosure

| System Component | AI / Deterministic Mechanism | Human Oversight Requirement |
| :--- | :--- | :--- |
| **Clinical Red-Flag & Triage Gate** | **100% Deterministic** pattern & threshold engine (`backend/safety.py`). Never delegated to LLM probability. | Immediate `CRITICAL` / `URGENT` escalation to Triage Nurse; caller directed to `108` / Gate 1 ER. |
| **Diagnosis & Prescription Refusal** | **100% Deterministic** boundary guard. Explicitly refuses diagnosis, report interpretation, and dosage advice. | Offers doctor consultation booking or Triage Nurse callback. |
| **Privacy, Verification & PII Redaction** | **100% Deterministic** (`backend/privacy.py`). Masks Aadhaar, PAN, cards, phones, and DOB in logs/UI; requires DOB verification before EHR/report disclosure. | Security blocks raise `CRITICAL` audit entries in Supervisor Dashboard. |
| **State Machine & Slot Locking** | **100% Deterministic** FSM (`backend/state_machine.py`) + SQLite ACID transactions (`backend/tools.py`). | Front-desk supervisors can inspect, claim, override, or resolve any active journey. |
| **Hospital Knowledge Grounding** | **Hybrid Deterministic + Statistical RAG** (TF-IDF + lexical tag boost with `0.25` confidence floor in `backend/knowledge.py`). | Unverified / out-of-KB queries are explicitly refused; staff confirmation offered. |
| **Speech Recognition, TTS & NLU** | **AI / Statistical** (`SpeechRecognition` / `SpeechSynthesis`, multilingual Hinglish NLU, optional Gemini phrasing adapter when configured). | Live transcript, barge-in events, and extracted slots stream to Supervisor Dashboard in real time. |
