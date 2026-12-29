/** Set EXPO_PUBLIC_API_BASE_URL (for example http://10.0.2.2:8000) to use a local backend. */
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://cove-i3ds.onrender.com'
).replace(/\/+$/, '');
export const WS_BASE_URL = API_BASE_URL.replace(/^http/, 'ws');
export const TELEGRAM_BOT_URL = 'https://t.me/Asha_Cove_bot';

export const EMERGENCY_CONTACTS = {
  ambulance: '108',
  hospitalHelpline: '080-4112-0911',
} as const;

/** The same nine stages as the web app's journey stepper. */
export const WORKFLOW_STAGES = [
  { id: 'CALL_STARTED', label: 'Call Started', short: 'Start' },
  { id: 'INTENT_CLASSIFIED', label: 'Intent Classified', short: 'Intent' },
  { id: 'VERIFICATION_OR_REGISTRATION', label: 'Verify / Register', short: 'Verify' },
  { id: 'PRE_VISIT_INTAKE', label: 'Pre-Visit Intake', short: 'Intake' },
  { id: 'APPOINTMENT_ORCHESTRATION', label: 'Appointment Slot', short: 'Book' },
  { id: 'CONFIRMATION_AND_PREP', label: 'Confirm & Prep', short: 'Prep' },
  { id: 'IN_HOSPITAL_COORDINATION', label: 'OPD Queue Check-In', short: 'OPD' },
  { id: 'POST_VISIT_FOLLOWUP', label: 'Post-Visit Follow-Up', short: 'Follow-Up' },
  { id: 'COMPLETED', label: 'Journey Completed', short: 'Done' },
] as const;

export function stageProgress(state: string | null | undefined) {
  if (!state) return { index: -1, percent: 0, label: 'No AI session', escalated: false };
  if (state === 'ESCALATED_TO_HUMAN') {
    return { index: -1, percent: 100, label: 'Escalated to Human', escalated: true };
  }
  const index = WORKFLOW_STAGES.findIndex((s) => s.id === state);
  if (index < 0) return { index: 0, percent: 12, label: state.replace(/_/g, ' '), escalated: false };
  return {
    index,
    percent: Math.round(((index + 1) / WORKFLOW_STAGES.length) * 100),
    label: WORKFLOW_STAGES[index].label as string,
    escalated: false,
  };
}

export const FAULT_TOOLS = [
  { key: 'check_doctor_availability', label: 'Doctor availability' },
  { key: 'book_appointment', label: 'Appointment booking' },
  { key: 'lookup_patient', label: 'Patient lookup' },
  { key: 'reschedule_appointment', label: 'Rescheduling' },
  { key: 'send_patient_notification', label: 'Patient notifications' },
] as const;

/** The shared password of the server's public demo accounts, as in the web app's sign-in dialog. */
export const DEMO_PASSWORD = 'cove-demo-2026';
