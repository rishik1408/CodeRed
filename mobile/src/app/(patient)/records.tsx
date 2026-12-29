import React, { useState } from 'react';
import { View } from 'react-native';
import { CreditCard, FileText } from 'lucide-react-native';

import { Page, PageTitle } from '@/components/Screen';
import { dayAndTime, rupees, words } from '@/lib';
import { PatientBanners, PatientHeader } from '@/patient/PatientHeader';
import { useSummary } from '@/patient/context';
import { Badge, Card, Chips, QueryState, Text, statusTone } from '@/ui/kit';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'LAB_REPORT', label: 'Lab Reports' },
  { id: 'BILLING', label: 'Billing' },
] as const;

export default function RecordsScreen() {
  const query = useSummary();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const records = (query.data?.reports_and_billing ?? []).filter(
    (r) => filter === 'all' || r.record_type === filter
  );

  return (
    <Page
      header={<PatientHeader />}
      banner={<PatientBanners />}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <PageTitle kicker="My records" title="Lab Reports & Billing" />
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      <QueryState query={query} empty={records.length === 0 && 'No lab reports or pending bills on file.'}>
        {records.map((r) => {
          const bill = r.record_type === 'BILLING';
          const Icon = bill ? CreditCard : FileText;
          return (
            <Card key={r.record_id}>
              <View className="flex-row items-start gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-plum/10">
                  <Icon size={18} color="#4C324B" />
                </View>
                <View className="flex-1">
                  <Text className="font-display text-base">{r.title}</Text>
                  <Text className="mt-0.5 font-mono text-[12px] text-mauve-text">
                    {r.record_id} · {dayAndTime(r.updated_at)}
                  </Text>
                </View>
                <Badge label={words(r.status)} tone={statusTone(r.status)} />
              </View>
              <Text selectable className="mt-3 text-[14px] leading-5">
                {r.summary}
              </Text>
              {r.amount_inr > 0 ? (
                <Text className="mt-2 font-display-bold text-lg">{rupees(r.amount_inr)}</Text>
              ) : null}
            </Card>
          );
        })}
      </QueryState>
    </Page>
  );
}
