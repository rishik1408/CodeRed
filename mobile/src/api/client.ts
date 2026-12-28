import { Platform } from 'react-native';
import { File as ExpoFile } from 'expo-file-system';

import { API_BASE_URL, WS_BASE_URL } from '@/constants/theme';
import { useAuthStore } from '@/store/useAuthStore';
import type {
  AnalyticsSummary,
  AuditLog,
  AuthResponse,
  AuthUser,
  DemoScenario,
  Escalation,
  HospitalOverviewResponse,
  IncomingRtcCall,
  Journey,
  JourneyDetailResponse,
  PatientSummaryResponse,
  SupervisorPatientDetailResponse,
  SupervisorPatientsResponse,
  TurnResponse,
  VoiceConfig,
} from '@/types/api';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let inFlightSlowCount = 0;

async function request<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 60000
): Promise<T> {
  const token = useAuthStore.getState().token;
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

  let markedSlow = false;
  const slowTimer = setTimeout(() => {
    markedSlow = true;
    inFlightSlowCount += 1;
    useAuthStore.getState().setBackendWaking(true);
  }, 3200);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });

    useAuthStore.getState().setBackendWarm(true);

    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try {
        const errJson = (await res.json()) as { detail?: string; message?: string };
        detail = errJson.detail || errJson.message || detail;
      } catch {
        // non-json body
      }
      if (res.status === 401 && path !== '/api/auth/login') {
        await useAuthStore.getState().clearSession();
      }
      throw new ApiError(res.status, detail);
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(408, 'Asha took too long to wake up. Please try again.');
    }
    throw new ApiError(0, err instanceof Error ? err.message : 'Network error');
  } finally {
    clearTimeout(timeoutTimer);
    clearTimeout(slowTimer);
    if (markedSlow) {
      inFlightSlowCount = Math.max(0, inFlightSlowCount - 1);
      if (inFlightSlowCount === 0) {
        useAuthStore.getState().setBackendWaking(false);
      }
    }
  }
}

export const coveApi = {
  health: () =>
    request<{ status: string; hospital: string; assistant: string }>('/api/health', {}, 65000),

  // Authentication
  login: (email: string, password: string) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: {
    full_name: string;
    phone: string;
    dob: string;
    email: string;
    password: string;
    preferred_language?: string;
  }) =>
    request<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: AuthUser }>('/api/auth/me'),

  demoAccounts: () => request<{ accounts: AuthUser[] }>('/api/auth/demo-accounts'),

  // Patient endpoints
  patientSummary: () => request<PatientSummaryResponse>('/api/patients/me/summary'),

  createJourney: (payload: { channel?: string; language?: string; patient_id?: string | null }) =>
    request<Journey>('/api/journeys', {
      method: 'POST',
      body: JSON.stringify({
        channel: payload.channel || 'voice',
        language: payload.language || 'auto',
        patient_id: payload.patient_id ?? null,
      }),
    }),

  getJourney: (journeyId: string) => request<JourneyDetailResponse>(`/api/journeys/${journeyId}`),

  postTurn: (
    journeyId: string,
    payload: {
      text: string;
      channel?: string;
      language?: string;
      interrupted_previous?: boolean;
    }
  ) =>
    request<TurnResponse>(`/api/journeys/${journeyId}/turn`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reportBargeIn: (journeyId: string) =>
    request<{ ok: boolean }>(`/api/journeys/${journeyId}/barge-in`, { method: 'POST' }),

  // Voice (ElevenLabs STT & TTS)
  voiceConfig: () => request<VoiceConfig>('/api/voice/config'),

  transcribeAudio: async (fileUri: string, language?: string): Promise<{ text: string; provider: string }> => {
    const token = useAuthStore.getState().token;
    const ext = fileUri.split('.').pop()?.toLowerCase() || 'm4a';

    if (Platform.OS === 'web') {
      const form = new FormData();
      const fileResp = await fetch(fileUri);
      const blob = await fileResp.blob();
      form.append('audio', blob, `recording.${ext}`);
      if (language && language !== 'auto') {
        form.append('language', language);
      }
      const res = await fetch(`${API_BASE_URL}/api/voice/stt`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      if (!res.ok) {
        let msg = `Speech recognition error (${res.status})`;
        try {
          const j = (await res.json()) as { detail?: string };
          msg = j.detail || msg;
        } catch {
          // ignore
        }
        throw new ApiError(res.status, msg);
      }
      return (await res.json()) as { text: string; provider: string };
    }

    const mimeMap: Record<string, string> = {
      m4a: 'audio/mp4',
      mp4: 'audio/mp4',
      aac: 'audio/aac',
      wav: 'audio/wav',
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg',
      caf: 'audio/x-caf',
    };
    const form = new FormData();
    form.append(
      'audio',
      {
        uri: fileUri,
        name: `recording.${ext}`,
        type: mimeMap[ext] || 'audio/mp4',
      } as unknown as Blob
    );
    if (language && language !== 'auto') {
      form.append('language', language);
    }

    return await new Promise<{ text: string; provider: string }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}/api/voice/stt`);
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      xhr.timeout = 60000;
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as { text: string; provider: string });
          } catch {
            reject(new ApiError(xhr.status, 'Invalid STT response from server'));
          }
        } else {
          let msg = `Speech recognition error (${xhr.status})`;
          try {
            const j = JSON.parse(xhr.responseText) as { detail?: string };
            if (j?.detail) msg = j.detail;
          } catch {}
          reject(new ApiError(xhr.status, msg));
        }
      };
      xhr.onerror = () => reject(new ApiError(0, 'Network error uploading audio'));
      xhr.ontimeout = () => reject(new ApiError(408, 'Audio upload timed out'));
      xhr.send(form);
    });
  },

  synthesizeTtsBytes: async (
    text: string,
    language?: string
  ): Promise<{ buffer: ArrayBuffer; contentType: string }> => {
    const token = useAuthStore.getState().token;
    const res = await fetch(`${API_BASE_URL}/api/voice/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ text, language }),
    });
    if (!res.ok) {
      throw new ApiError(res.status, `TTS error (${res.status})`);
    }
    const contentType = res.headers.get('content-type') || 'audio/mpeg';
    const buffer = await res.arrayBuffer();
    return { buffer, contentType };
  },

  rescheduleAppointment: (appointmentId: string, newDate: string, newTime: string) =>
    request<{ ok: boolean; appointment?: Record<string, unknown> }>(
      `/api/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      {
        method: 'POST',
        body: JSON.stringify({ new_date: newDate, new_time: newTime }),
      }
    ),

  cancelAppointment: (appointmentId: string, reason: string) =>
    request<{ ok: boolean }>(
      `/api/appointments/${encodeURIComponent(appointmentId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  // Supervisor endpoints
  listJourneys: (limit = 30) => request<{ journeys: Journey[] }>(`/api/journeys?limit=${limit}`),

  analytics: () => request<AnalyticsSummary>('/api/analytics'),

  hospitalOverview: () => request<HospitalOverviewResponse>('/api/hospital/overview'),

  escalations: () => request<{ escalations: Escalation[] }>('/api/escalations'),

  escalationAction: (
    escalationId: string,
    payload: { action: 'claim' | 'resolve'; staff_name?: string; notes?: string }
  ) =>
    request<{ ok: boolean; escalation: Escalation }>(`/api/escalations/${escalationId}/action`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  triggerOutreach: (payload: { patient_id: string; reason: 'no_show_recovery' | 'prep_reminder' }) =>
    request<{ journey: Journey; initial_message: string; telegram_delivered?: number }>(
      '/api/outreach/trigger',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  auditLogs: (limit = 80) => request<{ audit_logs: AuditLog[] }>(`/api/audit-logs?limit=${limit}`),

  toggleFaultInjection: (toolName: string, enabled: boolean) =>
    request<{ ok: boolean; failing_tools: string[] }>('/api/system/fault-injection', {
      method: 'POST',
      body: JSON.stringify({ tool_name: toolName, enabled }),
    }),

  demoScenarios: () => request<{ scenarios: DemoScenario[] }>('/api/demo/scenarios'),

  // Supervisor Patient Explorer & Takeover
  supervisorPatients: () => request<SupervisorPatientsResponse>('/api/patients'),

  supervisorPatientDetail: (patientId: string, journeyId?: string) =>
    request<SupervisorPatientDetailResponse>(
      `/api/patients/${encodeURIComponent(patientId)}${
        journeyId ? `?journey_id=${encodeURIComponent(journeyId)}` : ''
      }`
    ),

  takeoverEscalation: (
    escalationId: string,
    payload: { staff_name?: string; notes?: string }
  ) =>
    request<{ ok: boolean }>(`/api/escalations/${escalationId}/takeover`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // WebRTC Signaling & Incoming Call Polling
  iceServers: () =>
    request<{ iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> }>(
      '/api/rtc/ice-servers'
    ),

  incomingRtcCall: (patientId: string) =>
    request<IncomingRtcCall>(
      `/api/rtc/incoming?patient_id=${encodeURIComponent(patientId)}`
    ),
};

export function getVoiceWsUrl(journeyId: string): string {
  return `${WS_BASE_URL}/ws/voice/${journeyId}`;
}

export function getGeminiLiveWsUrl(
  journeyId: string,
  language = 'auto',
  voice = 'Aoede'
): string {
  return `${WS_BASE_URL}/ws/live/${encodeURIComponent(journeyId)}?language=${encodeURIComponent(
    language
  )}&voice=${encodeURIComponent(voice)}`;
}

export function getSupervisorWsUrl(): string {
  return `${WS_BASE_URL}/ws/supervisor`;
}

export function getRtcWsUrl(journeyId: string, role: 'staff' | 'patient'): string {
  return `${WS_BASE_URL}/ws/rtc/${encodeURIComponent(journeyId)}?role=${role}`;
}
