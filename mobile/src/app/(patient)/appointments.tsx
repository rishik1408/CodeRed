import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MapPin,
  RefreshCw,
  Stethoscope,
  XCircle,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { useAuthStore } from '@/store/useAuthStore';
import type { Appointment } from '@/types/api';

const PREP_GUIDANCE: Record<string, string[]> = {
  LIPID_FASTING: [
    'Fast 10–12 hours prior (no food, tea, coffee, or milk).',
    'Plain water is permitted and encouraged.',
    'Take regular BP/thyroid morning tablets only if advised by doctor.',
  ],
  ULTRASOUND_ABD: [
    '6–8 hours fasting before abdominal ultrasound scan.',
    'Drink 3–4 glasses of water 45 mins prior for full bladder (pelvic/KUB).',
    'Carry previous scan films or lab reports.',
  ],
  MRI_SCAN: [
    'Remove all metallic jewelry, watches, belts, and hairpins.',
    'Inform Radiology desk if you have a pacemaker, stent, or implants.',
  ],
  XRAY_KNEE: [
    'No fasting required; wear comfortable loose-fitting clothing.',
    'Bring prior orthopedic X-ray films if available.',
  ],
};

export default function PatientAppointmentsScreen() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  const [expandedPrep, setExpandedPrep] = useState<Record<string, boolean>>({});
  const [busyApptId, setBusyApptId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [rescheduleTime, setRescheduleTime] = useState<string>('10:30');

  const summaryQuery = useQuery({
    queryKey: ['patient-summary', user?.patient_id],
    queryFn: coveApi.patientSummary,
  });

  const hospitalQuery = useQuery({
    queryKey: ['hospital-overview'],
    queryFn: coveApi.hospitalOverview,
  });

  const onRefresh = async () => {
    await Promise.all([summaryQuery.refetch(), hospitalQuery.refetch()]);
  };

  const runQuickAppointmentTurn = async (appt: Appointment, prompt: string, label: string) => {
    setBusyApptId(appt.appointment_id);
    setStatusFeedback(null);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const j = await coveApi.createJourney({
        channel: 'app',
        language: 'en',
        patient_id: user?.patient_id || null,
      });
      const res = await coveApi.postTurn(j.journey_id, {
        text: prompt,
        channel: 'app',
        language: 'en',
      });
      setStatusFeedback(res.reply);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await queryClient.invalidateQueries({ queryKey: ['patient-summary'] });
      await queryClient.invalidateQueries({ queryKey: ['hospital-overview'] });
    } catch (err) {
      Alert.alert(label, err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyApptId(null);
    }
  };

  const handleCancelConfirm = (appt: Appointment) => {
    Alert.alert(
      'Cancel Appointment?',
      `Release ${appt.slot_date} at ${appt.slot_time} with ${appt.doctor_name || appt.doctor_id}?`,
      [
        { text: 'Keep Visit', style: 'cancel' },
        {
          text: 'Cancel Visit',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyApptId(appt.appointment_id);
              setStatusFeedback(null);
              try {
                await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                await coveApi.cancelAppointment(
                  appt.appointment_id,
                  'Patient requested cancellation via Cove Mobile'
                );
                setStatusFeedback(`Cancelled appointment ${appt.appointment_id}.`);
                await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                await queryClient.invalidateQueries({ queryKey: ['patient-summary'] });
                await queryClient.invalidateQueries({ queryKey: ['hospital-overview'] });
              } catch (err) {
                Alert.alert('Cancel Appointment', err instanceof Error ? err.message : 'Unable to cancel');
              } finally {
                setBusyApptId(null);
              }
            })();
          },
        },
      ]
    );
  };

  const handleManualReschedule = async () => {
    if (!rescheduleTarget) return;
    setBusyApptId(rescheduleTarget.appointment_id);
    setStatusFeedback(null);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await coveApi.rescheduleAppointment(
        rescheduleTarget.appointment_id,
        rescheduleDate.trim(),
        rescheduleTime.trim()
      );
      setStatusFeedback(
        `Rescheduled ${rescheduleTarget.appointment_id} to ${rescheduleDate} at ${rescheduleTime}.`
      );
      setRescheduleTarget(null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await queryClient.invalidateQueries({ queryKey: ['patient-summary'] });
      await queryClient.invalidateQueries({ queryKey: ['hospital-overview'] });
    } catch (err) {
      Alert.alert('Reschedule', err instanceof Error ? err.message : 'Unable to reschedule');
    } finally {
      setBusyApptId(null);
    }
  };

  const queuesByDept = new Map(
    (hospitalQuery.data?.queues || []).map((q) => [q.department, q])
  );
  const appointments = summaryQuery.data?.appointments || [];

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      <View className="px-5 pt-2 pb-3.5 bg-white border-b border-mauve/15">
        <Text className="text-xl font-bold text-noir tracking-tight">
          Appointments &amp; Live OPD
        </Text>
        <Text className="text-xs text-mauve mt-0.5">
          Real-time token status, 1-tap check-in &amp; prep checklists
        </Text>
      </View>

      <WakingUpBanner />

      {summaryQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="p-4 gap-4 pb-10"
          refreshControl={
            <RefreshControl
              refreshing={summaryQuery.isRefetching}
              onRefresh={onRefresh}
              tintColor="#4C324B"
            />
          }
        >
          {statusFeedback && (
            <View className="rounded-2xl bg-emerald-50 border border-emerald/35 p-4">
              <Text className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 mb-1">
                Asha Confirmation
              </Text>
              <Text className="text-xs text-noir leading-4">{statusFeedback}</Text>
            </View>
          )}

          {appointments.length === 0 ? (
            <View className="rounded-3xl bg-white border border-mauve/20 p-6 items-center">
              <Calendar size={30} color="#4C324B" />
              <Text className="mt-3 text-base font-bold text-noir">
                No Appointments Scheduled
              </Text>
              <Text className="mt-1 text-xs text-mauve text-center">
                Head to the Talk to Asha tab to book an OPD consultation or diagnostic scan.
              </Text>
            </View>
          ) : (
            appointments.map((appt) => {
              const queue = queuesByDept.get(appt.department);
              const prepOpen = !!expandedPrep[appt.appointment_id];
              const prepSteps =
                (appt.procedure_code && PREP_GUIDANCE[appt.procedure_code]) || [
                  'Arrive 15 minutes before slot for vital signs.',
                  'Bring government photo ID, insurance/TPA card, and prior prescriptions.',
                ];
              const isBusy = busyApptId === appt.appointment_id;
              const isCancelled = appt.status === 'CANCELLED';

              return (
                <View
                  key={appt.appointment_id}
                  className="rounded-3xl bg-white border border-mauve/20 p-5 shadow-sm"
                >
                  {/* Top Row: Dept + Token Badge */}
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="flex-1">
                      <View className="flex-row items-center gap-2 mb-1">
                        <View className="px-2.5 py-0.5 rounded-full bg-ivory border border-plum/20">
                          <Text className="text-[10px] font-bold uppercase text-plum">
                            {appt.department}
                          </Text>
                        </View>
                        <View
                          className={`px-2.5 py-0.5 rounded-full ${
                            appt.status === 'CHECKED_IN'
                              ? 'bg-emerald-50'
                              : appt.status === 'NO_SHOW' || isCancelled
                              ? 'bg-red-50'
                              : 'bg-amber-50'
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-bold ${
                              appt.status === 'CHECKED_IN'
                                ? 'text-emerald-700'
                                : appt.status === 'NO_SHOW' || isCancelled
                                ? 'text-crimson'
                                : 'text-amber-700'
                            }`}
                          >
                            {appt.status}
                          </Text>
                        </View>
                      </View>
                      <Text className="text-lg font-bold text-noir">
                        {appt.doctor_name || appt.doctor_id}
                      </Text>
                    </View>

                    {/* Large Tabular Token Badge */}
                    <View className="bg-noir rounded-2xl px-3.5 py-2 items-center min-w-[82px]">
                      <Text className="text-[9px] font-bold uppercase tracking-widest text-sand/75">
                        TOKEN
                      </Text>
                      <Text
                        className="text-base font-bold text-alabaster"
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {appt.token_number || 'OPD'}
                      </Text>
                    </View>
                  </View>

                  {/* Schedule & OPD Room Details */}
                  <View className="mt-3.5 pt-3.5 border-t border-mauve/15 gap-2">
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-2">
                        <Clock size={14} color="#4C324B" />
                        <Text
                          className="text-sm font-semibold text-noir"
                          style={{ fontVariant: ['tabular-nums'] }}
                        >
                          {appt.slot_date} at {appt.slot_time}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-1.5">
                        <MapPin size={14} color="#8A7385" />
                        <Text className="text-xs font-semibold text-mauve">
                          {appt.room_no || 'OPD Desk'}
                        </Text>
                      </View>
                    </View>

                    {queue && (
                      <View className="bg-alabaster rounded-xl px-3 py-2 flex-row items-center justify-between border border-mauve/15">
                        <View className="flex-row items-center gap-2">
                          <Stethoscope size={14} color="#10B981" />
                          <Text className="text-xs font-medium text-noir">
                            Live Queue: Running{' '}
                            <Text className="font-bold text-plum">
                              {queue.current_token}
                            </Text>
                          </Text>
                        </View>
                        <Text
                          className="text-xs font-semibold text-emerald-700"
                          style={{ fontVariant: ['tabular-nums'] }}
                        >
                          {queue.waiting_count} waiting · ~{queue.avg_wait_min}m
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* 1-Tap Action Bar */}
                  {!isCancelled && (
                    <View className="mt-4 flex-row gap-2">
                      <Pressable
                        disabled={isBusy}
                        onPress={() =>
                          void runQuickAppointmentTurn(
                            appt,
                            `I have arrived at the hospital, please check me in for ${appt.department}`,
                            'Check-In'
                          )
                        }
                        className="flex-1 bg-plum rounded-xl py-2.5 flex-row items-center justify-center gap-1.5 active:opacity-85"
                      >
                        <CheckCircle2 size={14} color="#FFFFFF" />
                        <Text className="text-xs font-bold text-white">
                          {isBusy ? 'Working…' : 'Check-In'}
                        </Text>
                      </Pressable>

                      <Pressable
                        disabled={isBusy}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setRescheduleTarget(appt);
                        }}
                        className="flex-1 bg-ivory border border-mauve/30 rounded-xl py-2.5 flex-row items-center justify-center gap-1.5 active:opacity-80"
                      >
                        <RefreshCw size={13} color="#1B0B1E" />
                        <Text className="text-xs font-bold text-noir">Reschedule</Text>
                      </Pressable>

                      <Pressable
                        disabled={isBusy}
                        onPress={() => handleCancelConfirm(appt)}
                        className="px-3.5 bg-red-50 border border-crimson/25 rounded-xl py-2.5 flex-row items-center justify-center gap-1 active:opacity-80"
                      >
                        <XCircle size={14} color="#EF4444" />
                        <Text className="text-xs font-bold text-crimson">Cancel</Text>
                      </Pressable>
                    </View>
                  )}

                  {/* Expandable Prep Instructions */}
                  <Pressable
                    onPress={() =>
                      setExpandedPrep((prev) => ({
                        ...prev,
                        [appt.appointment_id]: !prev[appt.appointment_id],
                      }))
                    }
                    className="mt-3 pt-3 border-t border-mauve/15 flex-row items-center justify-between"
                  >
                    <Text className="text-xs font-bold text-plum">
                      {appt.procedure_code
                        ? `Prep Checklist (${appt.procedure_code})`
                        : 'Visit & Document Checklist'}
                    </Text>
                    {prepOpen ? (
                      <ChevronUp size={15} color="#4C324B" />
                    ) : (
                      <ChevronDown size={15} color="#4C324B" />
                    )}
                  </Pressable>

                  {prepOpen && (
                    <View className="mt-2 gap-1.5 bg-alabaster rounded-xl p-3">
                      {prepSteps.map((step, idx) => (
                        <Text key={idx} className="text-xs text-noir leading-4">
                          • {step}
                        </Text>
                      ))}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Manual Reschedule Modal */}
      <Modal
        visible={Boolean(rescheduleTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setRescheduleTarget(null)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl p-5 gap-4 border-t border-mauve/25">
            <View className="flex-row items-center justify-between">
              <View>
                <Text className="text-base font-bold text-noir">Reschedule Visit</Text>
                <Text className="text-xs text-mauve mt-0.5">
                  {rescheduleTarget?.doctor_name || rescheduleTarget?.department} ·{' '}
                  {rescheduleTarget?.appointment_id}
                </Text>
              </View>
              <Pressable
                onPress={() => setRescheduleTarget(null)}
                className="px-3 py-1.5 rounded-full bg-ivory"
              >
                <Text className="text-xs font-bold text-plum">Close</Text>
              </Pressable>
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-bold uppercase tracking-wider text-mauve">
                New Date (YYYY-MM-DD)
              </Text>
              <TextInput
                value={rescheduleDate}
                onChangeText={setRescheduleDate}
                placeholder="2026-12-30"
                placeholderTextColor="#8A6C86"
                className="bg-ivory border border-mauve/30 rounded-xl px-3.5 py-2.5 text-sm text-noir"
              />
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-bold uppercase tracking-wider text-mauve">
                Select Time Slot
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {['09:30', '10:30', '11:30', '14:00', '16:00'].map((slot) => {
                  const active = rescheduleTime === slot;
                  return (
                    <Pressable
                      key={slot}
                      onPress={() => setRescheduleTime(slot)}
                      className={`px-3.5 py-2 rounded-xl border ${
                        active ? 'bg-plum border-plum' : 'bg-ivory border-mauve/25'
                      }`}
                    >
                      <Text className={`text-xs font-bold ${active ? 'text-white' : 'text-noir'}`}>
                        {slot}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Pressable
              disabled={Boolean(busyApptId)}
              onPress={() => void handleManualReschedule()}
              className="bg-plum-cta rounded-2xl py-3.5 items-center justify-center active:opacity-90"
            >
              <Text className="text-sm font-bold text-ivory">
                {busyApptId ? 'Rescheduling…' : 'Confirm New Slot'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
