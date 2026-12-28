import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  Mic,
  MicOff,
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
  Radio,
  UserCheck,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { CoveLogo } from '@/components/CoveLogo';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { useSupervisorSocket } from '@/hooks/useSupervisorSocket';
import { useWebRtcCall } from '@/hooks/useWebRtcCall';
import { useAuthStore } from '@/store/useAuthStore';

const ROLE_LABELS: Record<string, string> = {
  staff: 'Front Desk',
  nurse: 'Triage Nurse',
  admin: 'Hospital Admin',
};

export default function SupervisorCommandScreen() {
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);
  const queryClient = useQueryClient();

  const { isLive, lastEventLabel } = useSupervisorSocket(true);
  const staffCall = useWebRtcCall('staff');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [outreachNotice, setOutreachNotice] = useState<string | null>(null);

  const pulseOpacity = useSharedValue(1);
  useEffect(() => {
    pulseOpacity.value = withRepeat(
      withSequence(withTiming(0.25, { duration: 700 }), withTiming(1, { duration: 700 })),
      -1,
      true
    );
  }, [pulseOpacity]);
  const liveDotStyle = useAnimatedStyle(() => ({ opacity: pulseOpacity.value }));

  const analyticsQuery = useQuery({
    queryKey: ['supervisor-analytics'],
    queryFn: coveApi.analytics,
  });

  const escalationsQuery = useQuery({
    queryKey: ['supervisor-escalations'],
    queryFn: coveApi.escalations,
  });

  const hospitalQuery = useQuery({
    queryKey: ['hospital-overview'],
    queryFn: coveApi.hospitalOverview,
  });

  const onRefresh = async () => {
    await Promise.all([
      analyticsQuery.refetch(),
      escalationsQuery.refetch(),
      hospitalQuery.refetch(),
    ]);
  };

  const handleEscalationAction = async (
    escalationId: string,
    action: 'claim' | 'resolve'
  ) => {
    setBusyId(escalationId);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await coveApi.escalationAction(escalationId, {
        action,
        staff_name: user?.full_name || 'Supervisor',
        notes: `${action === 'claim' ? 'Claimed' : 'Resolved'} from Cove Mobile`,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await queryClient.invalidateQueries({ queryKey: ['supervisor-escalations'] });
      await queryClient.invalidateQueries({ queryKey: ['supervisor-analytics'] });
    } catch (err) {
      Alert.alert('Escalation Error', err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleOutreach = async (patientId: string, reason: 'no_show_recovery' | 'prep_reminder') => {
    setBusyId(patientId);
    setOutreachNotice(null);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const res = await coveApi.triggerOutreach({ patient_id: patientId, reason });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setOutreachNotice(
        `Sent ${reason.replace(/_/g, ' ')} to ${patientId}: "${res.initial_message}"`
      );
      await queryClient.invalidateQueries({ queryKey: ['supervisor-journeys'] });
      await queryClient.invalidateQueries({ queryKey: ['hospital-overview'] });
    } catch (err) {
      Alert.alert('Outreach Failed', err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusyId(null);
    }
  };

  const analytics = analyticsQuery.data;
  const escalations = escalationsQuery.data?.escalations || [];
  const appointments = hospitalQuery.data?.appointments || [];
  const apptPatientLookup = new Map(
    appointments.map((a) => [a.appointment_id, a.patient_id])
  );
  const noShowWatch = analytics?.no_show_risk_watch || [];

  const kpis = [
    {
      label: 'Inbound Journeys',
      value: String(analytics?.total_journeys ?? 0),
      tone: 'text-noir',
    },
    {
      label: 'Completion Rate',
      value: `${analytics?.journey_completion_rate ?? 0}%`,
      tone: 'text-emerald-700',
    },
    {
      label: 'Mean Latency',
      value: `${Math.round(analytics?.mean_orchestration_ms ?? 0)}ms`,
      tone: 'text-emerald-700',
    },
    {
      label: 'P95 Ceiling',
      value: `${Math.round(analytics?.p95_orchestration_ms ?? 0)}ms`,
      tone: 'text-plum',
    },
    {
      label: 'Open Escalations',
      value: String(analytics?.open_escalations ?? 0),
      tone: (analytics?.open_escalations ?? 0) > 0 ? 'text-crimson' : 'text-noir',
    },
    {
      label: 'Active Doctors',
      value: String(hospitalQuery.data?.doctors?.length ?? 7),
      tone: 'text-noir',
    },
  ];

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      {/* Deep Plum Noir Command Header */}
      <View className="bg-noir px-5 pt-2.5 pb-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-1">
            <View className="flex-row items-center gap-2">
              <CoveLogo theme="dark" size="sm" showTagline={false} />
              {user?.role && ROLE_LABELS[user.role] && (
                <View className="px-2.5 py-0.5 rounded-full bg-sand/20 border border-sand/30">
                  <Text className="text-[10px] font-bold text-sand">
                    {ROLE_LABELS[user.role]}
                  </Text>
                </View>
              )}
              <View className="flex-row items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-noir-card border border-sand/20">
                <Animated.View
                  style={[
                    liveDotStyle,
                    {
                      width: 7,
                      height: 7,
                      borderRadius: 3.5,
                      backgroundColor: isLive ? '#2E7D5B' : '#D97706',
                    },
                  ]}
                />
                <Text className="text-[10px] font-bold uppercase text-sand">
                  {isLive ? 'Live WS' : 'Reconnecting'}
                </Text>
              </View>
            </View>
            <Text className="text-xs text-sand/70 mt-0.5">
              {user?.full_name} · {user?.department}
              {lastEventLabel ? ` · Last: ${lastEventLabel}` : ''}
            </Text>
          </View>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              void clearSession().then(() => router.replace('/(auth)/login'));
            }}
            className="p-2.5 rounded-xl bg-noir-card border border-sand/15"
          >
            <LogOut size={16} color="#E6C8B2" />
          </Pressable>
        </View>
      </View>

      <WakingUpBanner />

      {staffCall.callState !== 'idle' && (
        <View className="mx-4 mt-2 rounded-2xl bg-noir border border-sand/50 p-3 flex-row items-center justify-between gap-2">
          <View className="flex-1">
            <Text className="text-xs font-bold text-alabaster">
              {staffCall.callState === 'connected'
                ? `Live 2-Way Call (${staffCall.activeJourneyId})`
                : staffCall.callState === 'calling'
                ? `Ringing Patient (${staffCall.activeJourneyId})…`
                : staffCall.callState === 'connecting'
                ? `Connecting WebRTC (${staffCall.activeJourneyId})…`
                : staffCall.errorMsg || 'Call Error'}
            </Text>
            {staffCall.errorMsg && staffCall.callState !== 'error' && (
              <Text className="text-[11px] text-sand/85 mt-0.5">{staffCall.errorMsg}</Text>
            )}
          </View>
          <View className="flex-row items-center gap-1.5">
            {staffCall.supportsNativeWebRtc && (
              <Pressable
                onPress={staffCall.toggleMute}
                className="px-2.5 py-1.5 rounded-xl bg-white/15 flex-row items-center gap-1"
              >
                {staffCall.isMuted ? (
                  <MicOff size={13} color="#FAF4EC" />
                ) : (
                  <Mic size={13} color="#FAF4EC" />
                )}
                <Text className="text-[11px] font-semibold text-alabaster">
                  {staffCall.isMuted ? 'Unmute' : 'Mute'}
                </Text>
              </Pressable>
            )}
            <Pressable
              onPress={staffCall.endCall}
              className="px-3 py-1.5 rounded-xl bg-rose-600 flex-row items-center gap-1"
            >
              <PhoneOff size={13} color="#FFFFFF" />
              <Text className="text-[11px] font-bold text-white">End</Text>
            </Pressable>
          </View>
        </View>
      )}

      {analyticsQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="pb-10"
          refreshControl={
            <RefreshControl
              refreshing={analyticsQuery.isRefetching || escalationsQuery.isRefetching}
              onRefresh={onRefresh}
              tintColor="#4C324B"
            />
          }
        >
          {/* KPI Horizontal Carousel */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="px-4 py-4 gap-3"
          >
            {kpis.map((kpi) => (
              <View
                key={kpi.label}
                className="w-36 rounded-2xl bg-white border border-mauve/20 p-4 shadow-sm"
              >
                <Text className="text-[10px] font-bold uppercase tracking-wider text-mauve">
                  {kpi.label}
                </Text>
                <Text
                  className={`mt-1.5 text-2xl font-bold ${kpi.tone}`}
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {kpi.value}
                </Text>
              </View>
            ))}
          </ScrollView>

          {outreachNotice && (
            <View className="mx-4 mb-4 rounded-2xl bg-emerald-50 border border-emerald/35 p-4">
              <Text className="text-[11px] font-bold uppercase text-emerald-800 mb-1">
                Proactive Outreach Dispatched
              </Text>
              <Text className="text-xs text-noir leading-4">{outreachNotice}</Text>
            </View>
          )}

          {/* Real-Time Escalation Feed */}
          <View className="px-4 gap-3">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <Radio size={15} color="#EF4444" />
                <Text className="text-sm font-bold text-noir">
                  Real-Time Triage &amp; Escalations
                </Text>
              </View>
              <Text className="text-xs font-semibold text-mauve">
                {escalations.filter((e) => e.status === 'OPEN').length} open
              </Text>
            </View>

            {escalations.length === 0 ? (
              <View className="rounded-2xl bg-white border border-mauve/20 p-5 items-center">
                <CheckCircle2 size={24} color="#10B981" />
                <Text className="mt-2 text-xs font-semibold text-mauve">
                  All clear — zero escalation tickets right now.
                </Text>
              </View>
            ) : (
              escalations.slice(0, 12).map((esc) => {
                const isCritical = esc.urgency === 'CRITICAL';
                const isResolved = esc.status === 'RESOLVED';
                const isClaimed = esc.status === 'CLAIMED';

                return (
                  <View
                    key={esc.escalation_id}
                    className={`rounded-2xl p-4 border shadow-sm ${
                      isResolved
                        ? 'bg-white border-mauve/20 opacity-75'
                        : isCritical
                        ? 'bg-red-50/85 border-crimson/45'
                        : 'bg-amber-50/85 border-amber/45'
                    }`}
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-row items-center gap-2">
                        <AlertTriangle
                          size={15}
                          color={isCritical ? '#EF4444' : '#F59E0B'}
                        />
                        <Text
                          className={`text-xs font-bold uppercase ${
                            isCritical ? 'text-crimson' : 'text-amber-700'
                          }`}
                        >
                          {esc.urgency} · {esc.escalation_id}
                        </Text>
                      </View>
                      <View className="px-2.5 py-0.5 rounded-full bg-white border border-mauve/20">
                        <Text className="text-[10px] font-bold text-noir">
                          {esc.status}
                        </Text>
                      </View>
                    </View>

                    <Text className="mt-2 text-sm font-bold text-noir">
                      {esc.reason}
                    </Text>
                    <Text className="mt-1 text-xs text-noir/80 leading-4">
                      {esc.summary}
                    </Text>

                    {esc.assigned_staff ? (
                      <Text className="mt-1.5 text-[11px] font-semibold text-plum">
                        Assigned: {esc.assigned_staff}
                      </Text>
                    ) : null}

                    {!isResolved && (
                      <View className="mt-3 flex-row flex-wrap gap-2">
                        <Pressable
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                            void staffCall.startCall(
                              esc.journey_id,
                              user?.full_name || 'Front-Desk Staff'
                            );
                          }}
                          className="px-3.5 bg-plum rounded-xl py-2.5 flex-row items-center justify-center gap-1.5 active:opacity-85"
                        >
                          <PhoneCall size={14} color="#FFFFFF" />
                          <Text className="text-xs font-bold text-white">Join Call</Text>
                        </Pressable>
                        {!isClaimed && (
                          <Pressable
                            disabled={busyId === esc.escalation_id}
                            onPress={() =>
                              void handleEscalationAction(esc.escalation_id, 'claim')
                            }
                            className="flex-1 bg-noir rounded-xl py-2.5 flex-row items-center justify-center gap-1.5 active:opacity-85"
                          >
                            <UserCheck size={14} color="#FFFFFF" />
                            <Text className="text-xs font-bold text-white">
                              Claim Ticket
                            </Text>
                          </Pressable>
                        )}
                        <Pressable
                          disabled={busyId === esc.escalation_id}
                          onPress={() =>
                            void handleEscalationAction(esc.escalation_id, 'resolve')
                          }
                          className="flex-1 bg-emerald-600 rounded-xl py-2.5 flex-row items-center justify-center gap-1.5 active:opacity-85"
                        >
                          <CheckCircle2 size={14} color="#FFFFFF" />
                          <Text className="text-xs font-bold text-white">Resolve</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>

          {/* No-Show Recovery & Proactive Outreach */}
          <View className="px-4 mt-6 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-sm font-bold text-noir">
                No-Show Watch &amp; Proactive Outreach
              </Text>
              <Text className="text-xs text-mauve">{noShowWatch.length} flagged</Text>
            </View>

            {(noShowWatch.length > 0
              ? noShowWatch
              : [
                  {
                    appointment_id: 'APT-5003',
                    patient_name: 'Amitabh Joshi',
                    department: 'Gastroenterology',
                    slot_date: 'Today',
                    slot_time: '09:30',
                    status: 'NO_SHOW',
                    no_show_risk: 0.78,
                  },
                ]
            ).map((item) => {
              const targetPatientId =
                apptPatientLookup.get(item.appointment_id) || 'PAT-1003';
              const reason =
                item.status === 'NO_SHOW' ? 'no_show_recovery' : 'prep_reminder';

              return (
                <View
                  key={item.appointment_id}
                  className="rounded-2xl bg-white border border-mauve/20 p-4 shadow-sm"
                >
                  <View className="flex-row items-center justify-between">
                    <View className="flex-1">
                      <Text className="text-sm font-bold text-noir">
                        {item.patient_name}
                      </Text>
                      <Text className="text-xs text-mauve mt-0.5">
                        {item.department} · {item.slot_date} {item.slot_time} ·{' '}
                        {Math.round(item.no_show_risk * 100)}% risk
                      </Text>
                    </View>
                    <View
                      className={`px-2.5 py-0.5 rounded-full ${
                        item.status === 'NO_SHOW' ? 'bg-red-50' : 'bg-amber-50'
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-bold ${
                          item.status === 'NO_SHOW' ? 'text-crimson' : 'text-amber-700'
                        }`}
                      >
                        {item.status}
                      </Text>
                    </View>
                  </View>

                  <Pressable
                    disabled={busyId === targetPatientId}
                    onPress={() => void handleOutreach(targetPatientId, reason)}
                    className="mt-3 bg-plum rounded-xl py-2.5 px-3 flex-row items-center justify-center gap-2 active:opacity-85"
                  >
                    <PhoneForwarded size={14} color="#FFFFFF" />
                    <Text className="text-xs font-bold text-white">
                      {busyId === targetPatientId
                        ? 'Dispatching…'
                        : item.status === 'NO_SHOW'
                        ? 'Trigger Asha Recovery Outreach'
                        : 'Send Proactive Prep Reminder'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
