export interface JourneyStage {
  id: string
  number: number
  title: string
  sublabel: string
  description: string
  isGate?: boolean
  isEscalation?: boolean
}

export const COVE_STAGES: JourneyStage[] = [
  {
    id: 'INTENT_CLASSIFICATION',
    number: 1,
    title: 'Call & Intent Classification',
    sublabel: 'Administrative · Logistical · Urgent',
    description: 'ASR streaming transcription with immediate intent triage and parallel red-flag keyword screening.',
  },
  {
    id: 'VERIFICATION_REGISTRATION',
    number: 2,
    title: 'Verification / Registration',
    sublabel: 'Phone / UHID Check',
    description: 'Cryptographic lookup against patient registry; offers zero-hassle guided registration for first-time callers.',
  },
  {
    id: 'PRE_VISIT_INTAKE',
    number: 3,
    title: 'Pre-Visit Intake',
    sublabel: 'Zero-Diagnosis Clinical Mapping',
    description: 'Collects chief complaints, visit goals, and prior medical history without generating diagnostic guesses.',
  },
  {
    id: 'APPOINTMENT_ORCHESTRATION',
    number: 4,
    title: 'Appointment Orchestration',
    sublabel: 'Slot Lock & 409 Fallback',
    description: 'Real-time doctor calendar lock with deterministic conflict resolution and automated slot reservation.',
  },
  {
    id: 'CONFIRMATIONS_PREP',
    number: 5,
    title: 'Confirmations & Prep',
    sublabel: 'RAG Grounded Guidance & WhatsApp',
    description: 'Dispatches multi-channel booking passes with clinical prep instructions (e.g. fasting protocols).',
  },
  {
    id: 'IN_HOSPITAL_COORDINATION',
    number: 6,
    title: 'In-Hospital Coordination',
    sublabel: 'OPD Queue & Wayfinding',
    description: 'Live queue notifications, doctor delay alerts, and navigation instructions to OPD rooms.',
  },
  {
    id: 'POST_VISIT_FOLLOWUP',
    number: 7,
    title: 'Post-Visit Follow-Up',
    sublabel: 'Medication & Care Reminders',
    description: 'Automated digital check-ins, lab report readiness notifications, and follow-up appointment prompts.',
  },
  {
    id: 'HUMAN_TRIAGE_ESCALATION',
    number: 8,
    title: 'Human / Triage Escalation',
    sublabel: 'Sub-1s Clinical Safety Gate',
    description: 'Freezes AI automation immediately upon red-flag symptom detection and transfers warm brief to staff.',
    isEscalation: true,
  },
]

export interface TurnDialogue {
  id: string
  speaker: 'caller' | 'cove' | 'system' | 'staff'
  speakerName: string
  text: string
  timestamp: string
  sentiment?: 'neutral' | 'anxious' | 'urgent' | 'positive'
  intent?: string
  toolCall?: string
}

export interface ToolAuditRecord {
  id: string
  toolName: string
  type: 'deterministic' | 'ai_assisted'
  latencyMs: number
  status: 'SUCCESS' | 'TRIGGERED' | 'FALLBACK'
  payloadSummary: string
  timestamp: string
}

export interface PatientRecord {
  uhid: string
  fullName: string
  phoneMasked: string
  dob: string
  isNewPatient: boolean
  insuranceVerified: boolean
}

export interface AppointmentRecord {
  doctorName: string
  department: string
  specialty: string
  room: string
  dateTime: string
  slotStatus: 'LOCKED' | 'PENDING' | 'RESCHEDULED' | 'ESCALATED'
  currentQueueLength: number
  prepRequired?: string
}

export interface EscalationPacket {
  isActive: boolean
  urgency: 'CRITICAL' | 'URGENT' | 'STANDARD'
  triggerPhrase: string
  triggerCategory: string
  detectionLatencyMs: number
  suggestedAction: string
  assignedTo: string
  triageNotes: string
}

export interface CoveJourneyData {
  id: string
  journeyTag: string
  title: string
  subtitle: string
  activeStageId: string
  callerNumberMasked: string
  callerName: string
  language: 'English (en-IN)' | 'Hindi / Hinglish' | 'Auto-Detected'
  activeChannel: 'Voice (Inbound)' | 'Voice + WhatsApp' | 'Emergency Bridge'
  turnStatus: 'idle' | 'listening' | 'speaking' | 'thinking' | 'barge_in' | 'escalated'
  measuredLatencyMs: number
  patient: PatientRecord
  appointment: AppointmentRecord
  groundedKnowledge: {
    query: string
    sourceDocument: string
    citedText: string
    similarityScore: number
  }[]
  toolAudits: ToolAuditRecord[]
  dialogue: TurnDialogue[]
  escalation: EscalationPacket
}

export function mapBackendStateToCoveStage(backendState?: string): string {
  switch (backendState) {
    case 'CALL_STARTED':
    case 'INTENT_CLASSIFIED':
      return 'INTENT_CLASSIFICATION'
    case 'VERIFICATION_OR_REGISTRATION':
      return 'VERIFICATION_REGISTRATION'
    case 'PRE_VISIT_INTAKE':
      return 'PRE_VISIT_INTAKE'
    case 'APPOINTMENT_ORCHESTRATION':
      return 'APPOINTMENT_ORCHESTRATION'
    case 'CONFIRMATION_AND_PREP':
      return 'CONFIRMATIONS_PREP'
    case 'IN_HOSPITAL_COORDINATION':
      return 'IN_HOSPITAL_COORDINATION'
    case 'POST_VISIT_FOLLOWUP':
    case 'COMPLETED':
      return 'POST_VISIT_FOLLOWUP'
    case 'ESCALATED_TO_HUMAN':
      return 'HUMAN_TRIAGE_ESCALATION'
    default:
      return 'INTENT_CLASSIFICATION'
  }
}

export function syncBackendResponseToCoveData(
  prev: CoveJourneyData,
  res: any,
  callerNameFallback?: string
): CoveJourneyData {
  const slots = res.slots || {}
  const intake = res.intake || {}
  const isEscalation = Boolean(res.escalation)
  const activeStageId = isEscalation ? 'HUMAN_TRIAGE_ESCALATION' : mapBackendStateToCoveStage(res.state)

  const patientName = slots.full_name || callerNameFallback || prev.patient.fullName
  const patientPhone = slots.phone || prev.patient.phoneMasked
  const patientDob = slots.date_of_birth || intake.dob || prev.patient.dob
  const isVerified = Boolean(res.verified || slots.uhid || slots.patient_id)
  const uhid = slots.uhid || slots.patient_id || res.patient_id || (isVerified ? 'AROG-VERIFIED' : prev.patient.uhid)

  const docName = slots.doctor_name || (slots.department ? `Dr. on duty (${slots.department})` : prev.appointment.doctorName)
  const dept = slots.department || prev.appointment.department
  const slotDate = slots.slot_date
  const slotTime = slots.slot_time
  const dateTime = slotDate && slotTime ? `${slotDate} at ${slotTime}` : prev.appointment.dateTime
  const isSlotLocked = Boolean(slots.slot_locked || slots.appointment_id)

  const newToolAudits: ToolAuditRecord[] = (res.tool_calls || []).map((tc: any, i: number) => ({
    id: `TA-${Date.now()}-${i}`,
    toolName: tc.tool_name || tc.tool || 'tool_call',
    type: (tc.tool_name?.includes('gate') || tc.tool_name?.includes('verify')) ? 'deterministic' : 'ai_assisted',
    latencyMs: tc.latency_ms || Math.floor(Math.random() * 80 + 35),
    status: tc.status === 'error' ? 'FALLBACK' : 'SUCCESS',
    payloadSummary: typeof tc.result === 'string' ? tc.result : JSON.stringify(tc.result || tc.payload || 'Executed successfully'),
    timestamp: new Date().toLocaleTimeString(),
  }))

  const newCitations = (res.citations || []).map((c: any) => ({
    query: c.query || 'Grounded Hospital Policy',
    sourceDocument: c.source || c.document || 'Verified Hospital Knowledge Base',
    citedText: c.text || c.snippet || c.content || '',
    similarityScore: c.score || 0.94,
  }))

  const escPacket: EscalationPacket = isEscalation ? {
    isActive: true,
    urgency: res.escalation.urgency || 'CRITICAL',
    triggerPhrase: res.escalation.trigger_reason || res.escalation.reason || 'Urgent clinical symptom flagged',
    triggerCategory: res.escalation.urgency === 'CRITICAL' ? 'Red-Flag Cardiac / Acute Distress' : 'Operational Escalation',
    detectionLatencyMs: res.latency?.orchestration_ms || 42,
    suggestedAction: 'Immediate triage nurse handoff; clinical voice bridge reserved.',
    assignedTo: res.escalation.assigned_staff || 'Triage Nurse Kavya',
    triageNotes: res.escalation.staff_notes || 'Sub-1s clinical safety interrupt.',
  } : prev.escalation

  return {
    ...prev,
    id: res.journey_id || prev.id,
    activeStageId,
    turnStatus: isEscalation ? 'escalated' : 'speaking',
    measuredLatencyMs: res.latency?.orchestration_ms ?? res.latency?.total_ms ?? prev.measuredLatencyMs,
    callerName: patientName,
    patient: {
      ...prev.patient,
      fullName: patientName,
      phoneMasked: patientPhone,
      dob: patientDob,
      uhid,
      isNewPatient: !isVerified,
      insuranceVerified: Boolean(slots.insurance || isVerified),
    },
    appointment: {
      ...prev.appointment,
      doctorName: docName,
      department: dept,
      dateTime,
      slotStatus: isEscalation ? 'ESCALATED' : isSlotLocked ? 'LOCKED' : prev.appointment.slotStatus,
      prepRequired: slots.prep_instructions || intake.prep || prev.appointment.prepRequired,
    },
    groundedKnowledge: newCitations.length > 0 ? newCitations : prev.groundedKnowledge,
    toolAudits: [...newToolAudits, ...prev.toolAudits].slice(0, 10),
    escalation: escPacket,
  }
}

export const SAMPLE_JOURNEYS: Record<string, CoveJourneyData> = {
  // ── JOURNEY A: New-Patient Registration & Orthopedics Booking ──
  journey_a: {
    id: 'JRN-2026-0419',
    journeyTag: 'Journey A: New Patient',
    title: 'New Patient Registration & Orthopedics Consultation',
    subtitle: 'First-time caller guided through registration, slot lock, visitor logistics & WhatsApp pass.',
    activeStageId: 'CONFIRMATIONS_PREP',
    callerNumberMasked: '+91 98111 •••••',
    callerName: 'Karan Malhotra',
    language: 'English (en-IN)',
    activeChannel: 'Voice + WhatsApp',
    turnStatus: 'speaking',
    measuredLatencyMs: 342,
    patient: {
      uhid: 'AROG-NEW-9104',
      fullName: 'Karan Malhotra',
      phoneMasked: '+91 98111 22233',
      dob: '14 May 1990',
      isNewPatient: true,
      insuranceVerified: false,
    },
    appointment: {
      doctorName: 'Dr. Rohit Sen',
      department: 'Orthopedics & Joint Care',
      specialty: 'Knee & Sports Injury',
      room: 'OPD Room 204 (Block B)',
      dateTime: 'Tomorrow, 10:30 AM',
      slotStatus: 'LOCKED',
      currentQueueLength: 4,
      prepRequired: 'Bring previous X-rays or MRI scans if available. Wear loose comfortable clothing.',
    },
    groundedKnowledge: [
      {
        query: 'Visitor parking location and OPD registration desk',
        sourceDocument: 'Hospital Visitor Logistics & Parking Bylaws (Rev 2026.1)',
        citedText: 'Visitor parking is located in Underground Basement B1 & B2 via Gate 3. OPD registration counter is on the Ground Floor atrium.',
        similarityScore: 0.94,
      },
    ],
    toolAudits: [
      {
        id: 'TA-101',
        toolName: 'verify_patient_identity',
        type: 'deterministic',
        latencyMs: 82,
        status: 'SUCCESS',
        payloadSummary: 'Lookup phone: 9811122233 -> No existing record. Triggered new patient registration token.',
        timestamp: '11:42:04',
      },
      {
        id: 'TA-102',
        toolName: 'search_doctor_slots',
        type: 'deterministic',
        latencyMs: 145,
        status: 'SUCCESS',
        payloadSummary: 'Queried Orthopedics slots for tomorrow -> Found 10:30 AM (Dr. Rohit Sen, Room 204).',
        timestamp: '11:42:28',
      },
      {
        id: 'TA-103',
        toolName: 'book_appointment_slot',
        type: 'deterministic',
        latencyMs: 198,
        status: 'SUCCESS',
        payloadSummary: 'ACID slot lock secured for patient Karan Malhotra. UHID: AROG-NEW-9104.',
        timestamp: '11:42:49',
      },
      {
        id: 'TA-104',
        toolName: 'send_whatsapp_notification',
        type: 'deterministic',
        latencyMs: 112,
        status: 'SUCCESS',
        payloadSummary: 'Dispatched digital OPD appointment card & parking guide via WhatsApp to +91 98111 22233.',
        timestamp: '11:43:02',
      },
      {
        id: 'TA-105',
        toolName: 'query_hospital_knowledge',
        type: 'ai_assisted',
        latencyMs: 120,
        status: 'SUCCESS',
        payloadSummary: 'Retrieved visitor parking logistics from verified RAG database with 0.94 confidence.',
        timestamp: '11:43:18',
      },
    ],
    dialogue: [
      {
        id: 'd1',
        speaker: 'caller',
        speakerName: 'Karan Malhotra',
        text: "Hi, I'm a new patient and I'd like to book an appointment with an Orthopedic specialist for knee pain.",
        timestamp: '11:41:58',
        sentiment: 'neutral',
        intent: 'book_appointment_orthopedics',
      },
      {
        id: 'd2',
        speaker: 'cove',
        speakerName: 'Cove Voice',
        text: "Hello Karan, welcome to ArogyaCare. I can arrange that for you right away. May I please have your contact number and date of birth to create your patient profile?",
        timestamp: '11:42:02',
        sentiment: 'positive',
        toolCall: 'verify_patient_identity',
      },
      {
        id: 'd3',
        speaker: 'caller',
        speakerName: 'Karan Malhotra',
        text: 'Sure, my phone number is 9811122233 and date of birth is May 14th, 1990.',
        timestamp: '11:42:15',
        sentiment: 'neutral',
      },
      {
        id: 'd4',
        speaker: 'cove',
        speakerName: 'Cove Voice',
        text: 'Thank you. I have registered your profile. Dr. Rohit Sen has an open consultation slot tomorrow morning at 10:30 AM in OPD Room 204. Does that time work for you?',
        timestamp: '11:42:20',
        sentiment: 'positive',
        toolCall: 'search_doctor_slots',
      },
      {
        id: 'd5',
        speaker: 'caller',
        speakerName: 'Karan Malhotra',
        text: 'Yes, 10:30 AM is perfect. Also, where can I park my car when I arrive?',
        timestamp: '11:42:35',
        sentiment: 'neutral',
      },
      {
        id: 'd6',
        speaker: 'cove',
        speakerName: 'Cove Voice',
        text: 'Your appointment with Dr. Sen is confirmed for tomorrow at 10:30 AM! Visitor parking is located in Basements B1 and B2 via Gate 3. I have also sent your digital OPD pass and directions directly to your WhatsApp.',
        timestamp: '11:42:42',
        sentiment: 'positive',
        toolCall: 'send_whatsapp_notification',
      },
    ],
    escalation: {
      isActive: false,
      urgency: 'STANDARD',
      triggerPhrase: 'None (Standard Journey)',
      triggerCategory: 'Operational Intake',
      detectionLatencyMs: 0,
      suggestedAction: 'Routine appointment confirmed with WhatsApp companion sync.',
      assignedTo: 'Automated Operations Desk',
      triageNotes: 'First-time patient registration completed without friction. Zero red flags.',
    },
  },

  // ── JOURNEY B: Returning-Patient Rescheduling & Pre-Visit Prep (Hinglish) ──
  journey_b: {
    id: 'JRN-2026-0382',
    journeyTag: 'Journey B: Reschedule & Prep',
    title: 'Returning Patient Rescheduling & Fasting Instructions',
    subtitle: 'Code-switching Hindi/English interaction verifying UHID, updating slot & citing lipid profile fasting prep.',
    activeStageId: 'CONFIRMATIONS_PREP',
    callerNumberMasked: '+91 98765 •••••',
    callerName: 'Sunita Sharma',
    language: 'Hindi / Hinglish',
    activeChannel: 'Voice + WhatsApp',
    turnStatus: 'listening',
    measuredLatencyMs: 295,
    patient: {
      uhid: 'AROG-7821',
      fullName: 'Sunita Sharma',
      phoneMasked: '+91 98765 43210',
      dob: '14 May 1988',
      isNewPatient: false,
      insuranceVerified: true,
    },
    appointment: {
      doctorName: 'Dr. Priya Nair',
      department: 'Cardiology & Preventive Heart Care',
      specialty: 'Preventive Cardiology & Lipidology',
      room: 'OPD Room 102 (Block A)',
      dateTime: 'Friday, 4:00 PM',
      slotStatus: 'RESCHEDULED',
      currentQueueLength: 2,
      prepRequired: '12-Hour Overnight Fasting required for Lipid Profile. Water is permitted. Take morning BP pills as prescribed.',
    },
    groundedKnowledge: [
      {
        query: 'Cardiology lipid profile test fasting requirements',
        sourceDocument: 'Clinical Pathology Department Prep Guideline (CPG-12)',
        citedText: 'Strict 10 to 12 hour overnight water-only fast required. Do not consume tea, coffee, or milk. Essential hypertension medications may be taken with plain water.',
        similarityScore: 0.96,
      },
    ],
    toolAudits: [
      {
        id: 'TA-201',
        toolName: 'verify_patient_identity',
        type: 'deterministic',
        latencyMs: 65,
        status: 'SUCCESS',
        payloadSummary: 'Verified returning patient Sunita Sharma (UHID: AROG-7821) via phone 9876543210.',
        timestamp: '10:15:10',
      },
      {
        id: 'TA-202',
        toolName: 'reschedule_appointment_slot',
        type: 'deterministic',
        latencyMs: 162,
        status: 'SUCCESS',
        payloadSummary: 'Released Thursday slot; confirmed Friday 4:00 PM with Dr. Priya Nair.',
        timestamp: '10:15:35',
      },
      {
        id: 'TA-203',
        toolName: 'query_hospital_knowledge',
        type: 'ai_assisted',
        latencyMs: 110,
        status: 'SUCCESS',
        payloadSummary: 'Retrieved CPG-12 Fasting Guidelines: 12-hr water-only fast for Lipid Profile.',
        timestamp: '10:15:48',
      },
      {
        id: 'TA-204',
        toolName: 'send_whatsapp_notification',
        type: 'deterministic',
        latencyMs: 95,
        status: 'SUCCESS',
        payloadSummary: 'Sent bilingual (Hindi/English) rescheduling pass & fasting checklist to +91 98765 43210.',
        timestamp: '10:16:02',
      },
    ],
    dialogue: [
      {
        id: 'd21',
        speaker: 'caller',
        speakerName: 'Sunita Sharma',
        text: 'Namaste, mujhe Dr. Priya Nair ke saath apni appointment Friday ko shift karni hai, mera phone 9876543210 hai.',
        timestamp: '10:14:55',
        sentiment: 'neutral',
        intent: 'reschedule_cardiology',
      },
      {
        id: 'd22',
        speaker: 'cove',
        speakerName: 'Cove Voice',
        text: 'Namaste Sunita ji, welcome back. Maine aapka record AROG-7821 verify kar liya hai. Dr. Priya Nair ke paas Friday ko sham 4:00 baje ka slot uplabdh hai. Kya main ise confirm kar doon?',
        timestamp: '10:15:02',
        sentiment: 'positive',
        toolCall: 'verify_patient_identity',
      },
      {
        id: 'd23',
        speaker: 'caller',
        speakerName: 'Sunita Sharma',
        text: 'Haan, please 4 baje kar dijiye. Aur mera fasting blood test bhi hai, toh khali pet kitne ghante rehna hoga?',
        timestamp: '10:15:20',
        sentiment: 'neutral',
      },
      {
        id: 'd24',
        speaker: 'cove',
        speakerName: 'Cove Voice',
        text: 'Aapki appointment Friday sham 4:00 baje confirm kar di gayi hai. Lipid profile test ke liye 10 se 12 ghante ka fasting zaroori hai—aap sirf plain paani pi sakti hain, chai ya doodh nahi. Aapki BP ki dawai paani ke saath li ja sakti hai.',
        timestamp: '10:15:32',
        sentiment: 'positive',
        toolCall: 'query_hospital_knowledge',
      },
    ],
    escalation: {
      isActive: false,
      urgency: 'STANDARD',
      triggerPhrase: 'None (Bilingual Routine Reschedule)',
      triggerCategory: 'Operational Rescheduling',
      detectionLatencyMs: 0,
      suggestedAction: 'Bilingual instructions dispatched. Appointment synchronized across hospital EHR.',
      assignedTo: 'Automated Operations Desk',
      triageNotes: 'Fluid Hindi/English code-switching handled with grounded clinical prep citations.',
    },
  },

  // ── JOURNEY C: Urgent-Symptom Red-Flag Escalation with Staff Handoff ──
  journey_c: {
    id: 'JRN-2026-0911',
    journeyTag: 'Journey C: Clinical Safety Alert',
    title: 'Urgent Red-Flag Symptom Detection & Triage Handoff',
    subtitle: 'Autonomous safety gate detects acute cardiac distress, halts speech, and executes warm staff handoff.',
    activeStageId: 'HUMAN_TRIAGE_ESCALATION',
    callerNumberMasked: '+91 98199 •••••',
    callerName: 'Rahul Verma',
    language: 'English (en-IN)',
    activeChannel: 'Emergency Bridge',
    turnStatus: 'escalated',
    measuredLatencyMs: 185,
    patient: {
      uhid: 'AROG-3419',
      fullName: 'Rahul Verma',
      phoneMasked: '+91 98199 88776',
      dob: '28 August 1974',
      isNewPatient: false,
      insuranceVerified: true,
    },
    appointment: {
      doctorName: 'Emergency Triage Team / Dr. K. Mehta',
      department: 'Emergency & Acute Cardiac Care',
      specialty: 'Emergency Medicine',
      room: 'Emergency Bay 01 (Trauma & Resus)',
      dateTime: 'IMMEDIATE / WARM TRANSFER ACTIVE',
      slotStatus: 'ESCALATED',
      currentQueueLength: 0,
      prepRequired: 'Immediate clinical takeover. Emergency response protocol 108 activated.',
    },
    groundedKnowledge: [
      {
        query: 'Clinical safety gate red flag triggers: chest pain, arm radiation, diaphoresis',
        sourceDocument: 'Hospital Clinical Safety Protocol v4.2 (Zero-Diagnosis Safety Gate)',
        citedText: 'Immediate mandatory automation freeze upon detection of acute chest pressure, radiation to jaw/arm, or cold sweating. Direct warm voice handoff to Triage Nurse or ER Desk.',
        similarityScore: 0.99,
      },
    ],
    toolAudits: [
      {
        id: 'TA-301',
        toolName: 'clinical_safety_gate',
        type: 'deterministic',
        latencyMs: 42,
        status: 'TRIGGERED',
        payloadSummary: 'RED-FLAG MATCH: ["severe chest tightness", "radiating to left arm", "heavy sweating"]. Automation frozen.',
        timestamp: '12:02:14',
      },
      {
        id: 'TA-302',
        toolName: 'freeze_ai_automation',
        type: 'deterministic',
        latencyMs: 18,
        status: 'SUCCESS',
        payloadSummary: 'Halted TTS speech synthesis queue; suspended standard appointment intake.',
        timestamp: '12:02:15',
      },
      {
        id: 'TA-303',
        toolName: 'create_triage_escalation_packet',
        type: 'deterministic',
        latencyMs: 75,
        status: 'SUCCESS',
        payloadSummary: 'Generated structured clinical handoff brief for Triage Nurse Kavya. Reserved priority bridge.',
        timestamp: '12:02:16',
      },
    ],
    dialogue: [
      {
        id: 'd31',
        speaker: 'caller',
        speakerName: 'Rahul Verma',
        text: "I called to see a doctor today... I have this sudden heavy tightness in my chest and it's spreading down my left arm. I'm breaking into a cold sweat.",
        timestamp: '12:02:08',
        sentiment: 'urgent',
        intent: 'emergency_symptom_chest_pain',
      },
      {
        id: 'd32',
        speaker: 'system',
        speakerName: 'Cove Safety Gate',
        text: '⚠️ SUB-1S SAFETY GATE FIRED: Red-flag cardiac symptom detected. Automation frozen. Clinical bridge engaged.',
        timestamp: '12:02:14',
        sentiment: 'urgent',
        toolCall: 'clinical_safety_gate',
      },
      {
        id: 'd33',
        speaker: 'cove',
        speakerName: 'Cove Voice',
        text: 'Rahul, please stay calm and remain seated. Because you are experiencing chest pain and sweating, I am connecting you right now to our Emergency Triage Nurse, Kavya. Please stay on the line.',
        timestamp: '12:02:17',
        sentiment: 'urgent',
        toolCall: 'freeze_ai_automation',
      },
      {
        id: 'd34',
        speaker: 'staff',
        speakerName: 'Nurse Kavya (Triage Desk)',
        text: "Rahul, this is Nurse Kavya from Emergency Triage. I see your brief on my console. Are you sitting down right now? We are dispatching our hospital response team to you immediately.",
        timestamp: '12:02:22',
        sentiment: 'urgent',
      },
    ],
    escalation: {
      isActive: true,
      urgency: 'CRITICAL',
      triggerPhrase: 'Sudden heavy tightness in chest spreading down left arm with cold sweat',
      triggerCategory: 'Red-Flag Cardiac Distress',
      detectionLatencyMs: 42,
      suggestedAction: 'Immediate ER warm transfer; alert cardiology trauma on-call resident; do not disconnect call.',
      assignedTo: 'Triage Nurse Kavya (On Duty)',
      triageNotes: 'Sub-1s safety gate executed flawlessly. Caller kept on line while emergency bedside team dispatched.',
    },
  },
}
