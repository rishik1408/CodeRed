import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';

import type { Doctor, Journey } from '@/types/api';

export type CareType = 'OPD' | 'IPD';

/** The same rule as the web explorer: an explicit slot wins, then escalations and ward words. */
export function journeyCareType(journey: Journey | null | undefined, openEscalations = 0): CareType {
  if (!journey) return openEscalations > 0 ? 'IPD' : 'OPD';
  const slots = journey.slots ?? {};
  const explicit = String(slots.care_type || slots.visit_type || slots.admission_type || '').toUpperCase();
  if (explicit === 'IPD' || explicit === 'INPATIENT') return 'IPD';
  if (explicit === 'OPD' || explicit === 'OUTPATIENT') return 'OPD';
  const text = `${journey.intent || ''} ${slots.department || ''} ${slots.ward || ''} ${slots.room_no || ''}`;
  return journey.current_state === 'ESCALATED_TO_HUMAN' ||
    openEscalations > 0 ||
    /\b(ipd|inpatient|ward|icu|ccu|nicu|admit|admission|emergency|bed|ot|surgery)\b/i.test(text)
    ? 'IPD'
    : 'OPD';
}

export type RosterDoctor = Pick<Doctor, 'doctor_id' | 'name' | 'department' | 'room_no' | 'available_days'> & {
  consultation_fee?: number;
  phone?: string;
  care: CareType;
};

/** The web app shows these three when the hospital data lists no inpatient doctors. */
const IPD_DOCTORS: RosterDoctor[] = [
  {
    doctor_id: 'DOC-IPD-101',
    name: 'Dr. Vikramaditya Rao',
    department: 'Critical Care & ICU',
    room_no: 'ICU Ward B-2',
    available_days: '24x7 Duty',
    phone: '+91-80-4100-2201',
    care: 'IPD',
  },
  {
    doctor_id: 'DOC-IPD-102',
    name: 'Dr. Meenakshi Iyer',
    department: 'Inpatient Surgery Ward',
    room_no: 'IPD Ward 4A',
    available_days: 'Mon-Sun',
    phone: '+91-80-4100-2202',
    care: 'IPD',
  },
  {
    doctor_id: 'DOC-IPD-103',
    name: 'Dr. Arjun Deshmukh',
    department: 'Emergency & Trauma IPD',
    room_no: 'IPD Trauma Bay 1',
    available_days: '24x7 Duty',
    phone: '+91-80-4100-2203',
    care: 'IPD',
  },
];

export const HOSPITAL_SWITCHBOARD = '+91-80-4100-2100';

export function roster(doctors: Doctor[]): RosterDoctor[] {
  const list: RosterDoctor[] = doctors.map((d) => ({
    ...d,
    care: /\b(ipd|inpatient|ward|icu|ccu|nicu|trauma|emergency|surgery|critical)\b/i.test(
      `${d.room_no} ${d.department}`
    )
      ? 'IPD'
      : 'OPD',
  }));
  return list.some((d) => d.care === 'IPD') ? list : [...list, ...IPD_DOCTORS];
}

const KEY = 'cove_patient_care';

interface CareState {
  overrides: Record<string, CareType>;
  /** When a patient was discharged from a ward, by patient id. */
  discharged: Record<string, string>;
  load(): Promise<void>;
  admit(patientId: string): Promise<void>;
  discharge(patientId: string): Promise<void>;
}

async function save(state: Pick<CareState, 'overrides' | 'discharged'>) {
  const raw = JSON.stringify({ overrides: state.overrides, discharged: state.discharged });
  if (Platform.OS === 'web') window.localStorage.setItem(KEY, raw);
  else await SecureStore.setItemAsync(KEY, raw);
}

/** Ward moves made by a nurse. The backend has no field for them, so like the web they stay local. */
export const useCareStore = create<CareState>((set, get) => ({
  overrides: {},
  discharged: {},
  load: async () => {
    try {
      const raw =
        Platform.OS === 'web' ? window.localStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY);
      if (raw) set(JSON.parse(raw) as Pick<CareState, 'overrides' | 'discharged'>);
    } catch {
      // Start without ward moves.
    }
  },
  admit: async (patientId) => {
    const { [patientId]: _gone, ...discharged } = get().discharged;
    set({ overrides: { ...get().overrides, [patientId]: 'IPD' }, discharged });
    await save(get());
  },
  discharge: async (patientId) => {
    set({
      overrides: { ...get().overrides, [patientId]: 'OPD' },
      discharged: { ...get().discharged, [patientId]: new Date().toISOString() },
    });
    await save(get());
  },
}));
