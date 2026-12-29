import React from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react-native';
import { View } from 'react-native';

import { Page, PageTitle } from '@/components/Screen';
import { StaffBanners, StaffHeader } from '@/staff/StaffHeader';
import { useAudit } from '@/staff/context';
import { AuditList, Item } from '@/staff/widgets';
import { Card, CardHeader, Kicker, QueryState, Text } from '@/ui/kit';

const PROTOCOLS = [
  {
    tier: 'Critical (immediate ER / 108)',
    triggers:
      'Chest pain or radiating arm pain, respiratory distress, stroke signs, unconsciousness, severe bleeding, burns or poisoning, anaphylaxis, obstetric emergency, self-harm',
  },
  {
    tier: 'Urgent (triage nurse callback)',
    triggers:
      'High persistent fever (>103°F or 3+ days), post-op infection or pus, acute abdominal pain or blackouts, pediatric lethargy',
  },
  {
    tier: 'Non-clinical boundary',
    triggers:
      'Refuses disease diagnosis, lab or ECG interpretation, and medication or dosage advice; offers a doctor booking or nurse transfer',
  },
  {
    tier: 'Privacy & security gate',
    triggers:
      'Masks Aadhaar, PAN, phone and date of birth in all logs; requires date-of-birth verification before sharing reports, billing or appointment history',
  },
];

export default function SafetyScreen() {
  const audit = useAudit();
  const logs = audit.data?.audit_logs ?? [];
  const safety = logs.filter(
    (l) =>
      l.severity === 'CRITICAL' ||
      l.severity === 'WARNING' ||
      /ESCALATION|CLINICAL|SECURITY/.test(l.event_type)
  );
  return (
    <Page
      header={<StaffHeader />}
      banner={<StaffBanners />}
      refreshing={audit.isRefetching}
      onRefresh={() => void audit.refetch()}
    >
      <PageTitle kicker="Safety gate" title="Protocols & Clinical Audit" />
      <Card>
        <CardHeader icon={ShieldCheck} tone="#2E7D5B" title="Safety protocols" />
        <View className="gap-2">
          {PROTOCOLS.map((p) => (
            <Item key={p.tier}>
              <Kicker className="text-plum">{p.tier}</Kicker>
              <Text className="text-[14px] leading-5">{p.triggers}</Text>
            </Item>
          ))}
        </View>
      </Card>
      <Card>
        <CardHeader
          icon={ShieldAlert}
          tone="#D9383A"
          title="Clinical safety & escalation audit"
          right={<Text className="font-mono text-[12px] text-mauve-text">{safety.length} events</Text>}
        />
        <QueryState query={audit}>
          <AuditList logs={safety} />
        </QueryState>
      </Card>
    </Page>
  );
}
