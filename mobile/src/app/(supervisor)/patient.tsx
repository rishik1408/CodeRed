import React, { useState } from 'react';
import { BackHandler, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Bell, CalendarClock, Check, FileText, PhoneCall, Send, Wrench } from 'lucide-react-native';

import { coveApi } from '@/api/client';
import { Page } from '@/components/Screen';
import { WORKFLOW_STAGES, stageProgress } from '@/constants/theme';
import { dayAndTime, rupees, slotDate, words } from '@/lib';
import { isClosed } from '@/staff/EscalationCard';
import { StaffBanners, StaffHeader } from '@/staff/StaffHeader';
import { useStaffStore } from '@/staff/StaffSession';
import { journeyCareType, useCareStore } from '@/staff/careType';
import { useStaffSession } from '@/staff/context';
import { AuditList, Item, Section, StatusBadge, Transcript } from '@/staff/widgets';
import { useAuthStore } from '@/store/useAuthStore';
import type { Journey } from '@/types/api';
import { Badge, Button, Card, CardHeader, Chips, Empty, Kicker, Notice, QueryState, Segmented, Text } from '@/ui/kit';

/** Slots that only the machine reads, or that the profile already shows. */
const HIDDEN_SLOTS = new Set([
  'existing_appointments', 'offered_slots', 'gemini_plan', 'full_name', 'name', 'patient_id', 'uhid',
  'phone', 'phone_masked', 'dob', 'date_of_birth', 'insurance_tpa', 'gender', 'preferred_language',
  'language', 'allergies',
]);

export default function PatientScreen() {
  const { id, journey: journeyParam } = useLocalSearchParams<{ id?: string; journey?: string }>();
  return <Detail key={id ?? journeyParam} patientId={id} journeyParam={journeyParam} />;
}

function Detail({ patientId, journeyParam }: { patientId?: string; journeyParam?: string }) {
  const session = useStaffSession();
  const nurse = useAuthStore((s) => s.user?.role === 'nurse');
  const calling = useStaffStore((s) => s.call.phase !== 'idle' && s.call.phase !== 'error');
  const care = useCareStore();
  const [picked, setPicked] = useState<string | undefined>();
  const [tab, setTab] = useState<'chat' | 'records' | 'tools'>(nurse ? 'records' : 'chat');

  const linked = useQuery({
    queryKey: ['patient', patientId, picked],
    queryFn: () => coveApi.supervisorPatientDetail(patientId!, picked),
    enabled: Boolean(patientId),
    placeholderData: (previous) => previous,
  });
  const unlinked = useQuery({
    queryKey: ['journey', journeyParam],
    queryFn: () => coveApi.getJourney(journeyParam!),
    enabled: !patientId && Boolean(journeyParam),
  });
  const query = patientId ? linked : unlinked;

  const back = () => router.navigate('/(supervisor)/patients');
  useFocusEffect(
    React.useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        router.navigate('/(supervisor)/patients');
        return true;
      });
      return () => sub.remove();
    }, [])
  );

  const p = linked.data?.patient;
  const journey = patientId ? (linked.data?.selected_journey ?? null) : (unlinked.data?.journey ?? null);
  const source = patientId ? linked.data : unlinked.data;
  const escalation = source?.escalations.find((e) => !isClosed(e));
  const name = p?.full_name ?? String(journey?.slots?.full_name || 'Unidentified caller');
  const careId = patientId ?? journey?.journey_id;
  const careType = (careId && care.overrides[careId]) || journeyCareType(journey, escalation ? 1 : 0);
  const discharged = careId ? care.discharged[careId] : undefined;

  return (
    <Page
      header={<StaffHeader />}
      banner={<StaffBanners />}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <Button label="All patients" icon={ArrowLeft} tone="ghost" size="sm" className="self-start" onPress={back} />
      <QueryState query={query}>
        <Card>
          <View className="flex-row items-start justify-between gap-3">
            <Text accessibilityRole="header" className="flex-1 font-display-bold text-2xl">
              {name}
            </Text>
            <Badge label={careType} tone={careType === 'IPD' ? 'warning' : 'neutral'} />
          </View>
          <Text className="mt-1 text-[14px] leading-5 text-mauve-text">
            {p
              ? [p.patient_id, p.phone, `DOB ${p.dob}`, p.gender, p.insurance_tpa || 'Self-Pay']
                  .filter(Boolean)
                  .join(' · ')
              : journey?.journey_id}
          </Text>
          {p?.allergies ? (
            <View className="mt-2">
              <Badge label={`Allergies: ${p.allergies}`} tone={/none|nil/i.test(p.allergies) ? 'neutral' : 'urgent'} />
            </View>
          ) : null}
          {discharged ? (
            <Text className="mt-2 text-[13px] text-success">Discharged {dayAndTime(discharged)}</Text>
          ) : null}
          <View className="mt-4 flex-row flex-wrap gap-2">
            {journey ? (
              <Button
                size="sm"
                tone={escalation ? 'danger' : 'plum'}
                icon={PhoneCall}
                label={escalation ? 'Join Escalated Call' : 'Call Patient'}
                disabled={calling}
                onPress={() => session.callPatient(journey.journey_id, name)}
              />
            ) : null}
            {escalation ? (
              <Button
                size="sm"
                tone="sand"
                icon={Send}
                label="Send to Desk"
                onPress={() => void session.takeoverInDesk(escalation.escalation_id)}
              />
            ) : null}
            {nurse && careId ? (
              careType === 'IPD' ? (
                <Button size="sm" tone="ghost" label="Discharge" onPress={() => void care.discharge(careId)} />
              ) : (
                <Button size="sm" tone="ghost" label="Move to IPD" onPress={() => void care.admit(careId)} />
              )
            ) : null}
          </View>
          {nurse ? (
            <Text className="mt-2 text-[13px] text-mauve-text">Ward changes are kept on this phone only.</Text>
          ) : null}
        </Card>

        <Journeys journeys={linked.data?.journeys ?? []} current={journey} onPick={setPicked} />
        {escalation ? (
          <Notice
            tone="error"
            text={`Escalated to staff [${escalation.urgency}]: ${escalation.reason} (${words(escalation.status)})`}
          />
        ) : null}

        {/* As on the web, nurses work from the record and the desk from the conversation. */}
        {!nurse ? (
          <Segmented
            label="Details"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'chat', label: `Chat (${source?.turns.length ?? 0})` },
              { id: 'tools', label: 'AI Tools' },
              { id: 'records', label: 'Records' },
            ]}
          />
        ) : null}
        {tab === 'chat' ? (
          <Card>
            <Transcript turns={source?.turns ?? []} />
          </Card>
        ) : null}
        {tab === 'tools' ? (
          <>
            <Section icon={Wrench} title="Tool calls" count={source?.tool_calls.length ?? 0} startOpen>
              {source?.tool_calls.length ? null : <Empty text="No tools were used in this session yet." />}
              {source?.tool_calls.map((t, i) => (
                <Item key={t.call_id ?? i}>
                  <Text className="font-mono-semibold text-[12px] text-plum">{t.tool_name}</Text>
                  <Text className="font-mono text-[11px] text-mauve-text">
                    {t.status} · {Math.round(t.latency_ms ?? 0)}ms · {dayAndTime(t.created_at)}
                  </Text>
                  <Text selectable numberOfLines={6} className="font-mono text-[12px] leading-[18px]">
                    {t.masked_args_json}
                  </Text>
                </Item>
              ))}
            </Section>
            <Section icon={FileText} title="Audit trail" count={source?.audit_logs?.length ?? 0}>
              <AuditList logs={source?.audit_logs ?? []} />
            </Section>
          </>
        ) : null}
        {tab === 'records' ? <Records data={linked.data} /> : null}
      </QueryState>
    </Page>
  );
}

function Journeys({
  journeys,
  current,
  onPick,
}: {
  journeys: Journey[];
  current: Journey | null;
  onPick: (id: string) => void;
}) {
  const progress = stageProgress(current?.current_state);
  const facts = Object.entries({ ...current?.slots, ...current?.intake })
    .filter(([k, v]) => !HIDDEN_SLOTS.has(k) && v != null && typeof v !== 'object' && String(v).trim() !== '')
    .slice(0, 8);
  return (
    <Card>
      <CardHeader
        title="How far Asha has taken this patient"
        right={
          current ? (
            <Badge
              label={progress.escalated ? 'Escalated' : `${progress.percent}%`}
              tone={progress.escalated ? 'urgent' : 'neutral'}
            />
          ) : null
        }
      />
      {!current ? (
        <Text className="text-[14px] leading-5 text-mauve-text">
          This patient has hospital records on file, but no AI call or chat yet.
        </Text>
      ) : (
        <View className="gap-3">
          {journeys.length > 1 ? (
            <Chips
              value={current.journey_id}
              onChange={onPick}
              options={journeys.map((j) => ({
                id: j.journey_id,
                label: `${dayAndTime(j.updated_at)} · ${j.turn_count} turns`,
              }))}
            />
          ) : null}
          {!progress.escalated ? (
            <View className="flex-row flex-wrap gap-1.5">
              {WORKFLOW_STAGES.map((stage, i) => {
                const now = i === progress.index;
                const past = i < progress.index;
                return (
                  <View
                    key={stage.id}
                    className={`flex-row items-center gap-1.5 rounded-lg px-2 py-1.5 ${
                      now ? 'bg-noir' : past ? 'bg-success/10' : 'bg-mauve/10'
                    }`}
                  >
                    {past ? (
                      <Check size={12} color="#2E7D5B" />
                    ) : (
                      <Text className={`font-mono text-[11px] ${now ? 'text-sand' : 'text-mauve-text'}`}>{i + 1}</Text>
                    )}
                    <Text
                      className={`text-[12px] ${
                        now ? 'font-semibold text-ivory' : past ? 'font-medium text-success' : 'text-mauve-text'
                      }`}
                    >
                      {stage.short}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
          <View className="flex-row flex-wrap gap-1.5">
            {current.intent ? <Badge label={`Intent: ${words(current.intent)}`} /> : null}
            <Badge
              label={current.verified ? 'Identity verified' : 'Unverified'}
              tone={current.verified ? 'success' : 'neutral'}
            />
            {facts.map(([k, v]) => (
              <Badge key={k} label={`${words(k)}: ${String(v)}`} />
            ))}
          </View>
        </View>
      )}
    </Card>
  );
}

function Records({ data }: { data?: Awaited<ReturnType<typeof coveApi.supervisorPatientDetail>> }) {
  if (!data) {
    return (
      <Empty text="Hospital records attach automatically once this caller registers or is verified." />
    );
  }
  const { patient: p, appointments, reports_and_billing: reports, notifications } = data;
  return (
    <>
      <Card className="gap-3">
        <View>
          <Kicker>Emergency contact</Kicker>
          <Text className="mt-0.5 font-medium text-[14px]">
            {[p.emergency_contact_name || 'Not listed', p.emergency_contact_phone].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View>
          <Kicker>Aadhaar (masked)</Kicker>
          <Text className="mt-0.5 font-mono text-[14px]">{p.aadhaar_last4 || 'Not linked'}</Text>
        </View>
      </Card>
      <Section icon={CalendarClock} title="Appointments" count={appointments.length} startOpen>
        {appointments.length ? null : <Empty text="No appointments on file." />}
        {appointments.map((a) => (
          <Item key={a.appointment_id}>
            <View className="flex-row items-start justify-between gap-2">
              <Text className="flex-1 font-display text-[15px]">{a.doctor_name || a.department}</Text>
              <StatusBadge status={a.status} />
            </View>
            <Text className="text-[13px] leading-5 text-mauve-text">
              {a.department} · {slotDate(a.slot_date)}, {a.slot_time} · {a.room_no || 'OPD'} · Token{' '}
              {a.token_number || 'pending'} · {a.prep_sent ? 'Prep sent' : 'Prep pending'}
            </Text>
            {a.notes ? <Text className="text-[13px] leading-5">{a.notes}</Text> : null}
          </Item>
        ))}
      </Section>
      <Section icon={FileText} title="Lab reports & billing" count={reports.length} startOpen>
        {reports.length ? null : <Empty text="No reports or bills on file." />}
        {reports.map((r) => (
          <Item key={r.record_id}>
            <View className="flex-row items-start justify-between gap-2">
              <Text className="flex-1 font-display text-[15px]">{r.title}</Text>
              <StatusBadge status={r.status} />
            </View>
            <Text className="text-[13px] leading-5">{r.summary}</Text>
            {r.amount_inr > 0 ? <Text className="font-mono-semibold text-[13px]">{rupees(r.amount_inr)}</Text> : null}
          </Item>
        ))}
      </Section>
      <Section icon={Bell} title="Notifications" count={notifications.length}>
        {notifications.length ? null : <Empty text="Nothing has been sent to this patient yet." />}
        {notifications.map((n) => (
          <Item key={n.notification_id}>
            <Text className="font-mono text-[11px] text-mauve-text">
              {n.channel} · {words(n.message_type)} · {n.status} · {dayAndTime(n.created_at)}
            </Text>
            <Text className="text-[13px] leading-5">{n.body}</Text>
          </Item>
        ))}
      </Section>
    </>
  );
}
