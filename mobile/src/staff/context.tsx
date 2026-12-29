import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { coveApi } from '@/api/client';
import type { AuthUser } from '@/types/api';

import { StaffSession } from './StaffSession';

const SessionContext = createContext<StaffSession | null>(null);

export function StaffSessionProvider({ user, children }: { user: AuthUser; children: React.ReactNode }) {
  const queries = useQueryClient();
  const [session, setSession] = useState<StaffSession | null>(null);
  useEffect(() => {
    const next = new StaffSession(user, queries);
    next.start();
    // The session owns sockets and audio, so it is made here, where it can be disposed of.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession(next);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') next.onForeground();
    });
    return () => {
      sub.remove();
      next.dispose();
    };
  }, [user, queries]);
  if (!session) return null;
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useStaffSession(): StaffSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useStaffSession must be used inside StaffSessionProvider');
  return session;
}

export const useEscalations = () =>
  useQuery({ queryKey: ['escalations'], queryFn: coveApi.escalations });
export const useAnalytics = () => useQuery({ queryKey: ['analytics'], queryFn: coveApi.analytics });
export const useHospital = () => useQuery({ queryKey: ['hospital'], queryFn: coveApi.hospitalOverview });
export const usePatients = () =>
  useQuery({ queryKey: ['patients'], queryFn: coveApi.supervisorPatients });
export const useDesk = () => useQuery({ queryKey: ['desk'], queryFn: coveApi.deskQueue });
export const useAudit = () =>
  useQuery({ queryKey: ['audit'], queryFn: () => coveApi.auditLogs(80) });
export const useEvals = () =>
  useQuery({ queryKey: ['evals'], queryFn: coveApi.latestEvals, staleTime: Infinity });
