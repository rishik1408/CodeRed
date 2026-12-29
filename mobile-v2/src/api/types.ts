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

export interface LoginResponse {
  token: string;
  user: AuthUser;
}

export interface HealthResponse {
  status: string;
  hospital: string;
  assistant: string;
  database: string;
  gemini_configured: boolean;
  gemini_live_configured: boolean;
  gemini_live_model: string;
  elevenlabs_configured: boolean;
  medicore_enabled: boolean;
}

export interface VoiceOption {
  voice_id: string;
  name: string;
  accent?: string;
  provider?: string;
}

export interface VoiceConfig {
  elevenlabs_configured: boolean;
  sarvam_configured?: boolean;
  gemini_live_configured?: boolean;
  gemini_live_voice?: string;
  gemini_live_voices?: VoiceOption[];
  voice_id: string;
  model_id: string;
  provider?: string;
  active_provider?: string;
  sarvam_speaker?: string;
  sarvam_speakers?: { speaker: string; name: string; gender?: string }[];
  preset_voices?: VoiceOption[];
}

export interface Journey {
  journey_id: string;
  patient_id?: string | null;
  caller_phone?: string;
  active_channel: string;
  current_state: string;
  intent?: string;
  intent_category?: string;
  language: string;
  verified: number | boolean;
  slots?: Record<string, unknown>;
  intake?: Record<string, unknown>;
  created_at: string;
  updated_at?: string;
  status?: string;
  patient_name?: string;
  department?: string;
}

export interface TurnDialogue {
  id: string;
  speaker: 'patient' | 'cove' | 'system';
  speakerName: string;
  text: string;
  timestamp: string;
  language?: string;
  toolCalls?: string[];
  isSafetyAlert?: boolean;
  latencyMs?: number;
}

export interface TurnResponse {
  journey_id: string;
  reply: string;
  language: string;
  current_state: string;
  intent?: string;
  safety?: {
    action: string;
    risk_level: string;
    reason?: string;
    matched_triggers?: string[];
  };
  tool_calls?: {
    tool_name: string;
    status: string;
    result?: unknown;
  }[];
  escalation?: Escalation | null;
  journey?: Journey;
  latency_ms?: number;
}

export interface PatientSummaryResponse {
  patient: {
    patient_id: string;
    full_name: string;
    phone?: string;
    dob?: string;
    insurance_tpa?: string;
    preferred_language?: string;
    allergies?: string;
  } | null;
  appointments: {
    appointment_id: string;
    doctor_name?: string;
    department: string;
    slot_date: string;
    slot_time: string;
    status: string;
    token_number?: string;
    prep_code?: string;
    notes?: string;
  }[];
  reports_and_billing: {
    record_id: string;
    record_type: string;
    title: string;
    status: string;
    amount_inr: number;
    details: string;
  }[];
  notifications: {
    notification_id: string;
    channel: string;
    message_type: string;
    body: string;
    status: string;
    created_at: string;
  }[];
}

export type EscalationUrgency = 'CRITICAL' | 'URGENT' | 'STANDARD';

export interface Escalation {
  escalation_id: string;
  journey_id: string;
  urgency: EscalationUrgency;
  trigger_reason?: string;
  reason?: string;
  status: 'OPEN' | 'CLAIMED' | 'RESOLVED' | 'DEESCALATED';
  assigned_staff?: string;
  staff_notes?: string;
  matched_triggers_json?: string;
  extracted_data_json?: string;
  created_at: string;
  updated_at?: string;
  patient_name?: string;
  patient_id?: string | null;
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
  status: string;
  notes: string;
  created_at: string;
}

export interface PatientDirectoryEntry {
  patient: {
    patient_id: string;
    full_name: string;
    phone: string;
    dob: string;
    gender?: string;
    preferred_language?: string;
    insurance_tpa?: string;
    allergies?: string;
  };
  latest_journey: Journey | null;
  journey_count: number;
  appointment_count: number;
  report_count: number;
  open_escalation_count: number;
}

export interface AnalyticsPayload {
  total_journeys?: number;
  journey_completion_rate?: number;
  total_escalations?: number;
  open_escalations?: number;
  mean_orchestration_ms?: number;
  p95_orchestration_ms?: number;
  latency_budget_ms?: number;
  channel_distribution?: Record<string, number>;
  queue_bottlenecks?: {
    department: string;
    current_token?: string;
    waiting_count?: number;
    avg_wait_min?: number;
    current_wait_min?: number;
    doctors_on_duty?: number;
  }[];
  no_show_risk_watch?: {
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
  audit_id?: string | number;
  id?: string;
  journey_id?: string;
  action: string;
  actor: string;
  severity: string;
  payload_json?: string;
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

export interface IncomingRtcSession {
  journey_id: string;
  patient_id?: string | null;
  staff_name?: string;
  status: 'ringing' | 'active';
  started_at?: string;
}
