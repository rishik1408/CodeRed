export type UserRole = 'patient' | 'staff' | 'nurse' | 'admin';

export interface AuthUser {
  user_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  department: string;
  patient_id?: string | null;
  phone?: string | null;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface PatientProfile {
  patient_id: string;
  full_name: string;
  phone: string;
  dob: string;
  gender: string;
  preferred_language: string;
  aadhaar_last4?: string;
  insurance_tpa: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  allergies?: string;
}

export interface Appointment {
  appointment_id: string;
  patient_id: string;
  patient_name?: string;
  doctor_id: string;
  doctor_name?: string;
  department: string;
  room_no?: string;
  slot_date: string;
  slot_time: string;
  visit_type: string;
  procedure_code?: string;
  status: 'BOOKED' | 'RESCHEDULED' | 'CHECKED_IN' | 'NO_SHOW' | 'CANCELLED' | string;
  prep_sent?: number;
  token_number?: string;
  no_show_risk: number;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface BillingReportRecord {
  record_id: string;
  patient_id: string;
  record_type: 'LAB_REPORT' | 'BILLING' | string;
  title: string;
  status: string;
  amount_inr: number;
  summary: string;
  updated_at: string;
}

export interface NotificationItem {
  notification_id: string;
  journey_id?: string | null;
  patient_id: string;
  channel: string;
  message_type: string;
  body: string;
  status: string;
  created_at: string;
}

export interface PatientSummaryResponse {
  patient: PatientProfile | null;
  appointments: Appointment[];
  reports_and_billing: BillingReportRecord[];
  notifications: NotificationItem[];
}

export interface Journey {
  journey_id: string;
  patient_id?: string | null;
  active_channel: string;
  language: string;
  current_state: string;
  intent: string;
  intent_category?: string;
  verified: number;
  slots: Record<string, unknown>;
  intake: Record<string, unknown>;
  confusion_count?: number;
  turn_count: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationTurn {
  turn_id: number;
  journey_id: string;
  channel: string;
  speaker: 'patient' | 'assistant' | string;
  language: string;
  masked_text: string;
  interrupted?: number;
  latency_json?: string;
  created_at: string;
}

export interface ToolCallRecord {
  call_id?: number;
  tool?: string;
  tool_name?: string;
  masked_args_json?: string;
  result_json?: string;
  result?: Record<string, unknown>;
  status?: string;
  latency_ms?: number;
  created_at?: string;
}

export interface Escalation {
  escalation_id: string;
  journey_id: string;
  patient_id?: string | null;
  urgency: 'CRITICAL' | 'URGENT' | 'STANDARD' | string;
  reason: string;
  matched_triggers_json: string;
  summary: string;
  extracted_data_json: string;
  status: 'OPEN' | 'CLAIMED' | 'RESOLVED' | 'DEESCALATED' | string;
  assigned_staff: string;
  staff_notes: string;
  created_at: string;
  updated_at: string;
}

export interface TurnResponse {
  journey_id: string;
  reply: string;
  language: string;
  state: string;
  safety?: {
    action: string;
    urgency: string;
    reason: string;
    matched_triggers: string[];
  };
  tool_calls?: { tool: string; result: Record<string, unknown> }[];
  citations?: { kb_id: string; title: string; score: number }[];
  escalation?: Escalation | null;
  slots?: Record<string, unknown>;
  verified?: boolean;
  patient_id?: string | null;
  latency_ms?: number;
  latency?: {
    orchestration_ms?: number;
    total_ms?: number;
  };
}

export interface JourneyDetailResponse {
  journey: Journey;
  turns: ConversationTurn[];
  tool_calls: ToolCallRecord[];
  escalations: Escalation[];
  notifications: NotificationItem[];
  audit_logs?: AuditLog[];
}

export interface Doctor {
  doctor_id: string;
  name: string;
  department: string;
  qualification: string;
  languages: string;
  consultation_fee: number;
  room_no: string;
  avg_consult_min: number;
  available_days: string;
}

export interface QueueStatus {
  department: string;
  current_token: string;
  waiting_count: number;
  avg_wait_min: number;
  updated_at: string;
}

export interface HospitalOverviewResponse {
  doctors: Doctor[];
  queues: QueueStatus[];
  appointments: Appointment[];
  notifications: NotificationItem[];
  patients: PatientProfile[];
  failing_tools: string[];
}

export interface AnalyticsSummary {
  total_journeys: number;
  journey_completion_rate: number;
  total_escalations: number;
  open_escalations: number;
  mean_orchestration_ms: number;
  p95_orchestration_ms: number;
  latency_budget_ms: number;
  channel_distribution: Record<string, number>;
  queue_bottlenecks: QueueStatus[];
  no_show_risk_watch: {
    appointment_id: string;
    patient_name: string;
    department: string;
    slot_date: string;
    slot_time: string;
    status: string;
    no_show_risk: number;
  }[];
}

export interface AuditLog {
  audit_id: number;
  journey_id?: string | null;
  event_type: string;
  actor: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | string;
  details_json: string;
  created_at: string;
}

export interface DemoScenario {
  id: string;
  title: string;
  subtitle: string;
  language: string;
  channel: string;
  turns: string[];
}

export interface VoiceConfig {
  provider: 'gemini_live' | 'sarvam' | 'elevenlabs' | 'browser' | string;
  voice_provider_mode?: string;
  assistant_name?: string;
  gemini_live_configured?: boolean;
  gemini_live_voice?: string;
  gemini_live_voices?: { voice_id: string; name: string }[];
  presets?: { voice_id: string; name: string; accent?: string }[];
  sarvam_speakers?: { speaker: string; name: string; gender?: string }[];
  elevenlabs_configured: boolean;
  sarvam_configured?: boolean;
  voice_id: string;
  model_id: string;
  stt_model_id: string;
  sarvam_speaker?: string;
}

export interface IncomingRtcCall {
  incoming: {
    journey_id: string;
    patient_id?: string | null;
    staff_name?: string;
    status?: string;
    started_at?: string;
  } | null;
}

export interface SupervisorPatientItem {
  patient: PatientProfile;
  latest_journey: Journey | null;
  journey_count: number;
  appointment_count: number;
  report_count: number;
  open_escalation_count: number;
}

export interface SupervisorPatientsResponse {
  patients: SupervisorPatientItem[];
  unlinked_journeys: Journey[];
}

export interface SupervisorPatientDetailResponse {
  patient: PatientProfile;
  appointments: Appointment[];
  reports_and_billing: BillingReportRecord[];
  notifications: NotificationItem[];
  journeys: Journey[];
  selected_journey: Journey | null;
  turns: ConversationTurn[];
  tool_calls: ToolCallRecord[];
  escalations: Escalation[];
  patient_escalations: Escalation[];
  audit_logs?: AuditLog[];
}

export interface DeskQueueItem {
  queue_id: string;
  escalation_id: string;
  journey_id: string;
  patient_id?: string | null;
  patient_name: string;
  urgency: string;
  reason: string;
  assigned_by: string;
  assigned_to: string;
  status: 'WAITING' | 'IN_PROGRESS' | 'COMPLETED' | string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface DeskTakeoverResponse {
  ok: boolean;
  escalation: Escalation;
  queue_item: DeskQueueItem;
  desk_busy: boolean;
  queue_position: number;
}

export interface EvalsLatest {
  available: boolean;
  results?: {
    total: number;
    passed: number;
    pass_rate: number;
    escalation_recall_pct: number;
    escalation_precision_pct: number;
    pii_leak_rate_pct: number;
    mean_latency_ms: number;
    p95_latency_ms: number;
    by_category?: Record<string, { passed: number; total: number }>;
  } | null;
}
