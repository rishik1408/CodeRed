import type { QueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { create } from 'zustand';

import { coveApi } from '@/api/client';
import { EventSocket, type ServerEvent } from '@/api/EventSocket';
import { getSupervisorWsUrl } from '@/api/urls';
import { RtcCall, type CallState } from '@/rtc/RtcCall';
import type { AuthUser, DemoScenario, DeskQueueItem, Escalation } from '@/types/api';

export interface StaffState {
  online: boolean;
  call: CallState;
  /** The newest alert, shown over every tab until dismissed. */
  alert: { id: string; kind: 'escalation' | 'desk'; title: string; detail: string } | null;
  notice: { tone: 'success' | 'error'; text: string } | null;
  /** The name written on claims, notes and calls. */
  staffName: string;
  scenario: { id: string; step: number; total: number } | null;
}

const initial = (): StaffState => ({
  online: false,
  call: new RtcCall('staff', () => undefined).getState(),
  alert: null,
  notice: null,
  staffName: '',
  scenario: null,
});

export const useStaffStore = create<StaffState>(initial);
const get = useStaffStore.getState;
const set = useStaffStore.setState;

/** React Query keys touched by each server event. Unlisted events are ignored. */
const REFRESH: Record<string, string[]> = {
  journey_created: ['patients', 'analytics'],
  journey_updated: ['patients', 'patient', 'journey', 'analytics'],
  turn_complete: ['patients', 'patient', 'journey', 'analytics', 'audit'],
  escalation_alert: ['escalations', 'patients', 'patient', 'journey', 'analytics', 'audit'],
  escalation_updated: ['escalations', 'patients', 'patient', 'journey', 'desk', 'analytics', 'audit'],
  desk_takeover_queued: ['desk', 'escalations'],
  desk_queue_updated: ['desk', 'escalations'],
  outreach_triggered: ['hospital', 'patients', 'audit'],
  fault_injection_changed: ['hospital', 'audit'],
  appointment_updated: ['hospital', 'patient', 'analytics'],
  medicore_synced: ['hospital', 'patients'],
  rtc_call_started: ['audit'],
  rtc_call_ended: ['audit'],
};

/** Everything a signed-in staff member shares between tabs: live events, alerts and one call. */
export class StaffSession {
  private events: EventSocket | null = null;
  private call: RtcCall;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private stale = new Set<string>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    user: AuthUser,
    private readonly queries: QueryClient
  ) {
    set({ ...initial(), staffName: `${user.full_name} (${ROLE_DESK[user.role] ?? 'Staff'})` });
    this.call = new RtcCall('staff', (call) => set({ call }));
  }

  start() {
    this.events = new EventSocket(
      getSupervisorWsUrl(),
      (event) => this.onEvent(event),
      (online, again) => {
        set({ online });
        if (online && again) void this.queries.invalidateQueries();
      }
    );
  }

  dispose() {
    this.disposed = true;
    this.events?.close();
    this.call.dispose();
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    if (this.flushTimer) clearTimeout(this.flushTimer);
    set(initial());
  }

  onForeground() {
    this.events?.wake();
  }

  private onEvent({ type, payload = {} }: ServerEvent) {
    for (const key of REFRESH[type] ?? []) this.stale.add(key);
    // A conversation sends bursts of events; one refresh covers a burst.
    if (this.stale.size && !this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        for (const key of this.stale) void this.queries.invalidateQueries({ queryKey: [key] });
        this.stale.clear();
      }, 500);
    }
    if (type === 'escalation_alert') {
      const esc = payload as unknown as Escalation;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      set({
        alert: {
          id: esc.escalation_id,
          kind: 'escalation',
          title: `${esc.urgency} escalation`,
          detail: esc.reason,
        },
      });
    } else if (type === 'desk_takeover_queued') {
      const item = payload as unknown as DeskQueueItem;
      set({
        alert: {
          id: item.queue_id,
          kind: 'desk',
          title: 'New case for the desk',
          detail: `${item.patient_name}: ${item.reason}`,
        },
      });
    }
  }

  dismissAlert() {
    set({ alert: null });
  }

  notify(tone: 'success' | 'error', text: string) {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    set({ notice: { tone, text } });
    this.noticeTimer = setTimeout(() => set({ notice: null }), 6000);
  }

  dismissNotice() {
    set({ notice: null });
  }

  setStaffName(staffName: string) {
    set({ staffName });
  }

  callPatient(journeyId: string, patientName: string) {
    if (this.call.busy) return;
    void this.call.start(journeyId, get().staffName, patientName);
  }

  endCall() {
    this.call.end();
  }

  toggleCallMute() {
    this.call.toggleMute();
  }

  setCallSpeaker(on: boolean) {
    this.call.setSpeaker(on);
  }

  dismissCall() {
    this.call.clearNotice();
  }

  async takeoverInDesk(escalationId: string) {
    try {
      const res = await coveApi.takeoverInDesk(escalationId, {
        staff_name: get().staffName,
        notes: 'Queued for Reception Desk takeover from Supervisor Portal',
      });
      this.notify(
        'success',
        res.desk_busy
          ? `The front desk is on a call. ${escalationId} is number ${res.queue_position} in the queue.`
          : `${escalationId} was sent to the reception desk.`
      );
    } catch (err) {
      this.notify('error', err instanceof Error ? err.message : 'Could not reach the desk queue.');
    }
    void this.queries.invalidateQueries({ queryKey: ['desk'] });
    void this.queries.invalidateQueries({ queryKey: ['escalations'] });
  }

  /** Plays a scripted caller through the real backend so staff can watch the dashboards react. */
  async runScenario(scenario: DemoScenario) {
    if (get().scenario) return;
    const total = scenario.turns.length;
    set({ scenario: { id: scenario.id, step: 0, total } });
    try {
      const channel = scenario.channel || 'voice';
      const journey = await coveApi.createJourney({ channel, language: scenario.language });
      for (let i = 0; i < total && !this.disposed; i++) {
        set({ scenario: { id: scenario.id, step: i + 1, total } });
        await coveApi.postTurn(journey.journey_id, {
          text: scenario.turns[i],
          channel,
          language: scenario.language,
        });
        await new Promise((r) => setTimeout(r, 1200));
      }
      if (!this.disposed) this.notify('success', `"${scenario.title}" finished as ${journey.journey_id}.`);
    } catch (err) {
      if (!this.disposed) {
        this.notify('error', err instanceof Error ? err.message : 'The scenario stopped early.');
      }
    } finally {
      if (!this.disposed) set({ scenario: null });
    }
  }
}

const ROLE_DESK: Record<string, string> = {
  staff: 'Front Desk',
  nurse: 'Triage',
  admin: 'Operations',
};
