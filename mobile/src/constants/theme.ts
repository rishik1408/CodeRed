export const API_BASE_URL = 'https://cove-i3ds.onrender.com';
export const WS_BASE_URL = 'wss://cove-i3ds.onrender.com';
export const TELEGRAM_BOT_URL = 'https://t.me/Asha_Cove_bot';

export const EMERGENCY_CONTACTS = {
  ambulance: '108',
  hospitalHelpline: '080-4112-0911',
} as const;

export const COVE_COLORS = {
  noir: '#1A0F1F',
  noirElevated: '#26162E',
  noirCard: '#2D1A36',
  alabaster: '#FAF8F5',
  surface: '#FFFFFF',
  ivory: '#F5EFE6',
  plum: '#6B2D5C',
  plumLight: '#8E437B',
  mauve: '#8A7385',
  sand: '#E8D5C4',
  emerald: '#10B981',
  emeraldBg: '#ECFDF5',
  amber: '#F59E0B',
  amberBg: '#FFFBEB',
  crimson: '#EF4444',
  crimsonBg: '#FEF2F2',
  border: 'rgba(138, 115, 133, 0.22)',
  borderDark: 'rgba(232, 213, 196, 0.16)',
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
