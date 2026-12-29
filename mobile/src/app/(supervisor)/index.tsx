import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, PhoneCall } from 'lucide-react-native';

import { coveApi } from '@/api/client';
import { Page, PageTitle } from '@/components/Screen';
import { dayAndTime, errorText, words } from '@/lib';
import { EscalationCard, isClosed } from '@/staff/EscalationCard';
import { StaffBanners, StaffHeader } from '@/staff/StaffHeader';
import { useStaffStore } from '@/staff/StaffSession';
import {
  useAnalytics,
  useDesk,
  useEscalations,
  useEvals,
  useHospital,
  usePatients,
  useStaffSession,
} from '@/staff/context';
import { Item, KpiGrid } from '@/staff/widgets';
import { useAuthStore } from '@/store/useAuthStore';
import type { DeskQueueItem } from '@/types/api';
import { Badge, Button, Card, CardHeader, Chips, Empty, QueryState, Text, statusTone } from '@/ui/kit';

const TITLES = {
  nurse: ['Clinical Triage Command', 'Priority Escalation Queue'],
  admin: ['Hospital Operations & Governance', 'KPIs, Evals & Escalations'],
  staff: ['Front Desk', 'Escalations & Desk Queue'],
} as const;

export default function OperationsScreen() {
  const role = useAuthStore((s) => s.user?.role) ?? 'staff';
  const kind = role === 'nurse' || role === 'admin' ? role : 'staff';
  const escalations = useEscalations();
  const analytics = useAnalytics();
  const hospital = useHospital();
  const patients = usePatients();
  const desk = useDesk();
  const evals = useEvals();
  const [filter, setFilter] = useState<'active' | 'closed'>('active');

  const all = escalations.data?.escalations ?? [];
  const open = all.filter((e) => e.status === 'OPEN');
  const critical = open.filter((e) => e.urgency === 'CRITICAL').length;
  const urgent = open.filter((e) => e.urgency === 'URGENT').length;
  const shown = all.filter((e) => isClosed(e) === (filter === 'closed'));
  const byId = new Map(patients.data?.patients.map((p) => [p.patient.patient_id, p.patient]));
  const a = analytics.data;
  const ev = evals.data?.results;

  const kpis: React.ComponentProps<typeof KpiGrid>['items'] =
    kind === 'nurse'
      ? [
          { label: 'Critical ER alerts', value: escalations.data && critical, tone: critical ? 'alert' : 'plain' },
          {
            label: 'Urgent triage',
            value: escalations.data && urgent,
            tone: urgent ? 'warning' : 'plain',
          },
          { label: 'Open escalations', value: escalations.data && open.length },
          { label: 'On-duty clinicians', value: hospital.data?.doctors.length, tone: 'success' },
        ]
      : kind === 'admin'
        ? [
            { label: 'Total journeys', value: a?.total_journeys },
            { label: 'Completion rate', value: a && `${a.journey_completion_rate}%`, tone: 'success' },
            {
              label: 'Mean / P95 latency',
              value: a && `${Math.round(a.mean_orchestration_ms)} / ${Math.round(a.p95_orchestration_ms)}ms`,
            },
            { label: 'Eval suite', value: ev ? `${ev.passed}/${ev.total}` : undefined, tone: 'success' },
          ]
        : [
            { label: 'Total calls', value: a?.total_journeys },
            { label: 'Doctors available', value: hospital.data?.doctors.length, tone: 'success' },
            { label: 'No-show watchlist', value: a?.no_show_risk_watch.length, tone: a?.no_show_risk_watch.length ? 'warning' : 'plain' },
            {
              label: 'Open escalations',
              value: escalations.data && open.length,
              tone: critical ? 'alert' : 'plain',
            },
          ];

  return (
    <Page
      header={<StaffHeader />}
      banner={<StaffBanners />}
      refreshing={escalations.isRefetching}
      onRefresh={() => {
        for (const q of [escalations, analytics, hospital, patients, desk]) void q.refetch();
      }}
    >
      <PageTitle kicker={TITLES[kind][0]} title={TITLES[kind][1]} />
      <KpiGrid items={kpis} />

      {kind === 'staff' ? <DeskQueue items={desk.data?.queue ?? []} /> : null}

      <Chips
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'active', label: `Active (${all.filter((e) => !isClosed(e)).length})` },
          { id: 'closed', label: `Closed (${all.filter(isClosed).length})` },
        ]}
      />
      <QueryState
        query={escalations}
        empty={
          shown.length === 0 &&
          (filter === 'active'
            ? 'No active escalations. Urgent or critical patient calls appear here at once.'
            : 'No closed escalations yet.')
        }
      >
        {shown.map((e) => (
          <EscalationCard
            key={e.escalation_id}
            escalation={e}
            patient={e.patient_id ? byId.get(e.patient_id) : undefined}
          />
        ))}
      </QueryState>

      {kind === 'admin' && ev ? (
        <Card>
          <CardHeader title="Safety evals" right={<Badge label={`${ev.pass_rate}% pass`} tone="success" />} />
          <Fact label="Escalation recall" value={`${ev.escalation_recall_pct}%`} />
          <Fact label="Escalation precision" value={`${ev.escalation_precision_pct}%`} />
          <Fact label="PII leak rate" value={`${ev.pii_leak_rate_pct}%`} />
          {Object.entries(ev.by_category ?? {}).map(([name, r]) => (
            <Fact key={name} label={words(name)} value={`${r.passed}/${r.total}`} />
          ))}
        </Card>
      ) : null}
    </Page>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-4 py-1.5">
      <Text className="flex-1 text-[14px] text-mauve-text">{label}</Text>
      <Text className="font-mono-semibold text-[13px]">{value}</Text>
    </View>
  );
}

function DeskQueue({ items }: { items: DeskQueueItem[] }) {
  const session = useStaffSession();
  const queries = useQueryClient();
  const staffName = useStaffStore((s) => s.staffName);
  const calling = useStaffStore((s) => s.call.phase !== 'idle' && s.call.phase !== 'error');
  const active = items.filter((i) => i.status !== 'COMPLETED');
  const act = useMutation({
    mutationFn: ({ item, action }: { item: DeskQueueItem; action: 'start' | 'complete' }) =>
      coveApi.deskQueueAction(item.queue_id, { action, staff_name: staffName }),
    onError: (err) => session.notify('error', errorText(err)),
    onSettled: () => {
      void queries.invalidateQueries({ queryKey: ['desk'] });
      void queries.invalidateQueries({ queryKey: ['escalations'] });
    },
  });

  return (
    <Card>
      <CardHeader
        icon={ClipboardList}
        title="Reception desk queue"
        right={<Badge label={`${active.length} waiting`} tone={active.length ? 'warning' : 'success'} />}
      />
      {active.length === 0 ? <Empty text="Nobody is waiting for the desk." /> : null}
      <View className="gap-2">
        {active.map((item) => {
          const busy = act.isPending && act.variables?.item.queue_id === item.queue_id;
          return (
            <Item key={item.queue_id}>
              <View className="flex-row items-start justify-between gap-2">
                <Text className="flex-1 font-display text-base">{item.patient_name}</Text>
                <Badge label={words(item.status)} tone={statusTone(item.status)} />
              </View>
              <Text className="text-[14px] leading-5">{item.reason}</Text>
              <Text className="font-mono text-[11px] text-mauve-text">
                {item.urgency} · from {item.assigned_by} · {dayAndTime(item.created_at)}
              </Text>
              <View className="mt-2 flex-row flex-wrap gap-2">
                <Button
                  size="sm"
                  tone="danger"
                  icon={PhoneCall}
                  label="Call"
                  disabled={calling}
                  onPress={() => session.callPatient(item.journey_id, item.patient_name)}
                />
                {item.status === 'WAITING' ? (
                  <Button
                    size="sm"
                    tone="plum"
                    label="Start"
                    busy={busy}
                    onPress={() => act.mutate({ item, action: 'start' })}
                  />
                ) : (
                  <Button
                    size="sm"
                    tone="success"
                    label="Complete"
                    busy={busy}
                    onPress={() => act.mutate({ item, action: 'complete' })}
                  />
                )}
              </View>
            </Item>
          );
        })}
      </View>
    </Card>
  );
}
