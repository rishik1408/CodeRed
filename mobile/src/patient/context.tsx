import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { coveApi } from '@/api/client';
import type { AuthUser } from '@/types/api';

import { PatientSession, usePatientStore } from './PatientSession';

const SessionContext = createContext<PatientSession | null>(null);

export function PatientSessionProvider({
  user,
  children,
}: {
  user: AuthUser;
  children: React.ReactNode;
}) {
  const [session, setSession] = useState<PatientSession | null>(null);
  const queries = useQueryClient();
  const recordsVersion = usePatientStore((s) => s.recordsVersion);

  useEffect(() => {
    const next = new PatientSession(user);
    next.start();
    // The session owns sockets and audio, so it is made here, where it can be disposed of.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession(next);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') next.onForeground();
      else if (state === 'background') next.onBackground();
    });
    return () => {
      sub.remove();
      next.dispose();
    };
  }, [user]);

  useEffect(() => {
    if (recordsVersion === 0) return;
    const id = setTimeout(() => void queries.invalidateQueries({ queryKey: ['summary'] }), 400);
    return () => clearTimeout(id);
  }, [recordsVersion, queries]);

  if (!session) return null;
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function usePatientSession(): PatientSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error('usePatientSession must be used inside PatientSessionProvider');
  return session;
}

export function useSummary() {
  return useQuery({ queryKey: ['summary'], queryFn: coveApi.patientSummary });
}
