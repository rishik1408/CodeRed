export const API_BASE_URL = 'https://cove-i3ds.onrender.com';
export const WS_BASE_URL = 'wss://cove-i3ds.onrender.com';
export const TELEGRAM_BOT_URL = 'https://t.me/Asha_Cove_bot';

export const EMERGENCY_CONTACTS = {
  ambulance: '108',
  hospitalHelpline: '080-4112-0911',
} as const;

export const COVE_COLORS = {
  noir: '#1B0B1E',
  noirSubtle: '#241028',
  noirElevated: '#28152B',
  noirCard: '#2D1A36',
  alabaster: '#FAF4EC',
  surface: '#FFFFFF',
  ivory: '#FAF4EC',
  ivoryDark: '#F0E7DB',
  plum: '#4C324B',
  plumCta: '#3A223B',
  plumLight: '#5D3E5C',
  mauve: '#8A6C86',
  sand: '#E6C8B2',
  emerald: '#2E7D5B',
  emeraldBg: 'rgba(46, 125, 91, 0.12)',
  amber: '#D97706',
  amberBg: 'rgba(217, 119, 6, 0.12)',
  crimson: '#D9383A',
  crimsonBg: 'rgba(217, 56, 58, 0.12)',
  border: 'rgba(138, 108, 134, 0.25)',
  borderDark: 'rgba(230, 200, 178, 0.18)',
} as const;

export const WORKFLOW_STAGES = [
  { id: 'CALL_STARTED', label: 'Call Started', short: 'Start' },
  { id: 'INTENT_CLASSIFIED', label: 'Intent Classified', short: 'Intent' },
  { id: 'VERIFICATION_OR_REGISTRATION', label: 'Verification', short: 'Verify' },
  { id: 'PRE_VISIT_INTAKE', label: 'Pre-Visit Intake', short: 'Intake' },
  { id: 'APPOINTMENT_ORCHESTRATION', label: 'Slot & Booking', short: 'Book' },
  { id: 'CONFIRMATION_AND_PREP', label: 'Prep & Confirmed', short: 'Prep' },
  { id: 'IN_HOSPITAL_COORDINATION', label: 'OPD Coordination', short: 'OPD' },
  { id: 'POST_VISIT_FOLLOWUP', label: 'Follow-Up', short: 'Follow' },
  { id: 'COMPLETED', label: 'Completed', short: 'Done' },
  { id: 'ESCALATED_TO_HUMAN', label: 'Human Escalation', short: 'Escalate' },
] as const;

export const FAULT_TOOLS = [
  { key: 'lookup_patient', label: 'Patient Lookup (EHR)' },
  { key: 'check_doctor_availability', label: 'Doctor Slot Engine' },
  { key: 'book_appointment', label: 'Appointment Booking' },
  { key: 'reschedule_appointment', label: 'Slot Rescheduling' },
  { key: 'get_billing_and_report_status', label: 'Billing & Lab Gateway' },
  { key: 'check_in_and_queue_status', label: 'OPD Queue Display' },
] as const;
