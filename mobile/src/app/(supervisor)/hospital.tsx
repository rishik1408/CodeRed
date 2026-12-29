import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Activity, CalendarClock, PhoneCall, Stethoscope } from 'lucide-react-native';

import { coveApi } from '@/api/client';
import { Page, PageTitle } from '@/components/Screen';
import { dial, errorText, rupees, slotDate, words } from '@/lib';
import { HOSPITAL_SWITCHBOARD, roster } from '@/staff/careType';
import { StaffBanners, StaffHeader } from '@/staff/StaffHeader';
import { useAnalytics, useHospital, useStaffSession } from '@/staff/context';
import { Item } from '@/staff/widgets';
import { useAuthStore } from '@/store/useAuthStore';
import { Badge, Button, Card, CardHeader, Chips, Empty, QueryState, Text } from '@/ui/kit';

const BUSY_WAIT_MIN = 22;

export default function HospitalScreen() {
  const nurse = useAuthStore((s) => s.user?.role === 'nurse');
  const hospital = useHospital();
  const analytics = useAnalytics();
  return (
    <Page
      header={<StaffHeader />}
      banner={<StaffBanners />}
      refreshing={hospital.isRefetching}
      onRefresh={() => {
        void hospital.refetch();
        void analytics.refetch();
      }}
    >
      <PageTitle
        kicker={nurse ? 'Handoff' : 'Live hospital status'}
        title={nurse ? 'On-Duty Doctors' : 'Queues, Outreach & Doctors'}
      />
      {!nurse ? (
        <>
          <Queues query={hospital} />
          <NoShows query={analytics} />
        </>
      ) : null}
      <Doctors query={hospital} />
    </Page>
  );
}

function Queues({ query }: { query: ReturnType<typeof useHospital> }) {
  const queues = query.data?.queues ?? [];
  return (
    <Card>
      <CardHeader icon={Activity} title="OPD department queues" />
      <QueryState query={query} empty={queues.length === 0 && 'No queues are open.'}>
        <View className="gap-2">
          {queues.map((q) => {
            const busy = q.avg_wait_min > BUSY_WAIT_MIN;
            return (
              <Item key={q.department}>
                <View className="flex-row items-center justify-between gap-3">
                  <View className="flex-1">
                    <Text className="font-display text-[15px]">{q.department}</Text>
                    <Text className="font-mono text-[12px] text-mauve-text">
                      Token {q.current_token} · {q.waiting_count} waiting
                    </Text>
                  </View>
                  <View className="items-end gap-1">
                    <Badge label={busy ? 'Busy' : 'Normal'} tone={busy ? 'warning' : 'success'} className="self-end" />
                    <Text className="font-mono-semibold text-[13px]">{q.avg_wait_min} min</Text>
                  </View>
                </View>
              </Item>
            );
          })}
        </View>
      </QueryState>
    </Card>
  );
}

function NoShows({ query }: { query: ReturnType<typeof useAnalytics> }) {
  const session = useStaffSession();
  const queries = useQueryClient();
  const watch = query.data?.no_show_risk_watch ?? [];
  const outreach = useMutation({
    mutationFn: () => coveApi.triggerOutreach({ patient_id: 'PAT-1003', reason: 'no_show_recovery' }),
    onSuccess: (res) => session.notify('success', `Outreach sent: ${res.initial_message}`),
    onError: (err) => session.notify('error', errorText(err)),
    onSettled: () => void queries.invalidateQueries({ queryKey: ['hospital'] }),
  });
  return (
    <Card>
      <CardHeader
        icon={CalendarClock}
        title="No-show recovery"
        right={
          <Button
            size="sm"
            tone="sand"
            label="Send Outreach"
            busy={outreach.isPending}
            onPress={() => outreach.mutate()}
          />
        }
      />
      <QueryState query={query} empty={watch.length === 0 && 'No high-risk missed visits right now.'}>
        <View className="gap-2">
          {watch.map((n) => (
            <Item key={n.appointment_id}>
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1">
                  <Text className="font-semibold text-[15px]">{n.patient_name}</Text>
                  <Text className="text-[13px] text-mauve-text">
                    {n.department} · {slotDate(n.slot_date)}, {n.slot_time} · {words(n.status)}
                  </Text>
                </View>
                <Badge label={`${Math.round(n.no_show_risk * 100)}% risk`} tone="warning" className="self-center" />
              </View>
            </Item>
          ))}
        </View>
      </QueryState>
    </Card>
  );
}

function Doctors({ query }: { query: ReturnType<typeof useHospital> }) {
  const [filter, setFilter] = useState<'all' | 'OPD' | 'IPD'>('all');
  const all = query.data ? roster(query.data.doctors) : [];
  const count = (care: string) => all.filter((d) => d.care === care).length;
  const shown = all.filter((d) => filter === 'all' || d.care === filter);
  return (
    <Card>
      <CardHeader icon={Stethoscope} title="Doctors (OPD & IPD)" />
      <Chips
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: `All (${all.length})` },
          { id: 'OPD', label: `OPD (${count('OPD')})` },
          { id: 'IPD', label: `IPD (${count('IPD')})` },
        ]}
      />
      <View className="h-3" />
      <QueryState query={query}>
        {shown.length === 0 ? <Empty text="No doctors in this group." /> : null}
        <View className="gap-2">
          {shown.map((d) => (
            <Item key={d.doctor_id}>
              <View className="flex-row items-center gap-3">
                <View className="flex-1 gap-0.5">
                  <Text className="font-display text-[15px]">{d.name}</Text>
                  <Text className="text-[13px] leading-5 text-mauve-text">
                    {[
                      d.department,
                      d.room_no,
                      d.available_days,
                      d.consultation_fee ? rupees(d.consultation_fee) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <Badge label={d.care} tone={d.care === 'IPD' ? 'warning' : 'neutral'} />
                </View>
                <Button
                  size="sm"
                  tone="plum"
                  icon={PhoneCall}
                  label="Call"
                  accessibilityLabel={`Call ${d.name} by phone`}
                  onPress={() => dial(d.phone ?? HOSPITAL_SWITCHBOARD)}
                />
              </View>
            </Item>
          ))}
        </View>
      </QueryState>
    </Card>
  );
}
