// Role-stage definitions for all 4 roles — data driving the stepper & diagrams
import type { Stage } from '../components/StageDetail'
import type { FlowNode, FlowEdge } from '../components/FlowDiagram'
import type { Role } from '../components/RoleHeader'

export interface RoleStageSet {
  stages: Stage[]
  nodes: FlowNode[]
  edges: FlowEdge[]
  layout: { id: string; x: number; y: number }[]
}

const W = 170, H = 72, GAP = 24

export const ROLE_STAGES: Record<Role, RoleStageSet> = {
  // ── PATIENT ──────────────────────────────────────────────────────────
  patient: {
    stages: [
      { index: 1, label: 'Call & Intent', type: 'Decision / Gate',
        interface: 'Voice (EN / HI / Hinglish)',
        systemAction: 'ASR transcription and intent classifier routes caller to Admin, Logistical, or Urgent path.',
        handoffBoundary: 'Parallel red-flag screen runs continuously; urgent symptoms bypass intake immediately.' },
      { index: 2, label: 'Verify / Register', type: 'Standard Step',
        interface: 'IVR + UHID lookup',
        systemAction: 'Validates phone number against UHID; creates or returns existing patient record.',
        handoffBoundary: 'Unmatched callers offered new registration or manual front-desk transfer.' },
      { index: 3, label: 'Pre-Visit Intake', type: 'Standard Step',
        interface: 'Voice questionnaire',
        systemAction: 'Zero-diagnosis symptom collection; slots stored in encrypted intake JSON.',
        handoffBoundary: 'Slot lock triggered; doctor notified when intake complete.' },
      { index: 4, label: 'Orchestrate & Prep', type: 'Decision / Gate',
        interface: 'AI Orchestrator',
        systemAction: '409-fallback retry logic + RAG-guided pre-visit protocol retrieval.',
        handoffBoundary: 'RAG citation always shown; AI cannot override protocol.' },
      { index: 5, label: 'In-Hospital & Follow-Up', type: 'Standard Step',
        interface: 'OPD console + WhatsApp',
        systemAction: 'Pushes OPD queue position, discharge summary, follow-up reminders via WhatsApp.',
        handoffBoundary: 'All WhatsApp messages require patient opt-in and are logged in audit trail.' },
      { index: 6, label: 'Global Safety Interrupt', type: 'Escalation',
        interface: 'Sub-1s Safety Gate',
        systemAction: 'Detects red-flag symptoms or caller distress at any node; freezes automation immediately.',
        handoffBoundary: 'Warm transfer to Triage Nurse or Front-Desk with full context brief.' },
    ],
    nodes: [
      { id: 'ci', label: 'Call & Intent', sublabel: 'EN / HI / Hinglish', type: 'decision', active: true },
      { id: 'vr', label: 'Verify / Register', sublabel: 'Phone / UHID', type: 'standard' },
      { id: 'pi', label: 'Pre-Visit Intake', sublabel: 'Zero diagnosis', type: 'standard', muted: true },
      { id: 'gs', label: 'Global Safety Interrupt', sublabel: 'Freeze & transfer', type: 'escalation' },
      { id: 'ih', label: 'In-Hospital & Follow-Up', sublabel: 'OPD queue & reports', type: 'standard', muted: true },
      { id: 'op', label: 'Orchestrate & Prep', sublabel: '409 fallback + RAG', type: 'standard', muted: true },
    ],
    edges: [
      { from: 'ci', to: 'vr', dashed: true },
      { from: 'vr', to: 'pi', dashed: true },
      { from: 'ci', to: 'gs', dashed: true },
      { from: 'pi', to: 'op', dashed: true },
      { from: 'op', to: 'ih', dashed: true, dir: 'back' },
    ],
    layout: [
      { id: 'ci', x: 20,         y: 30 },
      { id: 'vr', x: 20 + W + GAP, y: 30 },
      { id: 'pi', x: 20 + (W + GAP) * 2, y: 30 },
      { id: 'gs', x: 20,         y: 30 + H + GAP + 30 },
      { id: 'ih', x: 20 + W + GAP, y: 30 + H + GAP + 30 },
      { id: 'op', x: 20 + (W + GAP) * 2, y: 30 + H + GAP + 30 },
    ],
  },

  // ── FRONT-DESK ───────────────────────────────────────────────────────
  frontdesk: {
    stages: [
      { index: 1, label: 'Live Call Roster', type: 'Standard Step',
        interface: 'Operations Console',
        systemAction: 'Monitors active voice calls, language tags, current state node, and real-time latency.',
        handoffBoundary: 'Read-only observation until an alert fires or staff manually intervenes.' },
      { index: 2, label: 'Tool & RAG Inspector', type: 'Decision / Gate',
        interface: 'Tool call log + citations',
        systemAction: 'Displays all API calls made by the AI agent with request/response payloads and RAG citations.',
        handoffBoundary: 'Staff can flag a tool result for review; flags logged to audit trail.' },
      { index: 3, label: 'Escalation Alert', type: 'Escalation',
        interface: 'Alert panel with urgency badge',
        systemAction: 'Surfaces CRITICAL/URGENT escalations with patient context and reason code.',
        handoffBoundary: 'Claim button reserves the call; unclaimed alerts escalate to supervisor after 90s.' },
      { index: 4, label: 'Review Handoff Brief', type: 'Standard Step',
        interface: 'PII-masked summary panel',
        systemAction: 'Shows AI-generated context brief: chief complaint, intake answers, slot details, risk flags.',
        handoffBoundary: 'Staff must acknowledge brief before joining call — creates immutable audit entry.' },
      { index: 5, label: 'Join Call & Resolve', type: 'Standard Step',
        interface: 'Live call interface + audit log',
        systemAction: 'Staff enters name and resolution notes; system logs acceptance timestamp.',
        handoffBoundary: 'Audit entry frozen; AI automation paused for duration of live handoff.' },
    ],
    nodes: [
      { id: 'lr', label: 'Live Call Roster', sublabel: 'State & latency', type: 'standard', active: true },
      { id: 'tr', label: 'Tool & RAG Inspector', sublabel: 'APIs & citations', type: 'decision' },
      { id: 'ea', label: 'Escalation Alert', sublabel: 'Med / High priority', type: 'escalation' },
      { id: 'rh', label: 'Review Handoff Brief', sublabel: 'Masked PII summary', type: 'standard', muted: true },
      { id: 'jc', label: 'Join Call & Resolve', sublabel: 'Accept & audit log', type: 'standard', muted: true },
    ],
    edges: [
      { from: 'lr', to: 'tr', dashed: true },
      { from: 'tr', to: 'ea', dashed: true },
      { from: 'ea', to: 'rh', dashed: true },
      { from: 'rh', to: 'jc', dashed: true, dir: 'back' },
    ],
    layout: [
      { id: 'lr', x: 20, y: 20 },
      { id: 'tr', x: 20 + W + GAP, y: 20 },
      { id: 'ea', x: 20 + (W + GAP) * 2, y: 20 },
      { id: 'rh', x: 20 + (W + GAP) * 2, y: 20 + H + GAP + 20 },
      { id: 'jc', x: 20 + W + GAP, y: 20 + H + GAP + 20 },
    ],
  },

  // ── TRIAGE ───────────────────────────────────────────────────────────
  triage: {
    stages: [
      { index: 1, label: 'Critical Alert Trigger', type: 'Escalation',
        interface: 'Clinical Safety Interrupt',
        systemAction: 'Sub-1s safety gate fires on chest pain, bleeding, breathing difficulty, or clinical trap.',
        handoffBoundary: 'Immediately halts AI speech and reserves priority clinical voice bridge.' },
      { index: 2, label: 'Inspect Triage Brief', type: 'Decision / Gate',
        interface: 'Verbatim transcript + UHID',
        systemAction: 'Full verbatim of last 60s plus structured intake answers and detected red-flag phrases.',
        handoffBoundary: 'Brief must be opened before call takeover — logged as acknowledgement.' },
      { index: 3, label: 'Warm Call Takeover', type: 'Standard Step',
        interface: 'Live call with zero repetition',
        systemAction: 'Nurse joins without patient repeating details; AI reads out brief summary automatically.',
        handoffBoundary: 'AI automation fully suspended until nurse explicitly releases.' },
      { index: 4, label: 'Clinical Triage & Routing', type: 'Decision / Gate',
        interface: 'ER or urgent OPD routing',
        systemAction: 'Nurse selects disposition: ER transfer, urgent OPD slot, or reassurance + follow-up.',
        handoffBoundary: 'Disposition triggers downstream slot reservation and department alert.' },
      { index: 5, label: 'Log Disposition', type: 'Standard Step',
        interface: 'Audited closure form',
        systemAction: 'Nurse records disposition reason, severity grade, and estimated arrival time.',
        handoffBoundary: 'Immutable audit entry created; journey FSM transitions to closed.' },
    ],
    nodes: [
      { id: 'ca', label: 'Critical Alert Trigger', sublabel: 'Sub-1s safety gate', type: 'escalation', active: true },
      { id: 'it', label: 'Inspect Triage Brief', sublabel: 'Verbatim & UHID', type: 'decision' },
      { id: 'wt', label: 'Warm Call Takeover', sublabel: 'Zero repetition', type: 'standard', muted: true },
      { id: 'ct', label: 'Clinical Triage & Routing', sublabel: 'ER or urgent OPD', type: 'decision', muted: true },
      { id: 'ld', label: 'Log Disposition', sublabel: 'Audited closure', type: 'standard', muted: true },
    ],
    edges: [
      { from: 'ca', to: 'it', dashed: true },
      { from: 'it', to: 'wt', dashed: true },
      { from: 'wt', to: 'ct', dashed: true },
      { from: 'ct', to: 'ld', dashed: true, dir: 'back' },
    ],
    layout: [
      { id: 'ca', x: 20, y: 20 },
      { id: 'it', x: 20 + W + GAP, y: 20 },
      { id: 'wt', x: 20 + (W + GAP) * 2, y: 20 },
      { id: 'ct', x: 20 + (W + GAP) * 2, y: 20 + H + GAP + 20 },
      { id: 'ld', x: 20 + W + GAP, y: 20 + H + GAP + 20 },
    ],
  },

  // ── ADMINISTRATOR ─────────────────────────────────────────────────────
  admin: {
    stages: [
      { index: 1, label: 'Approve Knowledge Base', type: 'Standard Step',
        interface: 'KB Governance Portal',
        systemAction: 'Publishes vetted policies, doctor rosters, prep guides, and multilingual FAQs.',
        handoffBoundary: 'Unapproved drafts are blocked from RAG indexing and live voice retrieval.' },
      { index: 2, label: 'Configure Guardrails', type: 'Decision / Gate',
        interface: 'PII boundary settings',
        systemAction: 'Sets field-level masking rules, topic off-limits list, and latency budget thresholds.',
        handoffBoundary: 'Changes require admin re-auth; all mutations logged to compliance audit.' },
      { index: 3, label: 'Run 50-Scenario Eval', type: 'Decision / Gate',
        interface: 'Eval suite dashboard',
        systemAction: 'Executes all 55 scenarios across recall accuracy, latency, and safety gate tests.',
        handoffBoundary: 'Must pass 100% before any KB or guardrail change is promoted to production.' },
      { index: 4, label: 'Analyze Ops Metrics', type: 'Standard Step',
        interface: 'Analytics dashboard',
        systemAction: 'Views real-time KPIs, department queue bottlenecks, and no-show risk table.',
        handoffBoundary: 'All PII in analytics is masked; raw data requires separate data-access request.' },
      { index: 5, label: 'Launch Proactive Outreach', type: 'Standard Step',
        interface: 'Outreach campaign manager',
        systemAction: 'Schedules automated WhatsApp/IVR no-show recovery and appointment reminder campaigns.',
        handoffBoundary: 'Patient opt-out respected; campaign paused on safety interrupt.' },
    ],
    nodes: [
      { id: 'ak', label: 'Approve Knowledge Base', sublabel: 'Policies & rosters', type: 'standard', active: true },
      { id: 'cg', label: 'Configure Guardrails', sublabel: 'PII & boundaries', type: 'decision' },
      { id: 'rs', label: 'Run 50-Scenario Eval', sublabel: 'Recall & latency', type: 'decision', muted: true },
      { id: 'am', label: 'Analyze Ops Metrics', sublabel: 'Queues & staffing', type: 'standard', muted: true },
      { id: 'lp', label: 'Launch Proactive Outreach', sublabel: 'Reminders & recovery', type: 'standard', muted: true },
    ],
    edges: [
      { from: 'ak', to: 'cg', dashed: true },
      { from: 'cg', to: 'rs', dashed: true },
      { from: 'rs', to: 'am', dashed: true },
      { from: 'am', to: 'lp', dashed: true, dir: 'back' },
    ],
    layout: [
      { id: 'ak', x: 20, y: 20 },
      { id: 'cg', x: 20 + W + GAP, y: 20 },
      { id: 'rs', x: 20 + (W + GAP) * 2, y: 20 },
      { id: 'am', x: 20 + (W + GAP) * 2, y: 20 + H + GAP + 20 },
      { id: 'lp', x: 20 + W + GAP, y: 20 + H + GAP + 20 },
    ],
  },
}
