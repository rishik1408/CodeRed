import React, { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, PhoneCall, Send, UserCheck } from 'lucide-react-native';

import { coveApi } from '@/api/client';
import { dayAndTime, errorText, words } from '@/lib';
import type { Escalation, PatientProfile } from '@/types/api';
import { Badge, Button, Field, Kicker, Notice, QueryState, Sheet, Span, Text, statusTone } from '@/ui/kit';

import { useStaffStore } from './StaffSession';
import { useStaffSession } from './context';
import { Transcript } from './widgets';

type Action = 'claim' | 'resolve' | 'deescalate';

export const isClosed = (e: Escalation) => e.status === 'RESOLVED' || e.status === 'DEESCALATED';

function triggers(json: string): string[] {
  try {
    const list = JSON.parse(json || '[]') as unknown;
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

export function EscalationCard({
  escalation: e,
  patient,
}: {
  escalation: Escalation;
  patient?: PatientProfile;
}) {
  const session = useStaffSession();
  const calling = useStaffStore((s) => s.call.phase !== 'idle' && s.call.phase !== 'error');
  const [action, setAction] = useState<Action | null>(null);
  const [review, setReview] = useState(false);
  const [sending, setSending] = useState(false);
  const closed = isClosed(e);
  const critical = e.urgency === 'CRITICAL';
  const name = patient?.full_name ?? 'Unidentified caller';

  return (
    <View
      className={`gap-3 rounded-2xl border-2 bg-white p-4 ${
        closed ? 'border-mauve/20' : critical ? 'border-alert/60' : 'border-warning/50'
      }`}
    >
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1 flex-row flex-wrap items-center gap-2">
          <Badge label={e.urgency} tone={critical ? 'urgent' : 'warning'} />
          <Text className="font-mono text-[12px] text-mauve-text">{e.escalation_id}</Text>
        </View>
        <Badge label={words(e.status)} tone={statusTone(e.status)} />
      </View>

      <View>
        <Text className="font-display-bold text-lg">{name}</Text>
        <Text className="font-mono text-[12px] text-mauve-text">
          {[e.patient_id, patient?.phone, dayAndTime(e.created_at)].filter(Boolean).join(' · ')}
        </Text>
      </View>

      <View className={`rounded-xl border-l-4 p-3 ${critical ? 'border-alert bg-alert/10' : 'border-warning bg-warning/10'}`}>
        <Kicker className={critical ? 'text-alert' : 'text-warning-text'}>Escalation cause</Kicker>
        <Text className="mt-1 font-semibold text-[14px] leading-5">{e.reason}</Text>
        {triggers(e.matched_triggers_json).length ? (
          <View className="mt-2 flex-row flex-wrap gap-1.5">
            {triggers(e.matched_triggers_json).map((t) => (
              <Badge key={t} label={t} tone={critical ? 'urgent' : 'warning'} />
            ))}
          </View>
        ) : null}
      </View>

      {e.summary ? (
        <Text className="text-[14px] leading-5">
          <Span className="font-semibold text-plum">Clinical summary: </Span>
          {e.summary}
        </Text>
      ) : null}
      <Text className="text-[13px] text-mauve-text">
        Assigned to {e.assigned_staff || 'nobody yet'}
        {e.staff_notes ? `. ${e.staff_notes}` : ''}
      </Text>

      <View className="flex-row flex-wrap gap-2">
        {!closed ? (
          <>
            <Button
              size="sm"
              tone="danger"
              icon={PhoneCall}
              label="Call Patient"
              disabled={calling}
              onPress={() => session.callPatient(e.journey_id, name)}
            />
            {e.status === 'OPEN' ? (
              <Button size="sm" tone="plum" icon={UserCheck} label="Claim" onPress={() => setAction('claim')} />
            ) : null}
            <Button
              size="sm"
              tone="sand"
              icon={Send}
              label="Send to Desk"
              busy={sending}
              onPress={async () => {
                setSending(true);
                await session.takeoverInDesk(e.escalation_id);
                setSending(false);
              }}
            />
            <Button size="sm" tone="ghost" icon={Check} label="De-escalate" onPress={() => setAction('deescalate')} />
            <Button size="sm" tone="ghost" icon={Check} label="Resolve" onPress={() => setAction('resolve')} />
          </>
        ) : null}
        <Button size="sm" tone="ghost" icon={Eye} label="Transcript" onPress={() => setReview(true)} />
      </View>

      {action ? (
        <ActionSheet escalation={e} action={action} onClose={() => setAction(null)} />
      ) : null}
      <TranscriptSheet journeyId={review ? e.journey_id : null} onClose={() => setReview(false)} />
    </View>
  );
}

const ACTIONS: Record<Action, { title: string; done: string; note: string }> = {
  claim: { title: 'Claim escalation', done: 'Claimed', note: 'Escalation claimed by supervisor.' },
  resolve: { title: 'Resolve escalation', done: 'Resolved', note: 'Clinical triage resolve logged.' },
  deescalate: {
    title: 'De-escalate',
    done: 'De-escalated',
    note: 'De-escalated by supervisor — restored to active AI concierge care.',
  },
};

function ActionSheet({
  escalation,
  action,
  onClose,
}: {
  escalation: Escalation;
  action: Action;
  onClose: () => void;
}) {
  const session = useStaffSession();
  const queries = useQueryClient();
  const staffName = useStaffStore((s) => s.staffName);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = ACTIONS[action];

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await coveApi.escalationAction(escalation.escalation_id, {
        action,
        staff_name: staffName.trim() || 'Shift Supervisor',
        notes: notes.trim() || a.note,
      });
      for (const key of ['escalations', 'desk', 'patients', 'analytics']) {
        void queries.invalidateQueries({ queryKey: [key] });
      }
      session.notify('success', `${a.done} ${escalation.escalation_id}.`);
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={a.title}
      subtitle={escalation.escalation_id}
      footer={
        <>
          <Button label="Cancel" tone="ghost" className="flex-1" disabled={busy} onPress={onClose} />
          <Button label="Confirm & Log" className="flex-1" busy={busy} onPress={() => void submit()} />
        </>
      }
    >
      {action === 'deescalate' ? (
        <Notice
          tone="success"
          text="This clears the alert and hands the patient back to Asha's normal care."
        />
      ) : null}
      <Field label="Your name" value={staffName} onChangeText={(v) => session.setStaffName(v)} />
      <Field
        label="Disposition and triage notes"
        value={notes}
        onChangeText={setNotes}
        multiline
        placeholder="What was done, or what the callback covered"
      />
      {error ? <Notice tone="error" text={error} /> : null}
    </Sheet>
  );
}

export function TranscriptSheet({
  journeyId,
  onClose,
}: {
  journeyId: string | null;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['journey', journeyId],
    queryFn: () => coveApi.getJourney(journeyId!),
    enabled: journeyId != null,
  });
  return (
    <Sheet
      open={journeyId != null}
      onClose={onClose}
      title="Call transcript"
      subtitle={
        query.data
          ? `${query.data.journey.journey_id} · ${words(query.data.journey.current_state)}`
          : (journeyId ?? undefined)
      }
    >
      <QueryState query={query}>
        <Transcript turns={query.data?.turns ?? []} />
      </QueryState>
    </Sheet>
  );
}
