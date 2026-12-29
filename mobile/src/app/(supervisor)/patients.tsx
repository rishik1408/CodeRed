import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Search } from 'lucide-react-native';

import { Page, PageTitle } from '@/components/Screen';
import { stageProgress } from '@/constants/theme';
import { StaffBanners, StaffHeader } from '@/staff/StaffHeader';
import { journeyCareType, useCareStore, type CareType } from '@/staff/careType';
import { usePatients } from '@/staff/context';
import type { Journey } from '@/types/api';
import { Badge, Chips, Kicker, QueryState, Segmented, Text, TextInput } from '@/ui/kit';

type Mode = 'all' | 'active' | 'escalated';
type Care = 'all' | CareType;

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

interface Row {
  key: string;
  patientId: string | null;
  journey: Journey | null;
  name: string;
  meta: string;
  care: CareType;
  escalated: boolean;
  search: string;
}

export default function PatientsScreen() {
  const query = usePatients();
  const overrides = useCareStore((s) => s.overrides);
  const loadCare = useCareStore((s) => s.load);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<Mode>('all');
  const [care, setCare] = useState<Care>('all');
  useEffect(() => void loadCare(), [loadCare]);

  const rows = useMemo<Row[]>(() => {
    const patients = (query.data?.patients ?? []).map((item): Row => {
      const { patient: p, latest_journey: j } = item;
      return {
        key: p.patient_id,
        patientId: p.patient_id,
        journey: j,
        name: p.full_name,
        meta: [
          p.patient_id,
          count(item.appointment_count, 'visit'),
          count(item.report_count, 'report'),
          j ? `${j.turn_count} turns (${j.active_channel})` : p.insurance_tpa || 'Self-Pay',
        ].join(' · '),
        care: overrides[p.patient_id] ?? journeyCareType(j, item.open_escalation_count),
        escalated: j?.current_state === 'ESCALATED_TO_HUMAN' || item.open_escalation_count > 0,
        search: [p.full_name, p.patient_id, p.phone, j?.current_state, j?.intent].join(' ').toLowerCase(),
      };
    });
    const unlinked = (query.data?.unlinked_journeys ?? []).map((j): Row => {
      const name = String(j.slots?.full_name || 'Unidentified caller');
      return {
        key: j.journey_id,
        patientId: null,
        journey: j,
        name,
        meta: `${j.journey_id} · ${j.turn_count} turns (${j.active_channel})`,
        care: overrides[j.journey_id] ?? journeyCareType(j),
        escalated: j.current_state === 'ESCALATED_TO_HUMAN',
        search: `${name} ${j.journey_id} ${j.current_state}`.toLowerCase(),
      };
    });
    return [...patients, ...unlinked];
  }, [query.data, overrides]);

  const needle = text.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (mode === 'all' || (mode === 'active' ? r.journey != null : r.escalated)) &&
      (care === 'all' || r.care === care) &&
      (!needle || r.search.includes(needle))
  );
  const linked = shown.filter((r) => r.patientId);
  const unlinked = shown.filter((r) => !r.patientId);

  return (
    <Page
      header={<StaffHeader />}
      banner={<StaffBanners />}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <PageTitle kicker="Live AI journey monitor" title="All Patients" />
      <View className="flex-row items-center gap-2 rounded-full border border-mauve/30 bg-white pl-4">
        <Search size={17} color="#765A72" />
        <TextInput
          value={text}
          onChangeText={setText}
          accessibilityLabel="Search patients"
          placeholder="Name, ID, phone or stage"
          autoCorrect={false}
          returnKeyType="search"
          className="min-h-[46px] flex-1 pr-4"
        />
      </View>
      <Chips
        value={mode}
        onChange={setMode}
        options={[
          { id: 'all', label: `All (${rows.length})` },
          { id: 'active', label: 'Has AI Chat' },
          { id: 'escalated', label: `Escalated (${rows.filter((r) => r.escalated).length})` },
        ]}
      />
      <Segmented
        label="Care type"
        value={care}
        onChange={setCare}
        options={[
          { id: 'all', label: 'All Care' },
          { id: 'OPD', label: 'OPD' },
          { id: 'IPD', label: 'IPD' },
        ]}
      />
      <QueryState query={query} empty={shown.length === 0 && 'No patients match these filters.'}>
        {linked.map((r) => (
          <PatientRow key={r.key} row={r} />
        ))}
        {unlinked.length ? <Kicker>Unlinked live calls (pre-registration)</Kicker> : null}
        {unlinked.map((r) => (
          <PatientRow key={r.key} row={r} />
        ))}
      </QueryState>
    </Page>
  );
}

function PatientRow({ row }: { row: Row }) {
  const p = stageProgress(row.journey?.current_state);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.navigate({
          pathname: '/(supervisor)/patient',
          params: row.patientId ? { id: row.patientId } : { journey: row.journey!.journey_id },
        })
      }
      className={`gap-2 rounded-2xl border bg-white p-4 active:opacity-70 ${
        row.escalated ? 'border-alert/50' : 'border-mauve/20'
      }`}
    >
      <View className="flex-row items-center justify-between gap-2">
        <Text className="flex-1 font-display text-base">{row.name}</Text>
        <Badge label={row.care} tone={row.care === 'IPD' ? 'warning' : 'neutral'} />
      </View>
      <View className="flex-row items-center justify-between gap-2">
        <Text className={`font-medium text-[13px] ${p.escalated ? 'text-alert' : 'text-plum'}`}>{p.label}</Text>
        {p.index >= 0 ? (
          <Text className="font-mono text-[12px] text-mauve-text">Step {p.index + 1}/9</Text>
        ) : null}
      </View>
      <View className="h-1.5 overflow-hidden rounded-full bg-mauve/15">
        <View
          className={`h-full rounded-full ${p.escalated ? 'bg-alert' : p.percent === 100 ? 'bg-success' : 'bg-plum'}`}
          style={{ width: `${p.percent}%` }}
        />
      </View>
      <Text className="font-mono text-[11px] text-mauve-text">{row.meta}</Text>
    </Pressable>
  );
}
