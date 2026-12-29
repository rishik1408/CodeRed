import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MapPin, Mic, XCircle } from 'lucide-react-native';

import { coveApi } from '@/api/client';
import { Page, PageTitle } from '@/components/Screen';
import { PREP_GUIDANCE } from '@/constants/prep';
import { errorText, isoDay, slotDate, words } from '@/lib';
import { PatientBanners, PatientHeader } from '@/patient/PatientHeader';
import { usePatientSession, useSummary } from '@/patient/context';
import type { Appointment } from '@/types/api';
import { Badge, Button, Card, Field, Kicker, Notice, QueryState, Sheet, Text, statusTone, tapFeedback } from '@/ui/kit';

const TIMES = ['09:30', '10:30', '11:30', '14:30', '16:00', '17:30'];
const isActive = (a: Appointment) => a.status === 'BOOKED' || a.status === 'RESCHEDULED';

type Editing = { mode: 'reschedule' | 'cancel'; appointment: Appointment };

export default function AppointmentsScreen() {
  const query = useSummary();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const all = query.data?.appointments ?? [];
  const groups = [
    { title: 'Upcoming', items: all.filter(isActive) },
    { title: 'Past and cancelled', items: all.filter((a) => !isActive(a)) },
  ];

  return (
    <>
      <Page
        header={<PatientHeader />}
        banner={<PatientBanners />}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
      >
        <PageTitle kicker="My care" title="Visits & Appointments" />
        {done ? <Notice tone="success" text={done} onClose={() => setDone(null)} /> : null}
        <QueryState query={query} empty={all.length === 0 && 'No visits yet. Ask Asha to book one for you.'}>
          {groups.map((g) =>
            g.items.length ? (
              <View key={g.title} className="gap-3">
                <Kicker>{g.title}</Kicker>
                {g.items.map((a) => (
                  <AppointmentCard key={a.appointment_id} appointment={a} onEdit={setEditing} />
                ))}
              </View>
            ) : null
          )}
        </QueryState>
        <Button icon={Mic} label="Book with Asha" onPress={() => router.navigate('/(patient)')} />
      </Page>
      {editing ? (
        <EditSheet
          key={`${editing.mode}-${editing.appointment.appointment_id}`}
          {...editing}
          onClose={() => setEditing(null)}
          onDone={(message) => {
            setEditing(null);
            setDone(message);
          }}
        />
      ) : null}
    </>
  );
}

function AppointmentCard({
  appointment: a,
  onEdit,
}: {
  appointment: Appointment;
  onEdit: (e: Editing) => void;
}) {
  const prep = isActive(a) && a.procedure_code ? PREP_GUIDANCE[a.procedure_code] : undefined;
  return (
    <Card>
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1">
          <Text className="font-display text-lg">{a.doctor_name || a.department}</Text>
          <Text className="text-[14px] text-plum">{a.department}</Text>
        </View>
        <Badge label={words(a.status)} tone={statusTone(a.status)} />
      </View>
      <View className="mt-3 flex-row flex-wrap items-center gap-x-4 gap-y-1.5">
        <View className="flex-row items-center gap-1.5">
          <CalendarClock size={15} color="#4C324B" />
          <Text className="font-semibold text-[14px]">
            {slotDate(a.slot_date)}, {a.slot_time}
          </Text>
        </View>
        {a.room_no ? (
          <View className="flex-row items-center gap-1.5">
            <MapPin size={15} color="#4C324B" />
            <Text className="text-[14px]">{a.room_no}</Text>
          </View>
        ) : null}
        {a.token_number ? <Text className="font-mono text-[13px]">Token {a.token_number}</Text> : null}
      </View>
      {a.notes ? <Text className="mt-2 text-[14px] leading-5 text-mauve-text">{a.notes}</Text> : null}
      {prep ? (
        <View className="mt-3 gap-1.5 rounded-xl bg-ivory p-3">
          <Kicker>How to prepare</Kicker>
          {prep.map((step) => (
            <Text key={step} className="text-[14px] leading-5">
              • {step}
            </Text>
          ))}
        </View>
      ) : null}
      {isActive(a) ? (
        <View className="mt-4 flex-row gap-2">
          <Button
            size="sm"
            tone="plum"
            icon={CalendarClock}
            label="Reschedule"
            className="flex-1"
            onPress={() => onEdit({ mode: 'reschedule', appointment: a })}
          />
          <Button
            size="sm"
            tone="ghost"
            icon={XCircle}
            label="Cancel"
            accessibilityLabel={`Cancel the visit with ${a.doctor_name || a.department}`}
            className="flex-1"
            onPress={() => onEdit({ mode: 'cancel', appointment: a })}
          />
        </View>
      ) : null}
    </Card>
  );
}

function EditSheet({
  mode,
  appointment: a,
  onClose,
  onDone,
}: Editing & { onClose: () => void; onDone: (message: string) => void }) {
  const session = usePatientSession();
  const queries = useQueryClient();
  const [day, setDay] = useState(isoDay(1));
  const [time, setTime] = useState('10:30');
  const [reason, setReason] = useState('Schedule conflict');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const moving = mode === 'reschedule';
  const who = a.doctor_name || a.department;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (moving) {
        await coveApi.rescheduleAppointment(a.appointment_id, day, time);
        session.addUpdate({
          title: `Reschedule Confirmed (${a.appointment_id})`,
          detail: `Your visit with ${who} moved to ${slotDate(day)} at ${time}.`,
          badge: 'Rescheduled',
        });
      } else {
        await coveApi.cancelAppointment(a.appointment_id, reason.trim() || 'Patient requested cancellation');
        session.addUpdate({
          title: `Appointment Cancelled (${a.appointment_id})`,
          detail: `Your visit with ${who} was cancelled. You can rebook any time with Asha.`,
          badge: 'Cancelled',
        });
      }
      await queries.invalidateQueries({ queryKey: ['summary'] });
      onDone(
        moving
          ? `Your visit with ${who} is now on ${slotDate(day)} at ${time}.`
          : `Your visit with ${who} is cancelled.`
      );
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={moving ? 'Reschedule visit' : 'Cancel visit'}
      subtitle={`${who} · ${slotDate(a.slot_date)}, ${a.slot_time}`}
      footer={
        <>
          <Button label="Keep as is" tone="ghost" className="flex-1" disabled={busy} onPress={onClose} />
          <Button
            label={moving ? 'Confirm' : 'Cancel Visit'}
            tone={moving ? 'plum' : 'danger'}
            className="flex-1"
            busy={busy}
            onPress={() => void submit()}
          />
        </>
      }
    >
      {moving ? (
        <>
          <View>
            <Text className="mb-2 font-medium text-[13px]">New date</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="-mx-5"
              contentContainerClassName="gap-2 px-5"
            >
              {Array.from({ length: 21 }, (_, i) => isoDay(i + 1)).map((iso) => (
                <Choice
                  key={iso}
                  label={slotDate(iso)}
                  selected={iso === day}
                  onPress={() => setDay(iso)}
                />
              ))}
            </ScrollView>
          </View>
          <View>
            <Text className="mb-2 font-medium text-[13px]">New time</Text>
            <View className="flex-row flex-wrap gap-2">
              {TIMES.map((t) => (
                <Choice key={t} label={t} selected={t === time} onPress={() => setTime(t)} />
              ))}
            </View>
          </View>
        </>
      ) : (
        <Field label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={200} />
      )}
      {error ? <Notice tone="error" text={error} /> : null}
    </Sheet>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      className={`min-h-[44px] min-w-[76px] items-center justify-center rounded-xl border px-3.5 ${
        selected ? 'border-plum bg-plum' : 'border-mauve/30 bg-ivory'
      }`}
    >
      <Text className={`font-medium text-[14px] ${selected ? 'text-ivory' : ''}`}>{label}</Text>
    </Pressable>
  );
}
