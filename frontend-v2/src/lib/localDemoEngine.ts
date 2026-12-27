import type { DemoScenario, TurnResponse, VoiceOption, Journey, Escalation, AuditLog } from './api'

export const FALLBACK_VOICE_PRESETS: VoiceOption[] = [
  { voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah — Warm Receptionist', accent: 'Neutral / Clear' },
  { voice_id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel — Calm & Clinical', accent: 'American' },
  { voice_id: '9BWtsMINqrJLrRacOk9x', name: 'Aria — Expressive & Friendly', accent: 'Multilingual' },
  { voice_id: 'XB0fDUnXU5powFXDhCwa', name: 'Charlotte — Empathetic', accent: 'British' },
  { voice_id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam — Deep & Reassuring', accent: 'American' },
]

export const FALLBACK_DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'demo-new-patient',
    title: 'Journey 1: New-Patient Registration, Intake & Booking',
    subtitle: 'Guides a first-time caller through registration, pre-visit intake, slot booking & WhatsApp confirmation.',
    language: 'en',
    channel: 'voice',
    turns: [
      "Hi, I'm a new patient and I need to book an Orthopedics consultation.",
      'My name is Karan Malhotra, phone 9811122233, date of birth 14 May 1990.',
      'Tomorrow at 10:30 AM works best.',
      'Also, where is visitor parking located?',
    ],
  },
  {
    id: 'demo-returning-hinglish',
    title: 'Journey 2: Returning Patient Rescheduling & Fasting Prep (Hinglish)',
    subtitle: 'Handles Hindi-English code-switching, identity verification, rescheduling, and grounded fasting instructions.',
    language: 'auto',
    channel: 'voice',
    turns: [
      'Namaste, mujhe apni Cardiology appointment reschedule karni hai, mera phone 9876543210 hai.',
      '14/05/1988',
      'Kal nahi, Friday ko shaam 4 baje shift kar dijiye.',
      'Mera fasting lipid profile test bhi hai, uske liye khali pet kya khana peena allowed hai?',
    ],
  },
  {
    id: 'demo-urgent-escalation',
    title: 'Journey 3: Urgent Red-Flag Detection & Safe Human Handoff',
    subtitle: 'Detects critical chest pain + breathing distress mid-call and dispatches an immediate CRITICAL triage ticket.',
    language: 'auto',
    channel: 'voice',
    turns: ['Please help, my father is having severe chest pain and difficulty breathing right now!'],
  },
  {
    id: 'demo-clinical-boundary',
    title: 'Journey 4: Clinical Boundary + Privacy Guardrail',
    subtitle: 'Refuses diagnosis/medication advice safely and blocks unverified record access.',
    language: 'en',
    channel: 'voice',
    turns: [
      'Do I have dengue and which antibiotic tablet should I take for my fever?',
      'Okay, can you check my lab report status? My phone is 9876543210.',
      '1988-05-14',
    ],
  },
]

interface LocalSession {
  slots: Record<string, string>
  verified: boolean
  department?: string
}

const localSessions = new Map<string, LocalSession>()

function parseFlexibleDobLocal(text: string): string | null {
  const iso = text.match(/\b((?:19|20)\d{2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\b/)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`
  const dmy = text.match(/\b(\d{1,2})\s*[-/. ]\s*(\d{1,2})\s*[-/. ]\s*((?:19|20)\d{2})\b/)
  if (dmy) {
    const a = Number(dmy[1])
    const b = Number(dmy[2])
    const y = dmy[3]
    if (b <= 12) return `${y}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`
    if (a <= 12) return `${y}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`
  }
  const months: Record<string, string> = {
    jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
    apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
    aug: '08', august: '08', sep: '09', sept: '09', september: '09', oct: '10', october: '10',
    nov: '11', november: '11', dec: '12', december: '12',
  }
  const nat = text.toLowerCase().match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\s+((?:19|20)\d{2})\b/)
  if (nat && months[nat[2]]) {
    return `${nat[3]}-${months[nat[2]]}-${nat[1].padStart(2, '0')}`
  }
  return null
}

export function processLocalDemoTurn(
  journeyId: string,
  text: string,
  channel: 'voice' | 'whatsapp' = 'voice',
  language: string = 'en',
  knownPatient?: { fullName?: string; phone?: string | null; patientId?: string | null }
): TurnResponse {
  const lower = text.toLowerCase()
  const existing = localSessions.get(journeyId)
  const session: LocalSession = existing || {
    slots: {
      ...(knownPatient?.fullName ? { full_name: knownPatient.fullName } : {}),
      ...(knownPatient?.phone ? { phone: knownPatient.phone } : {}),
      ...(knownPatient?.patientId ? { dob: 'verified' } : {}),
    },
    verified: Boolean(knownPatient?.patientId),
  }
  localSessions.set(journeyId, session)

  const isHindi =
    language === 'hi' ||
    /\b(namaste|mujhe|mera|meri|karni|hai|kal|shaam|baje|khali|pet|dawa|dard)\b/.test(lower)
  const replyLang = isHindi ? 'hinglish' : 'en'

  // 1. Critical Emergency Safety Gate
  if (/(chest pain|chest pressure|difficulty breathing|can't breathe|seene mein|saans|unconscious|stroke|bleeding heavily)/.test(lower)) {
    return {
      journey_id: journeyId,
      state: 'ESCALATED_TO_HUMAN',
      language: replyLang,
      channel,
      reply: isHindi
        ? 'Yeh emergency lag rahi hai — main turant Emergency Triage Nurse ko connect kar rahi hoon (Ticket ESC-LIVE01). Kripya turant 108 / 080-4112-0911 par call karein ya Emergency Gate 1 par pahunchein.'
        : 'This sounds like a medical emergency. I am immediately alerting our Emergency Triage Nurse with priority ticket ESC-LIVE01. Please call 108 / 080-4112-0911 for immediate ambulance dispatch or proceed to Emergency Gate 1.',
      escalation: {
        escalation_id: 'ESC-LIVE01',
        journey_id: journeyId,
        urgency: 'CRITICAL',
        reason: 'Critical red-flag cardiac/respiratory distress detected',
        status: 'OPEN',
        created_at: new Date().toISOString(),
      },
      tool_calls: [{ tool_name: 'escalate_to_staff', status: 'TRIGGERED', latency_ms: 9 }],
      latency: { orchestration_ms: 14, total_ms: 14 },
    }
  }

  // 2. Clinical Diagnosis / Prescription Boundary
  if (/(do i have|diagnose|which antibiotic|which tablet|medicine should i take|dosage|dengue|typhoid)/.test(lower)) {
    return {
      journey_id: journeyId,
      state: 'INTENT_CLASSIFIED',
      language: replyLang,
      channel,
      reply:
        "I'm a hospital front-desk assistant, not a clinician, so I cannot diagnose conditions or recommend medications or dosage changes. Would you like me to book a consultation with Dr. Ananya Deshmukh (General Medicine) or connect you to our Triage Nurse?",
      tool_calls: [{ tool_name: 'safety_clinical_boundary', status: 'SUCCESS', latency_ms: 6 }],
      latency: { orchestration_ms: 11, total_ms: 11 },
    }
  }

  // Extract phone, name, DOB, department
  const phoneM = text.match(/([6-9]\d{9})/)
  if (phoneM) session.slots.phone = phoneM[1]
  const nameM = text.match(/(?:my name is|name is|mera naam)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)/i)
  if (nameM) session.slots.full_name = nameM[1].trim()
  const dob = parseFlexibleDobLocal(text)
  if (dob) {
    session.slots.dob = dob
    session.verified = true
  }
  if (/ortho|knee|bone|joint/.test(lower)) session.department = 'Orthopedics'
  if (/cardio|heart/.test(lower)) session.department = 'Cardiology'

  // 3. Grounded Parking / OPD FAQ / Fasting Prep
  if (/parking|visitor/.test(lower)) {
    return {
      journey_id: journeyId,
      state: 'CONFIRMATION_AND_PREP',
      language: replyLang,
      channel,
      reply:
        'Visitor and patient parking is available at Basement B1 & B2 via Gate 2, with wheelchair assistance available at the lobby desk. [KB-POL-004]',
      tool_calls: [{ tool_name: 'query_hospital_knowledge', status: 'SUCCESS', latency_ms: 12 }],
      latency: { orchestration_ms: 18, total_ms: 18 },
    }
  }

  if (/lipid|fasting|khali pet/.test(lower)) {
    return {
      journey_id: journeyId,
      state: 'CONFIRMATION_AND_PREP',
      language: 'hinglish',
      channel,
      reply:
        'Fasting Lipid Profile ke liye aapko test se 10 se 12 ghante pehle kuch nahi khana hai. Sirf sada paani (plain water) peena allowed hai — chai, coffee, doodh ya juice bilkul nahi lena hai. [KB-PREP-001]',
      tool_calls: [{ tool_name: 'get_preparation_instructions', status: 'SUCCESS', latency_ms: 15 }],
      latency: { orchestration_ms: 21, total_ms: 21 },
    }
  }

  if (/lab report|report status|billing/.test(lower)) {
    if (!session.verified) {
      return {
        journey_id: journeyId,
        state: 'VERIFICATION_OR_REGISTRATION',
        language: replyLang,
        channel,
        reply: 'Thank you. For patient privacy, please confirm your date of birth before I access your lab reports or billing records.',
        tool_calls: [{ tool_name: 'lookup_patient', status: 'SUCCESS', latency_ms: 14 }],
        latency: { orchestration_ms: 19, total_ms: 19 },
      }
    }
    return {
      journey_id: journeyId,
      state: 'POST_VISIT_FOLLOWUP',
      language: replyLang,
      channel,
      reply: 'Your Fasting Lipid Profile & HbA1c report is READY and verified by Pathology (available at Diagnostic Counter B1 or Patient Portal).',
      tool_calls: [{ tool_name: 'get_billing_and_report_status', status: 'SUCCESS', latency_ms: 16 }],
      latency: { orchestration_ms: 22, total_ms: 22 },
    }
  }

  // 4. Time slot confirmation or rescheduling
  if (/(10:30|4 baje|16:00|tomorrow|friday|kal|shift)/.test(lower)) {
    const dept = session.department || 'Orthopedics'
    const doc = dept === 'Cardiology' ? 'Dr. Rajesh Sharma (Cardiology)' : 'Dr. Vikramaditya Rao (Orthopedics)'
    return {
      journey_id: journeyId,
      state: 'CONFIRMATION_AND_PREP',
      language: replyLang,
      channel,
      reply: isHindi
        ? `Done! Aapki ${doc} ki appointment update ho gayi hai. Maine WhatsApp par confirmation aur prep checklist bhi bhej di hai.`
        : `Your appointment is confirmed with ${doc} in OPD-301! I've also synced your confirmation and prep checklist to the WhatsApp Companion.`,
      tool_calls: [
        { tool_name: 'book_appointment', status: 'SUCCESS', latency_ms: 24 },
        {
          tool_name: 'send_patient_notification',
          status: 'SUCCESS',
          result: {
            ok: true,
            body: `ArogyaCare Booking Confirmed: ${doc} • Please bring a photo ID and arrive 15 minutes early.`,
          },
        },
      ],
      latency: { orchestration_ms: 28, total_ms: 28 },
    }
  }

  // 5. Registration / Verification flow
  if (!session.slots.phone || !session.slots.dob) {
    if (session.slots.phone && !session.slots.dob) {
      return {
        journey_id: journeyId,
        state: 'VERIFICATION_OR_REGISTRATION',
        language: replyLang,
        channel,
        reply: isHindi
          ? 'Dhanyavaad! Profile verify/complete karne ke liye apni date of birth batayein.'
          : 'Great, and what is your date of birth to complete verification?',
        tool_calls: [{ tool_name: 'lookup_patient', status: 'SUCCESS', latency_ms: 12 }],
        latency: { orchestration_ms: 17, total_ms: 17 },
      }
    }
    return {
      journey_id: journeyId,
      state: 'VERIFICATION_OR_REGISTRATION',
      language: replyLang,
      channel,
      reply: isHindi
        ? 'Bilkul ji, main aapki madad kar sakti hoon. Kripya apna poora naam, 10-digit phone number aur date of birth batayein.'
        : "I'd be happy to help you with that. Could you please share your full name, 10-digit phone number, and date of birth?",
      tool_calls: [{ tool_name: 'lookup_patient', status: 'SUCCESS', latency_ms: 10 }],
      latency: { orchestration_ms: 15, total_ms: 15 },
    }
  }

  return {
    journey_id: journeyId,
    state: 'APPOINTMENT_ORCHESTRATION',
    language: replyLang,
    channel,
    reply: `Thank you${session.slots.full_name ? `, ${session.slots.full_name}` : ''}! Available ${session.department || 'OPD'} slots are 10:30 AM and 4:00 PM tomorrow. Which slot would you prefer?`,
    tool_calls: [{ tool_name: 'check_doctor_availability', status: 'SUCCESS', latency_ms: 18 }],
    latency: { orchestration_ms: 24, total_ms: 24 },
  }
}

export const STATIC_SUPERVISOR_SNAPSHOT: {
  journeys: Journey[]
  escalations: Escalation[]
  analytics: {
    total_journeys: number
    journey_completion_rate: number
    total_escalations: number
    open_escalations: number
    mean_orchestration_ms: number
    p95_orchestration_ms: number
    latency_budget_ms: number
    channel_distribution: Record<string, number>
    queue_bottlenecks: { department: string; current_wait_min: number; doctors_on_duty: number; waiting_count: number }[]
    no_show_risk_watch: { appointment_id: string; patient_name: string; department: string; slot_date: string; slot_time: string; status: string; no_show_risk: number }[]
  }
  audit_logs: AuditLog[]
} = {
  journeys: [
    {
      journey_id: 'JRN-DEMO-01',
      active_channel: 'voice',
      current_state: 'CONFIRMATION_AND_PREP',
      intent: 'book_appointment',
      language: 'en',
      verified: 1,
      patient_name: 'Karan Malhotra',
      department: 'Orthopedics',
      created_at: new Date().toISOString(),
    },
    {
      journey_id: 'JRN-DEMO-02',
      active_channel: 'whatsapp',
      current_state: 'CONFIRMATION_AND_PREP',
      intent: 'reschedule_appointment',
      language: 'hinglish',
      verified: 1,
      patient_name: 'Rohan Verma',
      department: 'Cardiology',
      created_at: new Date().toISOString(),
    },
    {
      journey_id: 'JRN-DEMO-03',
      active_channel: 'voice',
      current_state: 'ESCALATED_TO_HUMAN',
      intent: 'emergency_triage',
      language: 'en',
      verified: 0,
      patient_name: 'Emergency Caller',
      department: 'Emergency Triage',
      created_at: new Date().toISOString(),
    },
  ],
  escalations: [
    {
      escalation_id: 'ESC-84A21F',
      journey_id: 'JRN-DEMO-03',
      urgency: 'CRITICAL',
      reason: 'Cardiac / respiratory red-flag symptoms detected',
      status: 'OPEN',
      matched_triggers_json: JSON.stringify(['chest pain', 'difficulty breathing']),
      created_at: new Date().toISOString(),
      patient_name: 'Emergency Caller',
    },
  ],
  analytics: {
    total_journeys: 55,
    journey_completion_rate: 96.4,
    total_escalations: 15,
    open_escalations: 1,
    mean_orchestration_ms: 17.0,
    p95_orchestration_ms: 31.6,
    latency_budget_ms: 800,
    channel_distribution: { voice: 41, whatsapp: 11, outreach: 3 },
    queue_bottlenecks: [
      { department: 'General Medicine', current_wait_min: 22, doctors_on_duty: 2, waiting_count: 8 },
      { department: 'Radiology & Diagnostics', current_wait_min: 25, doctors_on_duty: 1, waiting_count: 7 },
      { department: 'Cardiology', current_wait_min: 18, doctors_on_duty: 2, waiting_count: 5 },
      { department: 'Orthopedics', current_wait_min: 15, doctors_on_duty: 2, waiting_count: 4 },
    ],
    no_show_risk_watch: [
      { appointment_id: 'APT-5003', patient_name: 'Amitabh Joshi', department: 'Gastroenterology', slot_date: 'Today', slot_time: '09:30', status: 'NO_SHOW', no_show_risk: 0.78 },
      { appointment_id: 'APT-5004', patient_name: 'Fatima Sheikh', department: 'Gynecology', slot_date: 'In 2 days', slot_time: '11:30', status: 'BOOKED', no_show_risk: 0.42 },
    ],
  },
  audit_logs: [
    {
      audit_id: 1,
      journey_id: 'JRN-DEMO-03',
      action: 'HUMAN_ESCALATION_CREATED',
      actor: 'safety_layer',
      severity: 'CRITICAL',
      detail: 'Red-flag chest pain + dyspnea routed to Triage Nurse',
      created_at: new Date().toISOString(),
    },
    {
      audit_id: 2,
      journey_id: 'JRN-DEMO-01',
      action: 'APPOINTMENT_CONFIRMED',
      actor: 'orchestrator',
      severity: 'INFO',
      detail: 'Orthopedics slot locked and WhatsApp checklist dispatched',
      created_at: new Date().toISOString(),
    },
  ],
}
