import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type {
  AnalyticsPayload,
  AuditLog,
  AuthUser,
  DemoScenario,
  DeskQueueItem,
  Escalation,
  HealthResponse,
  IncomingRtcSession,
  Journey,
  LoginResponse,
  PatientDirectoryEntry,
  PatientSummaryResponse,
  TurnResponse,
  VoiceConfig,
  VoiceOption,
} from './types';

export const DEFAULT_BACKEND_URL = 'https://cove-i3ds.onrender.com';
export const TOKEN_KEY = 'cove_auth_token';
export const BACKEND_URL_KEY = 'cove_backend_url';

let cachedToken: string | null = null;
let cachedBaseUrl: string = DEFAULT_BACKEND_URL;

async function storageGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function storageSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      window.localStorage.setItem(key, value);
    } catch {}
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {}
}

async function storageDelete(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      window.localStorage.removeItem(key);
    } catch {}
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {}
}

export async function initApiClient(): Promise<{ token: string | null; baseUrl: string }> {
  const [tok, savedUrl] = await Promise.all([
    storageGet(TOKEN_KEY),
    storageGet(BACKEND_URL_KEY),
  ]);
  cachedToken = tok;
  cachedBaseUrl = (savedUrl || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, '');
  return { token: cachedToken, baseUrl: cachedBaseUrl };
}

export async function setAuthToken(token: string | null): Promise<void> {
  cachedToken = token;
  if (token) {
    await storageSet(TOKEN_KEY, token);
  } else {
    await storageDelete(TOKEN_KEY);
  }
}

export function getBackendUrl(): string {
  return cachedBaseUrl;
}

export async function setBackendUrl(url: string): Promise<string> {
  const clean = (url || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, '');
  cachedBaseUrl = clean;
  await storageSet(BACKEND_URL_KEY, clean);
  return clean;
}

export function wsUrl(path: string): string {
  const base = cachedBaseUrl || DEFAULT_BACKEND_URL;
  const wsBase = base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  return `${wsBase}${path}`;
}

export async function api<T = unknown>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((opts.headers as Record<string, string>) || {}),
  };
  if (cachedToken) {
    headers.Authorization = `Bearer ${cachedToken}`;
  }

  const res = await fetch(`${cachedBaseUrl}${path}`, {
    ...opts,
    headers,
  });

  if (!res.ok) {
    let errMsg = `${res.status} ${res.statusText}`;
    try {
      const json = await res.json();
      if (json?.detail) {
        errMsg = typeof json.detail === 'string' ? json.detail : JSON.stringify(json.detail);
      }
    } catch {}
    throw new Error(errMsg);
  }
  return res.json() as Promise<T>;
}

// ── Health & Config ──────────────────────────────────────────────────────────
export const fetchHealth = () => api<HealthResponse>('/api/health');
export const fetchAppConfig = () => api<Record<string, unknown>>('/api/config');

// ── Auth ─────────────────────────────────────────────────────────────────────
export const fetchDemoAccounts = () =>
  api<{ accounts: AuthUser[] }>('/api/auth/demo-accounts');

export const loginUser = (email: string, password: string) =>
  api<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });

export const registerUser = (payload: {
  full_name: string;
  phone: string;
  dob: string;
  email: string;
  password: string;
  preferred_language: string;
}) =>
  api<LoginResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchMe = () => api<{ user: AuthUser }>('/api/auth/me');

// ── Patient Portal & Appointments ────────────────────────────────────────────
export const fetchMyPatientSummary = () =>
  api<PatientSummaryResponse>('/api/patients/me/summary');

export const rescheduleAppointment = (
  appointmentId: string,
  newDate: string,
  newTime: string
) =>
  api<{ ok: boolean; appointment?: unknown }>(`/api/appointments/${appointmentId}/reschedule`, {
    method: 'POST',
    body: JSON.stringify({ new_date: newDate, new_time: newTime }),
  });

export const cancelAppointment = (appointmentId: string, reason: string) =>
  api<{ ok: boolean }>(`/api/appointments/${appointmentId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

// ── Journeys & Voice Turns ───────────────────────────────────────────────────
export const createJourney = (payload: {
  channel?: string;
  language?: string;
  patient_id?: string | null;
}) =>
  api<Journey & { greeting?: string }>('/api/journeys', {
    method: 'POST',
    body: JSON.stringify({
      channel: payload.channel || 'voice',
      language: payload.language || 'en',
      patient_id: payload.patient_id ?? null,
    }),
  });

export const fetchJourneys = (limit = 25) =>
  api<{ journeys: Journey[] }>(`/api/journeys?limit=${limit}`);

export const fetchJourneyDetail = (journeyId: string) =>
  api<{ journey: Journey; turns?: unknown[]; tool_calls?: unknown[] }>(
    `/api/journeys/${journeyId}`
  );

export const sendJourneyTurn = (
  journeyId: string,
  payload: {
    text: string;
    channel?: string;
    language?: string;
    interrupted_previous?: boolean;
  }
) =>
  api<TurnResponse>(`/api/journeys/${journeyId}/turn`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const sendBargeIn = (journeyId: string) =>
  api<{ ok: boolean }>(`/api/journeys/${journeyId}/barge-in`, {
    method: 'POST',
  });

// ── Voice AI Config, TTS & STT ───────────────────────────────────────────────
export const fetchVoiceConfig = () => api<VoiceConfig>('/api/voice/config');

export const updateVoiceConfig = (payload: Record<string, string | null | undefined>) =>
  api<VoiceConfig>('/api/voice/config', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchVoices = () =>
  api<{ voices: VoiceOption[]; configured: boolean }>('/api/voice/voices');

export async function synthesizeTtsAudio(
  text: string,
  opts: { voice_id?: string; language?: string; provider?: string } = {}
): Promise<ArrayBuffer> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cachedToken) headers.Authorization = `Bearer ${cachedToken}`;
  const res = await fetch(`${cachedBaseUrl}/api/voice/tts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text,
      voice_id: opts.voice_id,
      language: opts.language,
      provider: opts.provider,
    }),
  });
  if (!res.ok) {
    throw new Error(`TTS failed: ${res.status}`);
  }
  return res.arrayBuffer();
}

export async function transcribeAudioFile(
  fileUri: string,
  language = 'auto',
  mimeType = 'audio/m4a',
  fileName = 'recording.m4a'
): Promise<{ text: string; language?: string }> {
  const form = new FormData();
  if (Platform.OS === 'web') {
    const resp = await fetch(fileUri);
    const blob = await resp.blob();
    form.append('audio', blob, fileName);
    form.append('language', language);

    const headers: Record<string, string> = {};
    if (cachedToken) headers.Authorization = `Bearer ${cachedToken}`;

    const res = await fetch(`${cachedBaseUrl}/api/voice/stt`, {
      method: 'POST',
      headers,
      body: form,
    });
    if (!res.ok) {
      throw new Error(`STT failed: ${res.status}`);
    }
    return res.json();
  }

  form.append('audio', {
    uri: fileUri,
    name: fileName,
    type: mimeType,
  } as unknown as Blob);
  form.append('language', language);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${cachedBaseUrl}/api/voice/stt`);
    if (cachedToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${cachedToken}`);
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as { text: string; language?: string });
        } catch {
          reject(new Error('Invalid STT response'));
        }
      } else {
        reject(new Error(`STT failed: ${xhr.status} ${xhr.responseText || ''}`.trim()));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during STT upload'));
    xhr.send(form);
  });
}

// ── WebRTC Signaling Helpers ─────────────────────────────────────────────────
export const fetchIceServers = () =>
  api<{ iceServers: { urls: string | string[]; username?: string; credential?: string }[] }>(
    '/api/rtc/ice-servers'
  );

export const fetchIncomingRtcCall = (params: { journeyId?: string; patientId?: string }) => {
  const qs = new URLSearchParams();
  if (params.journeyId) qs.set('journey_id', params.journeyId);
  if (params.patientId) qs.set('patient_id', params.patientId);
  return api<{ incoming: IncomingRtcSession | null }>(`/api/rtc/incoming?${qs.toString()}`);
};

// ── Supervisor, Triage Nurse & Admin APIs ────────────────────────────────────
export const fetchPatientsDirectory = () =>
  api<{ patients: PatientDirectoryEntry[] }>('/api/patients');

export const fetchPatientDetail = (patientId: string) =>
  api<Record<string, unknown>>(`/api/patients/${patientId}`);

export const fetchEscalations = () =>
  api<{ escalations: Escalation[] }>('/api/escalations');

export const actOnEscalation = (
  escalationId: string,
  action: 'claim' | 'resolve' | 'deescalate',
  staffName: string,
  notes = ''
) =>
  api<{ ok: boolean; escalation?: Escalation }>(`/api/escalations/${escalationId}/action`, {
    method: 'POST',
    body: JSON.stringify({ action, staff_name: staffName, notes }),
  });

export const takeoverEscalationDesk = (
  escalationId: string,
  staffName: string,
  notes = ''
) =>
  api<{ ok: boolean; queue_item?: DeskQueueItem }>(
    `/api/escalations/${escalationId}/takeover-desk`,
    {
      method: 'POST',
      body: JSON.stringify({ staff_name: staffName, notes }),
    }
  );

export const fetchDeskQueue = () => api<{ queue: DeskQueueItem[] }>('/api/desk-queue');

export const actOnDeskQueue = (
  queueId: string,
  action: 'complete' | 'reopen',
  notes = ''
) =>
  api<{ ok: boolean }>(`/api/desk-queue/${queueId}/action`, {
    method: 'POST',
    body: JSON.stringify({ action, notes }),
  });

export const fetchAnalytics = () => api<AnalyticsPayload>('/api/analytics');

export const fetchHospitalOverview = () =>
  api<Record<string, unknown>>('/api/hospital/overview');

export const fetchAuditLogs = (limit = 80) =>
  api<{ logs: AuditLog[] }>(`/api/audit-logs?limit=${limit}`);

export const triggerOutreach = (patientId: string, reason = 'no_show_recovery') =>
  api<Record<string, unknown>>('/api/outreach/trigger', {
    method: 'POST',
    body: JSON.stringify({ patient_id: patientId, reason }),
  });

export const fetchLatestEvals = () => api<Record<string, unknown>>('/api/evals/latest');
export const fetchDemoScenarios = () =>
  api<{ scenarios: DemoScenario[] }>('/api/demo/scenarios');

export const toggleFaultInjection = (toolName: string, enabled: boolean) =>
  api<{ ok: boolean }>('/api/system/fault-injection', {
    method: 'POST',
    body: JSON.stringify({ tool_name: toolName, enabled }),
  });

export const fetchMedicoreStatus = () =>
  api<Record<string, unknown>>('/api/hospital/medicore/status');

export const syncMedicore = () =>
  api<Record<string, unknown>>('/api/hospital/medicore/sync', { method: 'POST' });

export const fetchMedicoreBeds = () =>
  api<Record<string, unknown>>('/api/hospital/medicore/beds');

export const fetchMedicoreAdmissions = () =>
  api<Record<string, unknown>>('/api/hospital/medicore/admissions');

export const fetchMedicoreAppointments = () =>
  api<{ source: string; appointments: Record<string, unknown>[] }>(
    '/api/hospital/medicore/appointments'
  );

export const fetchMedicoreDoctors = () =>
  api<{ source: string; doctors: Record<string, unknown>[] }>(
    '/api/hospital/medicore/doctors'
  );

export const fetchMedicorePatients = () =>
  api<{ source: string; patients: Record<string, unknown>[] }>(
    '/api/hospital/medicore/patients'
  );
