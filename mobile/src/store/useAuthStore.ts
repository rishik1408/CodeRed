import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

import type { AuthUser } from '@/types/api';

const TOKEN_KEY = 'cove_jwt_token';
const USER_KEY = 'cove_auth_user';
const LANG_KEY = 'cove_preferred_lang';
const VOICE_KEY = 'cove_voice_replies';

export type LanguagePref = 'auto' | 'en' | 'hi' | 'kn';

async function saveItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // ignore storage errors on restricted web origins
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function readItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function removeItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  isHydrated: boolean;
  preferredLanguage: LanguagePref;
  voiceRepliesEnabled: boolean;
  backendWaking: boolean;
  backendWarm: boolean;
  hydrate: () => Promise<void>;
  setSession: (token: string, user: AuthUser) => Promise<void>;
  clearSession: () => Promise<void>;
  setPreferredLanguage: (lang: LanguagePref) => Promise<void>;
  setVoiceRepliesEnabled: (enabled: boolean) => Promise<void>;
  setBackendWaking: (waking: boolean) => void;
  setBackendWarm: (warm: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: null,
  isHydrated: false,
  preferredLanguage: 'auto',
  voiceRepliesEnabled: true,
  backendWaking: false,
  backendWarm: false,

  hydrate: async () => {
    try {
      const [token, userJson, lang, voicePref] = await Promise.all([
        readItem(TOKEN_KEY),
        readItem(USER_KEY),
        readItem(LANG_KEY),
        readItem(VOICE_KEY),
      ]);
      const parsedUser = userJson ? (JSON.parse(userJson) as AuthUser) : null;
      const normalizedLang: LanguagePref =
        lang === 'en' || lang === 'hi' || lang === 'kn' || lang === 'auto'
          ? lang
          : 'auto';
      set({
        token: token || null,
        user: parsedUser,
        preferredLanguage: normalizedLang,
        voiceRepliesEnabled: voicePref !== 'false',
        isHydrated: true,
      });
    } catch {
      set({ token: null, user: null, isHydrated: true });
    }
  },

  setSession: async (token, user) => {
    await Promise.all([
      saveItem(TOKEN_KEY, token),
      saveItem(USER_KEY, JSON.stringify(user)),
    ]);
    set({ token, user });
  },

  clearSession: async () => {
    await Promise.all([removeItem(TOKEN_KEY), removeItem(USER_KEY)]);
    set({ token: null, user: null });
  },

  setPreferredLanguage: async (preferredLanguage) => {
    await saveItem(LANG_KEY, preferredLanguage);
    set({ preferredLanguage });
  },

  setVoiceRepliesEnabled: async (voiceRepliesEnabled) => {
    await saveItem(VOICE_KEY, String(voiceRepliesEnabled));
    set({ voiceRepliesEnabled });
  },

  setBackendWaking: (backendWaking) => set({ backendWaking }),
  setBackendWarm: (backendWarm) => set({ backendWarm }),
}));
