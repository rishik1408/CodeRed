// API + WebSocket helpers — aligned with FastAPI backend, with static GitHub Pages detection

export const AUTH_TOKEN_KEY = 'cove_auth_token'

export function getApiBase(): string {
  if (typeof window === 'undefined') return ''
  try {
    const params = new URLSearchParams(window.location.search)
    const qBackend = params.get('backend')
    if (qBackend) {
      const clean = qBackend.trim().replace(/\/+$/, '')
      window.localStorage.setItem('arogya_backend_url', clean)
      return clean
    }
    const stored = window.localStorage.getItem('arogya_backend_url')
    if (stored) return stored.trim().replace(/\/+$/, '')
  } catch {}
  const envBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '')
  if (envBase) return envBase
  if (typeof window !== 'undefined' && window.location.hostname.toLowerCase().endsWith('.vercel.app')) {
    return 'https://cove-i3ds.onrender.com'
  }
  return ''
}

export function isStaticPagesHost(): boolean {
  if (typeof window === 'undefined') return false
  if (getApiBase()) return false
  const h = window.location.hostname.toLowerCase()
  return h.endsWith('.github.io') || window.location.protocol === 'file:'
}

export async function api<T = unknown>(path: string, opts: RequestInit = {}): Promise<T> {
  const base = getApiBase()
  if (isStaticPagesHost()) {
    throw new Error('Static GitHub Pages demo mode (no backend configured)')
  }
  const token = typeof window !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_KEY) : null
  const authHeader: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  const r = await fetch(base + path, {
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      ...((opts.headers as Record<string, string>) ?? {}),
    },
    ...opts,
  })
  if (!r.ok) {
    let err = `${r.status} ${r.statusText}`
    try {
      const errJson = await r.json()
      if (errJson?.detail) err = typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail)
    } catch {}
    throw new Error(err)
  }
  return r.json() as Promise<T>
}

export interface AuthUser {
  user_id: string
  email: string
  full_name: string
  role: 'patient' | 'staff' | 'nurse' | 'admin'
  department: string
  patient_id?: string | null
  phone?: string | null
}

export interface PatientSummaryResponse {
  patient: {
    patient_id: string
    full_name: string
    phone?: string
    dob?: string
    insurance_tpa?: string
    preferred_language?: string
  } | null
  appointments: {
    appointment_id: string
    doctor_name?: string
    department: string
    slot_date: string
    slot_time: string
    status: string
    token_number?: string
    prep_code?: string
    notes?: string
  }[]
  reports_and_billing: {
    record_id: string
    record_type: string
    title: string
    status: string
    amount_inr: number
    details: string
  }[]
  notifications: {
    notification_id: string
    channel: string
    message_type: string
    body: string
    status: string
    created_at: string
  }[]
}

export interface LoginResponse {
  token: string
  user: AuthUser
}

export function wsUrl(path: string) {
  const base = getApiBase()
  if (base) {
    const u = new URL(base)
    const proto = u.protocol === 'https:' ? 'wss' : 'ws'
    return `${proto}://${u.host}${path}`
  }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${path}`
}

// ── Types ──────────────────────────────────────────────────────────────
export type TurnState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted'
export type EscalationUrgency = 'CRITICAL' | 'URGENT' | 'STANDARD'

export interface Journey {
  journey_id: string
  caller_phone?: string
  patient_uhid?: string
  active_channel: string
  current_state: string
  intent?: string
  language: string
  verified: number | boolean
  slots?: Record<string, unknown>
  intake?: Record<string, unknown>
  created_at: string
  updated_at?: string
  status?: string
  patient_name?: string
  department?: string
}

export interface Escalation {
  escalation_id: string
  journey_id: string
  urgency: EscalationUrgency
  trigger_reason?: string
  reason?: string
  status: 'OPEN' | 'CLAIMED' | 'RESOLVED' | 'DEESCALATED'
  assigned_staff?: string
  staff_notes?: string
  matched_triggers_json?: string
  extracted_data_json?: string
  created_at: string
  updated_at?: string
  patient_name?: string
}

export interface AuditLog {
  audit_id?: string | number
  id?: string
  journey_id: string
  action: string
  event?: string
  actor: string
  severity: string
  payload_json?: string
  detail?: string
  created_at: string
}

export interface KpiData {
  total_journeys: number
  active_calls?: number
  active_journeys?: number
  avg_latency_ms?: number
  p95_latency_ms?: number
  escalation_rate?: number
  no_show_risk_rate?: number
  resolved_today?: number
  channel_distribution?: Record<string, number>
  state_distribution?: Record<string, number>
}

export interface HospitalOverview {
  doctors?: Doctor[]
  appointments?: Appointment[]
  patients?: Patient[]
  notifications?: NotificationItem[]
  departments?: { name: string; wait_time_min: number; doctor_count: number }[]
}

export interface Doctor {
  doctor_id?: string
  id?: string
  name: string
  department: string
  specialty?: string
  available?: boolean | number
  queue_length?: number
  next_available_slot?: string
}

export interface Appointment {
  appointment_id?: string
  id?: string
  patient_name?: string
  doctor_name?: string
  department?: string
  appointment_time?: string
  time?: string
  status: string
  no_show_risk?: number
}

export interface Patient {
  uhid: string
  name?: string
  name_masked?: string
  masked_phone?: string
  phone?: string
  department?: string
  last_visit?: string
  journey_id?: string
}

export interface NotificationItem {
  id?: string | number
  journey_id?: string
  channel: string
  recipient?: string
  message: string
  status: string
  created_at: string
}

export interface DemoScenario {
  id: string
  title: string
  subtitle: string
  language: string
  channel: string
  turns: string[]
}

export interface EvalResult {
  total?: number
  passed?: number
  failed?: number
  pass_rate?: number
  scenarios?: { name: string; status: string; latency_ms: number; category?: string }[]
  test_runs?: { name: string; status: string; latency_ms: number; category?: string }[]
}

export interface TurnResponse {
  journey_id: string
  state: string
  reply: string
  language: string
  channel: string
  escalation?: Escalation | null
  tool_calls?: { tool_name?: string; tool?: string; result?: unknown; latency_ms?: number; status?: string }[]
  latency?: { total_ms?: number; orchestration_ms?: number; budget_ms?: number }
}

export interface VoiceOption {
  voice_id: string
  name: string
  accent?: string
  description?: string
  category?: string
}

export interface SarvamSpeakerOption {
  speaker: string
  name: string
  gender?: string
}

export interface VoiceConfig {
  provider: 'gemini_live' | 'sarvam' | 'elevenlabs' | 'browser'
  voice_provider_mode?: 'auto' | 'sarvam' | 'elevenlabs'
  gemini_live_configured?: boolean
  gemini_live_model?: string
  gemini_live_voice?: string
  gemini_live_voices?: VoiceOption[]
  elevenlabs_configured: boolean
  sarvam_configured?: boolean
  voice_id: string
  model_id: string
  stt_model_id?: string
  sarvam_speaker?: string
  sarvam_tts_model_id?: string
  sarvam_stt_model_id?: string
  presets: VoiceOption[]
  sarvam_speakers?: SarvamSpeakerOption[]
}

export async function fetchElevenLabsTts(
  text: string,
  voiceId?: string,
  language?: string,
  signal?: AbortSignal
): Promise<Blob> {
  const r = await fetch(getApiBase() + '/api/voice/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice_id: voiceId, language }),
    signal,
  })
  if (!r.ok) {
    let err = `${r.status} ${r.statusText}`
    try {
      const errJson = await r.json()
      if (errJson?.detail) err = String(errJson.detail)
    } catch {}
    const error = new Error(err) as Error & { status?: number }
    error.status = r.status
    throw error
  }
  return r.blob()
}

export async function transcribeWithBackendStt(
  audioBlob: Blob,
  language?: string
): Promise<{ text: string; language_code?: string; provider: string }> {
  const form = new FormData()
  const ext = audioBlob.type.includes('mp4') ? 'm4a' : audioBlob.type.includes('ogg') ? 'ogg' : 'webm'
  form.append('audio', audioBlob, `speech.${ext}`)
  if (language && language !== 'auto') {
    form.append('language', language)
  }
  const r = await fetch(getApiBase() + '/api/voice/stt', {
    method: 'POST',
    body: form,
  })
  if (!r.ok) {
    let err = `${r.status} ${r.statusText}`
    try {
      const errJson = await r.json()
      if (errJson?.detail) err = String(errJson.detail)
    } catch {}
    throw new Error(err)
  }
  return r.json()
}
