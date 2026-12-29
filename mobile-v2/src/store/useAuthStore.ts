import { create } from 'zustand';
import {
  DEFAULT_BACKEND_URL,
  fetchHealth,
  fetchMe,
  initApiClient,
  loginUser,
  registerUser,
  setAuthToken,
  setBackendUrl,
} from '../api/client';
import type { AuthUser, HealthResponse } from '../api/types';

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  backendUrl: string;
  health: HealthResponse | null;
  healthError: string | null;
  bootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    full_name: string;
    phone: string;
    dob: string;
    email: string;
    password: string;
    preferred_language: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  updateBackendUrl: (url: string) => Promise<void>;
  refreshHealth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  loading: true,
  backendUrl: DEFAULT_BACKEND_URL,
  health: null,
  healthError: null,

  bootstrap: async () => {
    set({ loading: true });
    try {
      const { token, baseUrl } = await initApiClient();
      set({ backendUrl: baseUrl });
      await get().refreshHealth();
      if (token) {
        try {
          const { user } = await fetchMe();
          set({ user, loading: false });
          return;
        } catch {
          await setAuthToken(null);
        }
      }
      set({ user: null, loading: false });
    } catch {
      set({ user: null, loading: false });
    }
  },

  refreshHealth: async () => {
    try {
      const health = await fetchHealth();
      set({ health, healthError: null });
    } catch (err) {
      set({
        health: null,
        healthError: err instanceof Error ? err.message : 'Backend unreachable',
      });
    }
  },

  updateBackendUrl: async (url: string) => {
    const clean = await setBackendUrl(url);
    set({ backendUrl: clean });
    await get().refreshHealth();
  },

  login: async (email: string, password: string) => {
    const res = await loginUser(email, password);
    await setAuthToken(res.token);
    set({ user: res.user });
  },

  register: async (payload) => {
    const res = await registerUser(payload);
    await setAuthToken(res.token);
    set({ user: res.user });
  },

  logout: async () => {
    await setAuthToken(null);
    set({ user: null });
  },
}));
