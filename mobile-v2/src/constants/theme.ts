export const COVE_COLORS = {
  noir: '#1B0B1E',
  noirSubtle: '#241028',
  plum: '#4C324B',
  plumLight: '#5D3E5C',
  mauve: '#8A6C86',
  mauveLight: '#A78BA3',
  sand: '#E6C8B2',
  sandLight: '#F3DFD0',
  ivory: '#FAF4EC',
  ivoryDark: '#F0E7DB',
  warm: '#F5EDE3',
  alert: '#D9383A',
  success: '#2E7D5B',
  warning: '#D97706',
  border: 'rgba(138, 108, 134, 0.22)',
} as const;

export const COVE_STAGES = [
  { id: 'CALL_STARTED', number: 1, title: 'Call Started', short: 'Start', isEscalation: false },
  { id: 'INTENT_CLASSIFIED', number: 2, title: 'Intent Classified', short: 'Intent', isEscalation: false },
  { id: 'VERIFICATION_OR_REGISTRATION', number: 3, title: 'Verify / Register', short: 'Verify', isEscalation: false },
  { id: 'PRE_VISIT_INTAKE', number: 4, title: 'Pre-Visit Intake', short: 'Intake', isEscalation: false },
  { id: 'APPOINTMENT_ORCHESTRATION', number: 5, title: 'Schedule', short: 'Schedule', isEscalation: false },
  { id: 'CONFIRMATION_AND_PREP', number: 6, title: 'Confirm & Prep', short: 'Prep', isEscalation: false },
  { id: 'IN_HOSPITAL_COORDINATION', number: 7, title: 'OPD Check-In', short: 'Check-In', isEscalation: false },
  { id: 'POST_VISIT_FOLLOWUP', number: 8, title: 'Follow-Up', short: 'Follow-Up', isEscalation: false },
  { id: 'COMPLETED', number: 9, title: 'Completed', short: 'Done', isEscalation: false },
] as const;

export function mapBackendStateToStageIndex(state?: string): number {
  if (!state) return 0;
  const idx = COVE_STAGES.findIndex((s) => s.id === state);
  return idx >= 0 ? idx : 0;
}
