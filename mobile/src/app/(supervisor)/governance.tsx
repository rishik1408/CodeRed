import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AudioLines, FileText, Play, Send, Zap } from 'lucide-react-native';

import { coveApi } from '@/api/client';
import { Page, PageTitle } from '@/components/Screen';
import { FAULT_TOOLS } from '@/constants/theme';
import { dayAndTime, errorText, words } from '@/lib';
import { StaffBanners, StaffHeader } from '@/staff/StaffHeader';
import { useStaffStore } from '@/staff/StaffSession';
import { VoiceSettings } from '@/staff/VoiceSettings';
import { useAudit, useHospital, useStaffSession } from '@/staff/context';
import { AuditList, Item, Section } from '@/staff/widgets';
import { useAuthStore } from '@/store/useAuthStore';
import { Badge, Button, Card, CardHeader, Empty, QueryState, Text } from '@/ui/kit';

export default function GovernanceScreen() {
  const admin = useAuthStore((s) => s.user?.role === 'admin');
  const audit = useAudit();
  const hospital = useHospital();
  const [voice, setVoice] = useState(false);
  const notifications = hospital.data?.notifications ?? [];
  if (!admin) return null;

  return (
    <>
      <Page
        header={<StaffHeader />}
        banner={<StaffBanners />}
        refreshing={audit.isRefetching}
        onRefresh={() => {
          void audit.refetch();
          void hospital.refetch();
        }}
      >
        <PageTitle kicker="Governance" title="Faults, Voice & Audit" />
        <Faults failing={hospital.data?.failing_tools} />
        <Card>
          <CardHeader icon={AudioLines} title="Voice provider and speech" />
          <Text className="mb-3 text-[14px] leading-5 text-mauve-text">
            Choose the provider and speaker for spoken replies outside Gemini Live.
          </Text>
          <Button label="Open Voice Settings" tone="ghost" onPress={() => setVoice(true)} />
        </Card>
        <Scenarios />
        <Section icon={Send} title="Outbound notifications" count={notifications.length}>
          {notifications.length === 0 ? <Empty text="Nothing has been sent yet." /> : null}
          {notifications.map((n) => (
            <Item key={n.notification_id}>
              <Text className="font-mono text-[11px] uppercase text-success">
                {n.channel} · {words(n.status)} · {dayAndTime(n.created_at)}
              </Text>
              <Text className="text-[14px] leading-5">{n.body}</Text>
            </Item>
          ))}
        </Section>
        <Card>
          <CardHeader icon={FileText} title="Compliance audit trail" />
          <QueryState query={audit}>
            <AuditList logs={audit.data?.audit_logs ?? []} limit={15} />
          </QueryState>
        </Card>
      </Page>
      {voice ? <VoiceSettings onClose={() => setVoice(false)} /> : null}
    </>
  );
}

function Faults({ failing }: { failing?: string[] }) {
  const session = useStaffSession();
  const queries = useQueryClient();
  const toggle = useMutation({
    mutationFn: ({ tool, on }: { tool: string; on: boolean }) => coveApi.toggleFaultInjection(tool, on),
    onError: (err) => session.notify('error', errorText(err)),
    onSettled: () => queries.invalidateQueries({ queryKey: ['hospital'] }),
  });
  return (
    <Card>
      <CardHeader
        icon={Zap}
        kicker="Resilience testing"
        title="Fault injection"
        right={
          failing ? (
            <Badge label={`${failing.length} outages`} tone={failing.length ? 'urgent' : 'success'} />
          ) : null
        }
      />
      <View className="gap-2">
        {FAULT_TOOLS.map(({ key, label }) => {
          const pending = toggle.isPending && toggle.variables?.tool === key;
          const down = pending ? toggle.variables!.on : (failing?.includes(key) ?? false);
          return (
            <View
              key={key}
              className={`min-h-[56px] flex-row items-center gap-3 rounded-xl border px-3.5 py-2 ${
                down ? 'border-alert bg-alert/10' : 'border-mauve/20 bg-ivory'
              }`}
            >
              <View className="flex-1">
                <Text className="font-medium text-[14px]">{label}</Text>
                <Text className={`font-mono text-[11px] ${down ? 'text-alert' : 'text-success'}`}>
                  {down ? 'OUTAGE ACTIVE' : 'HEALTHY'}
                </Text>
              </View>
              <Switch
                accessibilityLabel={`Simulate an outage of ${label}`}
                value={down}
                disabled={!failing || toggle.isPending}
                onValueChange={(on) => toggle.mutate({ tool: key, on })}
                trackColor={{ true: '#D9383A', false: '#CDBFCB' }}
                thumbColor="#FFFFFF"
              />
            </View>
          );
        })}
      </View>
    </Card>
  );
}

function Scenarios() {
  const session = useStaffSession();
  const running = useStaffStore((s) => s.scenario);
  const query = useQuery({ queryKey: ['scenarios'], queryFn: coveApi.demoScenarios, staleTime: Infinity });
  const items = query.data?.scenarios ?? [];
  return (
    <Section icon={Play} title="Demo scenarios" count={items.length}>
      <QueryState query={query} empty={items.length === 0 && 'No scenarios are set up on this server.'}>
        {items.map((s) => {
          const on = running?.id === s.id;
          return (
            <Item key={s.id}>
              <Text className="font-display text-[15px]">{s.title}</Text>
              <Text className="text-[13px] leading-5 text-mauve-text">{s.subtitle}</Text>
              <Button
                size="sm"
                tone="plum"
                icon={Play}
                className="mt-2 self-start"
                label={on ? `Turn ${running.step} of ${running.total}` : 'Run'}
                accessibilityLabel={`Run scenario ${s.title}`}
                busy={on}
                disabled={running != null}
                onPress={() => void session.runScenario(s)}
              />
            </Item>
          );
        })}
      </QueryState>
    </Section>
  );
}
