import type { LanguagePref } from '@/store/useAuthStore';

type Lang = 'en' | 'hi' | 'kn';

/** In auto mode the labels follow the script of the latest message, as on the web. */
export function activeLanguage(preference: LanguagePref, latest: string): Lang {
  if (preference !== 'auto') return preference;
  if (/[\u0900-\u097F]/.test(latest)) return 'hi';
  if (/[\u0C80-\u0CFF]/.test(latest)) return 'kn';
  return 'en';
}

export const VOICE_TEXT: Record<Lang, Record<string, string>> = {
  en: {
    listening: 'Listening',
    speaking: 'Speaking',
    processing: 'Processing',
    tap: 'Tap to Speak',
    muted: 'Muted',
    call: 'On a call',
    connecting: 'Connecting Asha Live…',
    executing: 'Executing your request…',
    reconnecting: 'Reconnecting to Asha…',
    held: 'Paused for another call. Asha will continue after it.',
  },
  hi: {
    listening: 'सुन रही हूँ',
    speaking: 'बोल रही हूँ',
    processing: 'प्रोसेसिंग',
    tap: 'बोलने के लिए टैप करें',
    muted: 'म्यूट',
    call: 'कॉल चालू है',
    connecting: 'आशा लाइव से जुड़ रहे हैं…',
    executing: 'आपका अनुरोध प्रोसेस किया जा रहा है…',
    reconnecting: 'आशा से दोबारा जुड़ रहे हैं…',
    held: 'दूसरी कॉल के कारण रुका है। उसके बाद आशा जारी रखेगी।',
  },
  kn: {
    listening: 'ಕೇಳುತ್ತಿದೆ',
    speaking: 'ಮಾತನಾಡುತ್ತಿದೆ',
    processing: 'ಪ್ರಕ್ರಿಯೆ',
    tap: 'ಮಾತನಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
    muted: 'ಮ್ಯೂಟ್',
    call: 'ಕರೆಯಲ್ಲಿದೆ',
    connecting: 'ಆಶಾ ಲೈವ್‌ಗೆ ಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ…',
    executing: 'ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸಲಾಗುತ್ತಿದೆ…',
    reconnecting: 'ಆಶಾಗೆ ಮತ್ತೆ ಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ…',
    held: 'ಇನ್ನೊಂದು ಕರೆಯಿಂದಾಗಿ ನಿಲ್ಲಿಸಲಾಗಿದೆ. ನಂತರ ಆಶಾ ಮುಂದುವರಿಸುತ್ತಾಳೆ.',
  },
};

export const LANGUAGES = [
  { id: 'en', label: 'EN' },
  { id: 'auto', label: 'Auto' },
  { id: 'hi', label: 'हिंदी' },
  { id: 'kn', label: 'ಕನ್ನಡ' },
] as const;

export const QUICK_ASKS = [
  { label: 'Book Orthopedics Visit', text: 'I need to book an Orthopedics appointment tomorrow at 10:30 AM.' },
  { label: 'Check My Lab Reports', text: 'Can you check my lab report status?' },
  {
    label: 'Reschedule Appointment',
    text: 'Namaste, mujhe apni Cardiology appointment Friday ko shift karni hai.',
  },
  {
    label: 'Fasting Prep Guide',
    text: 'Mera fasting lipid profile test hai, khali pet kya allowed hai?',
  },
  { label: 'Connect Triage Nurse', text: 'Please connect me to a nurse right now.' },
] as const;
