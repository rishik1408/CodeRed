import { WS_BASE_URL } from '@/constants/theme';

export function getVoiceWsUrl(journeyId: string): string {
  return `${WS_BASE_URL}/ws/voice/${encodeURIComponent(journeyId)}`;
}

export function getGeminiLiveWsUrl(journeyId: string, language = 'auto', voice = 'Aoede'): string {
  const query = `language=${encodeURIComponent(language)}&voice=${encodeURIComponent(voice)}`;
  return `${WS_BASE_URL}/ws/live/${encodeURIComponent(journeyId)}?${query}`;
}

export function getSupervisorWsUrl(): string {
  return `${WS_BASE_URL}/ws/supervisor`;
}

export function getRtcWsUrl(journeyId: string, role: 'staff' | 'patient'): string {
  return `${WS_BASE_URL}/ws/rtc/${encodeURIComponent(journeyId)}?role=${role}`;
}
