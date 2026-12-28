import React, { useEffect, useMemo, useState } from 'react';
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
  AlertTriangle,
  ChevronLeft,
  ChevronUp,
  Layers,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Play,
  Search,
  Sparkles,
  Users,
  Wrench,
  X,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { WORKFLOW_STAGES } from '@/constants/theme';
import { useSupervisorSocket } from '@/hooks/useSupervisorSocket';
import { useWebRtcCall } from '@/hooks/useWebRtcCall';
import { useAuthStore } from '@/store/useAuthStore';
import type { DemoScenario } from '@/types/api';

export default function SupervisorLiveCallsScreen() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  useSupervisorSocket(true);
  const staffCall = useWebRtcCall('staff');

  const [viewMode, setViewMode] = useState<'patients' | 'journeys'>('patients');
  const [patientSearch, setPatientSearch] = useState('');
  const [patientFilter, setPatientFilter] = useState<'all' | 'active' | 'escalated' | 'records'>('all');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [patientTab, setPatientTab] = useState<'chat' | 'records' | 'tools'>('chat');

  const [selectedJourneyId, setSelectedJourneyId] = useState<string | null>(null);
  const [contextOpen, setContextOpen] = useState(false);
  const [scenariosOpen, setScenariosOpen] = useState(false);
  const [runningScenarioId, setRunningScenarioId] = useState<string | null>(null);

  const patientsQuery = useQuery({
    queryKey: ['supervisor-patients'],
    queryFn: coveApi.supervisorPatients,
    refetchInterval: 30000,
  });

  const patientDetailQuery = useQuery({
    queryKey: ['supervisor-patient-detail', selectedPatientId],
    queryFn: () => coveApi.supervisorPatientDetail(selectedPatientId!),
    enabled: Boolean(selectedPatientId),
  });

  const journeysQuery = useQuery({
    queryKey: ['supervisor-journeys'],
    queryFn: () => coveApi.listJourneys(30),
  });

  const patients = patientsQuery.data?.patients || [];
  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    return patients.filter((item) => {
      if (patientFilter === 'active' && !item.latest_journey) return false;
      if (patientFilter === 'escalated' && item.open_escalation_count === 0) return false;
      if (patientFilter === 'records' && item.appointment_count + item.report_count === 0) return false;
      if (!q) return true;
      return (
        item.patient.full_name.toLowerCase().includes(q) ||
        item.patient.patient_id.toLowerCase().includes(q) ||
        (item.patient.phone || '').toLowerCase().includes(q)
      );
    });
  }, [patients, patientFilter, patientSearch]);

  const journeys = journeysQuery.data?.journeys || [];

  useEffect(() => {
    if (!selectedJourneyId && journeys.length > 0) {
      setSelectedJourneyId(journeys[0].journey_id);
    }
  }, [journeys, selectedJourneyId]);

  const detailQuery = useQuery({
    queryKey: ['journey-detail', selectedJourneyId],
    queryFn: () => coveApi.getJourney(selectedJourneyId!),
    enabled: Boolean(selectedJourneyId),
  });

  const scenariosQuery = useQuery({
    queryKey: ['demo-scenarios'],
    queryFn: coveApi.demoScenarios,
  });

  const runDemoScenario = async (scenario: DemoScenario) => {
    setRunningScenarioId(scenario.id);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const j = await coveApi.createJourney({
        channel: scenario.channel,
        language: scenario.language,
      });
      setSelectedJourneyId(j.journey_id);
      setScenariosOpen(false);
      for (const turn of scenario.turns) {
        await coveApi.postTurn(j.journey_id, {
          text: turn,
          channel: scenario.channel,
          language: scenario.language,
        });
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await queryClient.invalidateQueries({ queryKey: ['supervisor-journeys'] });
      await queryClient.invalidateQueries({ queryKey: ['journey-detail', j.journey_id] });
    } catch (err) {
      Alert.alert('Demo Scenario Error', err instanceof Error ? err.message : 'Failed');
    } finally {
      setRunningScenarioId(null);
    }
  };

  const detail = detailQuery.data;
  const currentState = detail?.journey.current_state || 'CALL_STARTED';
  const turns = detail?.turns || [];
  const toolCalls = detail?.tool_calls || [];

  const pDetail = patientDetailQuery.data;
  const pJourney = pDetail?.selected_journey || null;
  const pOpenEsc = (pDetail?.patient_escalations || []).find((e) => e.status !== 'RESOLVED');

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      {/* Header + Mode Switcher + Demo Launcher */}
      <View className="px-5 pt-2 pb-3 bg-white border-b border-mauve/15 gap-2.5">
        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-2">
            <Text className="text-xl font-bold text-noir tracking-tight">
              {viewMode === 'patients' ? 'Patient Explorer' : 'Live Call Inspector'}
            </Text>
            <Text className="text-xs text-mauve mt-0.5">
              {viewMode === 'patients'
                ? `${patients.length} registered patients · Tap to inspect or call`
                : `${journeys.length} recorded journeys · Live FSM & PII-masked slots`}
            </Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            {viewMode === 'journeys' && selectedJourneyId && (
              <Pressable
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  void staffCall.startCall(selectedJourneyId, user?.full_name || 'Supervisor');
                }}
                className="px-3 py-2 rounded-xl bg-emerald-600 flex-row items-center gap-1 active:opacity-85"
              >
                <PhoneCall size={13} color="#FFFFFF" />
                <Text className="text-xs font-bold text-white">Call</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync();
                setScenariosOpen(true);
              }}
              className="px-3 py-2 rounded-xl bg-plum flex-row items-center gap-1.5 active:opacity-85"
            >
              <Play size={13} color="#FFFFFF" fill="#FFFFFF" />
              <Text className="text-xs font-bold text-white">Demo</Text>
            </Pressable>
          </View>
        </View>

        <View className="flex-row bg-ivory rounded-xl p-1 border border-mauve/20">
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              setViewMode('patients');
            }}
            className={`flex-1 py-1.5 rounded-lg flex-row items-center justify-center gap-1.5 ${
              viewMode === 'patients' ? 'bg-noir' : ''
            }`}
          >
            <Users size={13} color={viewMode === 'patients' ? '#FAF4EC' : '#8A7385'} />
            <Text
              className={`text-xs font-bold ${
                viewMode === 'patients' ? 'text-alabaster' : 'text-mauve'
              }`}
            >
              All Patients ({patients.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              setViewMode('journeys');
            }}
            className={`flex-1 py-1.5 rounded-lg flex-row items-center justify-center gap-1.5 ${
              viewMode === 'journeys' ? 'bg-noir' : ''
            }`}
          >
            <Layers size={13} color={viewMode === 'journeys' ? '#FAF4EC' : '#8A7385'} />
            <Text
              className={`text-xs font-bold ${
                viewMode === 'journeys' ? 'text-alabaster' : 'text-mauve'
              }`}
            >
              All Journeys ({journeys.length})
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Active 2-Way Staff WebRTC Call Banner */}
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

      {viewMode === 'patients' ? (
        <View className="flex-1">
          {/* Search + Filter */}
          <View className="px-4 pt-3 pb-2 gap-2 bg-white border-b border-mauve/10">
            <View className="flex-row items-center bg-alabaster border border-mauve/25 rounded-xl px-3 py-2 gap-2">
              <Search size={15} color="#8A7385" />
              <TextInput
                value={patientSearch}
                onChangeText={setPatientSearch}
                placeholder="Search name, UHID, or phone..."
                placeholderTextColor="#8A7385"
                className="flex-1 text-xs text-noir"
              />
              {patientSearch ? (
                <Pressable onPress={() => setPatientSearch('')}>
                  <X size={14} color="#8A7385" />
                </Pressable>
              ) : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Has AI Chat' },
                  { id: 'escalated', label: 'Escalated' },
                  { id: 'records', label: 'With Records' },
                ] as const
              ).map((f) => {
                const active = patientFilter === f.id;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPatientFilter(f.id);
                    }}
                    className={`px-3 py-1 rounded-full border ${
                      active ? 'bg-noir border-noir' : 'bg-ivory border-mauve/25'
                    }`}
                  >
                    <Text className={`text-[11px] font-bold ${active ? 'text-alabaster' : 'text-noir'}`}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {patientsQuery.isLoading ? (
            <LoadingSkeleton rows={4} />
          ) : (
            <ScrollView
              className="flex-1 px-4"
              contentContainerClassName="py-3 gap-2.5 pb-20"
              refreshControl={
                <RefreshControl
                  refreshing={patientsQuery.isRefetching}
                  onRefresh={() => {
                    void patientsQuery.refetch();
                  }}
                  tintColor="#4C324B"
                />
              }
            >
              {filteredPatients.length === 0 ? (
                <View className="rounded-2xl bg-white border border-mauve/20 p-6 items-center">
                  <Text className="text-xs text-mauve">No matching patients found.</Text>
                </View>
              ) : (
                filteredPatients.map((item) => {
                  const isEsc = item.open_escalation_count > 0;
                  const stageLabel = item.latest_journey
                    ? item.latest_journey.current_state.replace(/_/g, ' ')
                    : 'No active AI chat';
                  return (
                    <Pressable
                      key={item.patient.patient_id}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setSelectedPatientId(item.patient.patient_id);
                        setPatientTab('chat');
                      }}
                      className={`rounded-2xl p-4 border shadow-sm active:opacity-85 ${
                        isEsc ? 'bg-red-50/70 border-crimson/40' : 'bg-white border-mauve/20'
                      }`}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <View className="flex-1">
                          <Text className="text-sm font-bold text-noir">
                            {item.patient.full_name}
                          </Text>
                          <Text className="text-[11px] text-mauve mt-0.5">
                            {item.patient.patient_id} · {item.patient.phone}
                          </Text>
                        </View>
                        <View
                          className={`px-2.5 py-1 rounded-full ${
                            isEsc
                              ? 'bg-crimson'
                              : item.latest_journey
                              ? 'bg-emerald-50 border border-emerald/35'
                              : 'bg-ivory border border-mauve/20'
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-bold ${
                              isEsc
                                ? 'text-white'
                                : item.latest_journey
                                ? 'text-emerald-700'
                                : 'text-mauve'
                            }`}
                          >
                            {isEsc ? 'Escalated' : item.latest_journey ? 'Live AI' : 'EHR Only'}
                          </Text>
                        </View>
                      </View>
                      <View className="mt-2.5 flex-row items-center justify-between">
                        <Text className="text-[11px] font-semibold text-plum" numberOfLines={1}>
                          {stageLabel}
                        </Text>
                        <Text className="text-[11px] text-mauve">
                          {item.appointment_count} appts · {item.report_count} reports
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          )}
        </View>
      ) : (
        <>

      {/* Active Journey Selector */}
      <View className="bg-white border-b border-mauve/15">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="px-4 py-2.5 gap-2"
        >
          {journeys.map((j) => {
            const active = j.journey_id === selectedJourneyId;
            return (
              <Pressable
                key={j.journey_id}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setSelectedJourneyId(j.journey_id);
                }}
                className={`px-3 py-1.5 rounded-xl border ${
                  active ? 'bg-noir border-noir' : 'bg-alabaster border-mauve/25'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${
                    active ? 'text-alabaster' : 'text-noir'
                  }`}
                >
                  {j.journey_id} · {j.active_channel.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* 10-Stage FSM Progress Stepper */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="px-4 pb-3 gap-1.5"
        >
          {WORKFLOW_STAGES.map((stage, idx) => {
            const isCurrent = stage.id === currentState;
            const currentIdx = WORKFLOW_STAGES.findIndex((s) => s.id === currentState);
            const isDone = currentIdx > idx && currentState !== 'ESCALATED_TO_HUMAN';
            const isEsc = isCurrent && stage.id === 'ESCALATED_TO_HUMAN';

            return (
              <View
                key={stage.id}
                className={`px-2.5 py-1 rounded-full border ${
                  isEsc
                    ? 'bg-crimson border-crimson'
                    : isCurrent
                    ? 'bg-plum border-plum'
                    : isDone
                    ? 'bg-emerald-50 border-emerald/35'
                    : 'bg-ivory border-mauve/20'
                }`}
              >
                <Text
                  className={`text-[10px] font-bold ${
                    isCurrent || isEsc
                      ? 'text-white'
                      : isDone
                      ? 'text-emerald-700'
                      : 'text-mauve'
                  }`}
                >
                  {idx + 1}. {stage.short}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      </View>

      {/* Transcript Stream */}
      {journeysQuery.isLoading || detailQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <ScrollView
          className="flex-1 px-4"
          contentContainerClassName="py-4 gap-3 pb-24"
          refreshControl={
            <RefreshControl
              refreshing={detailQuery.isRefetching}
              onRefresh={() => {
                void detailQuery.refetch();
              }}
              tintColor="#4C324B"
            />
          }
        >
          {turns.length === 0 ? (
            <View className="rounded-2xl bg-white border border-mauve/20 p-6 items-center">
              <Text className="text-xs text-mauve">
                No conversation turns logged on {selectedJourneyId} yet.
              </Text>
            </View>
          ) : (
            turns.map((turn) => {
              const isPatient = turn.speaker === 'patient';
              return (
                <View
                  key={turn.turn_id}
                  className={`max-w-[88%] rounded-2xl px-4 py-3 ${
                    isPatient
                      ? 'self-end bg-noir'
                      : 'self-start bg-white border border-mauve/20 shadow-sm'
                  }`}
                >
                  <Text
                    className={`text-[10px] font-bold uppercase mb-1 ${
                      isPatient ? 'text-sand/80' : 'text-plum'
                    }`}
                  >
                    {turn.speaker} · {turn.channel} · {turn.language}
                  </Text>
                  <Text
                    className={`text-sm leading-5 ${
                      isPatient ? 'text-alabaster' : 'text-noir'
                    }`}
                  >
                    {turn.masked_text}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Collapsible Extracted Slots & Tool Calls Bottom Trigger */}
      {detail && (
        <View className="px-4 py-3 bg-white border-t border-mauve/20">
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              setContextOpen(true);
            }}
            className="bg-noir rounded-2xl px-4 py-3 flex-row items-center justify-between"
          >
            <View className="flex-row items-center gap-2">
              <Layers size={16} color="#E6C8B2" />
              <Text className="text-xs font-bold text-alabaster">
                Extracted Context &amp; Tool Calls ({toolCalls.length})
              </Text>
            </View>
            <ChevronUp size={16} color="#E6C8B2" />
          </Pressable>
        </View>
      )}
        </>
      )}

      {/* Extracted Context Bottom Sheet Modal */}
      <Modal
        visible={contextOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setContextOpen(false)}
      >
        <SafeAreaView className="flex-1 bg-alabaster">
          <View className="px-5 py-3.5 bg-white border-b border-mauve/20 flex-row items-center justify-between">
            <Text className="text-base font-bold text-noir">
              Extracted Slots &amp; Tool Telemetry
            </Text>
            <Pressable
              onPress={() => setContextOpen(false)}
              className="p-2 rounded-full bg-ivory"
            >
              <X size={18} color="#1B0B1E" />
            </Pressable>
          </View>

          <ScrollView className="flex-1 p-4" contentContainerClassName="gap-4 pb-10">
            <View className="rounded-2xl bg-white border border-mauve/20 p-4">
              <Text className="text-xs font-bold uppercase tracking-wider text-plum mb-2">
                PII-Masked Journey Slots
              </Text>
              <Text className="text-xs font-mono text-noir leading-5">
                {JSON.stringify(detail?.journey.slots || {}, null, 2)}
              </Text>
            </View>

            <View className="gap-2.5">
              <Text className="text-xs font-bold uppercase tracking-wider text-mauve px-1">
                Executed Hospital Tools ({toolCalls.length})
              </Text>
              {toolCalls.map((tc, idx) => (
                <View
                  key={tc.call_id || idx}
                  className="rounded-2xl bg-white border border-mauve/20 p-4"
                >
                  <View className="flex-row items-center justify-between mb-1.5">
                    <View className="flex-row items-center gap-1.5">
                      <Wrench size={13} color="#4C324B" />
                      <Text className="text-xs font-bold text-noir">
                        {tc.tool_name || tc.tool}
                      </Text>
                    </View>
                    <Text className="text-[11px] font-bold text-emerald-700">
                      {tc.status || 'SUCCESS'} · {tc.latency_ms ?? 0}ms
                    </Text>
                  </View>
                  <Text className="text-[11px] font-mono text-mauve">
                    Args: {tc.masked_args_json}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Demo Scenarios Launcher Modal */}
      <Modal
        visible={scenariosOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setScenariosOpen(false)}
      >
        <SafeAreaView className="flex-1 bg-alabaster">
          <View className="px-5 py-3.5 bg-white border-b border-mauve/20 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Sparkles size={16} color="#4C324B" />
              <Text className="text-base font-bold text-noir">
                Demo Scenario Launcher
              </Text>
            </View>
            <Pressable
              onPress={() => setScenariosOpen(false)}
              className="p-2 rounded-full bg-ivory"
            >
              <X size={18} color="#1B0B1E" />
            </Pressable>
          </View>

          <ScrollView className="flex-1 p-4" contentContainerClassName="gap-3 pb-10">
            {(scenariosQuery.data?.scenarios || []).map((sc) => (
              <View
                key={sc.id}
                className="rounded-2xl bg-white border border-mauve/20 p-4 shadow-sm"
              >
                <Text className="text-sm font-bold text-noir">{sc.title}</Text>
                <Text className="mt-1 text-xs text-mauve leading-4">
                  {sc.subtitle}
                </Text>
                <Pressable
                  disabled={runningScenarioId === sc.id}
                  onPress={() => void runDemoScenario(sc)}
                  className="mt-3 bg-plum rounded-xl py-2.5 flex-row items-center justify-center gap-2 active:opacity-85"
                >
                  <Play size={13} color="#FFFFFF" fill="#FFFFFF" />
                  <Text className="text-xs font-bold text-white">
                    {runningScenarioId === sc.id
                      ? 'Running Multi-Turn Flow…'
                      : `Run ${sc.turns.length}-Turn Scenario`}
                  </Text>
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Patient Detail Modal (Live Chat, Records, AI Tool Calls, Join Call) */}
      <Modal
        visible={Boolean(selectedPatientId)}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSelectedPatientId(null)}
      >
        <SafeAreaView className="flex-1 bg-alabaster">
          <View className="px-4 py-3 bg-white border-b border-mauve/20 flex-row items-center justify-between gap-2">
            <Pressable
              onPress={() => setSelectedPatientId(null)}
              className="p-2 rounded-xl bg-ivory"
            >
              <ChevronLeft size={18} color="#1B0B1E" />
            </Pressable>
            <View className="flex-1">
              <Text className="text-base font-bold text-noir" numberOfLines={1}>
                {pDetail?.patient.full_name || selectedPatientId}
              </Text>
              <Text className="text-[11px] text-mauve">
                {pDetail?.patient.patient_id} · {pDetail?.patient.phone || ''} ·{' '}
                {pDetail?.patient.insurance_tpa || 'Self-Pay'}
              </Text>
            </View>
            {pJourney && (
              <Pressable
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  void staffCall.startCall(
                    pJourney.journey_id,
                    user?.full_name || 'Supervisor'
                  );
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 flex-row items-center gap-1.5"
              >
                <PhoneCall size={14} color="#FFFFFF" />
                <Text className="text-xs font-bold text-white">Get in Call</Text>
              </Pressable>
            )}
          </View>

          {staffCall.callState !== 'idle' && (
            <View className="mx-4 mt-2 rounded-2xl bg-noir border border-sand/50 p-3 flex-row items-center justify-between gap-2">
              <Text className="flex-1 text-xs font-bold text-alabaster">
                {staffCall.callState === 'connected'
                  ? `Live 2-Way Call (${staffCall.activeJourneyId})`
                  : staffCall.callState === 'calling'
                  ? `Ringing Patient (${staffCall.activeJourneyId})…`
                  : staffCall.callState === 'connecting'
                  ? `Connecting WebRTC…`
                  : staffCall.errorMsg || 'Call Error'}
              </Text>
              <Pressable
                onPress={staffCall.endCall}
                className="px-3 py-1.5 rounded-xl bg-rose-600 flex-row items-center gap-1"
              >
                <PhoneOff size={13} color="#FFFFFF" />
                <Text className="text-[11px] font-bold text-white">End</Text>
              </Pressable>
            </View>
          )}

          {pOpenEsc && (
            <View className="mx-4 mt-2 rounded-2xl bg-red-50 border border-crimson/40 p-3 flex-row items-center justify-between gap-2">
              <View className="flex-1">
                <View className="flex-row items-center gap-1.5">
                  <AlertTriangle size={14} color="#EF4444" />
                  <Text className="text-xs font-bold text-crimson">
                    {pOpenEsc.urgency} · Escalated ({pOpenEsc.status})
                  </Text>
                </View>
                <Text className="text-[11px] text-noir/80 mt-0.5" numberOfLines={2}>
                  {pOpenEsc.reason}
                </Text>
              </View>
              <Pressable
                onPress={async () => {
                  try {
                    await coveApi.takeoverEscalation(pOpenEsc.escalation_id, {
                      staff_name: user?.full_name || 'Supervisor',
                    });
                    await patientDetailQuery.refetch();
                    await patientsQuery.refetch();
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  } catch (e) {
                    Alert.alert('Takeover Error', e instanceof Error ? e.message : 'Failed');
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-noir"
              >
                <Text className="text-[11px] font-bold text-alabaster">Take Over</Text>
              </Pressable>
            </View>
          )}

          {/* Sub-tabs */}
          <View className="flex-row px-4 pt-3 pb-2 gap-2">
            {(
              [
                { id: 'chat', label: `Live Chat (${pDetail?.turns?.length || 0})` },
                {
                  id: 'records',
                  label: `Records (${
                    (pDetail?.appointments?.length || 0) +
                    (pDetail?.reports_and_billing?.length || 0)
                  })`,
                },
                { id: 'tools', label: `Tool Calls (${pDetail?.tool_calls?.length || 0})` },
              ] as const
            ).map((t) => {
              const active = patientTab === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setPatientTab(t.id)}
                  className={`flex-1 py-2 rounded-xl border items-center ${
                    active ? 'bg-noir border-noir' : 'bg-white border-mauve/25'
                  }`}
                >
                  <Text className={`text-[11px] font-bold ${active ? 'text-alabaster' : 'text-noir'}`}>
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {patientDetailQuery.isLoading ? (
            <LoadingSkeleton rows={4} />
          ) : (
            <ScrollView className="flex-1 px-4" contentContainerClassName="py-3 gap-2.5 pb-12">
              {patientTab === 'chat' &&
                ((pDetail?.turns || []).length === 0 ? (
                  <View className="rounded-2xl bg-white border border-mauve/20 p-5 items-center">
                    <Text className="text-xs text-mauve">No AI conversation turns yet.</Text>
                  </View>
                ) : (
                  (pDetail?.turns || []).map((turn) => {
                    const isPatient = turn.speaker === 'patient';
                    return (
                      <View
                        key={turn.turn_id}
                        className={`max-w-[88%] rounded-2xl px-4 py-3 ${
                          isPatient
                            ? 'self-end bg-noir'
                            : 'self-start bg-white border border-mauve/20'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-bold uppercase mb-1 ${
                            isPatient ? 'text-sand/80' : 'text-plum'
                          }`}
                        >
                          {turn.speaker} · {turn.channel} · {turn.language}
                        </Text>
                        <Text className={`text-sm ${isPatient ? 'text-alabaster' : 'text-noir'}`}>
                          {turn.masked_text}
                        </Text>
                      </View>
                    );
                  })
                ))}

              {patientTab === 'records' && (
                <>
                  {(pDetail?.appointments || []).map((a) => (
                    <View
                      key={a.appointment_id}
                      className="rounded-2xl bg-white border border-mauve/20 p-3.5"
                    >
                      <Text className="text-xs font-bold text-noir">
                        {a.department} · {a.doctor_name || a.doctor_id}
                      </Text>
                      <Text className="text-[11px] text-mauve mt-0.5">
                        {a.slot_date} at {a.slot_time} · Status: {a.status}
                      </Text>
                    </View>
                  ))}
                  {(pDetail?.reports_and_billing || []).map((r) => (
                    <View
                      key={r.record_id}
                      className="rounded-2xl bg-white border border-mauve/20 p-3.5"
                    >
                      <Text className="text-xs font-bold text-noir">
                        {r.title} ({r.record_type})
                      </Text>
                      <Text className="text-[11px] text-mauve mt-0.5">
                        Status: {r.status} {r.amount_inr > 0 ? `· ₹${r.amount_inr}` : ''}
                      </Text>
                      <Text className="text-xs text-noir/80 mt-1">{r.summary}</Text>
                    </View>
                  ))}
                  {(pDetail?.appointments?.length || 0) === 0 &&
                    (pDetail?.reports_and_billing?.length || 0) === 0 && (
                      <View className="rounded-2xl bg-white border border-mauve/20 p-5 items-center">
                        <Text className="text-xs text-mauve">No appointments or billing/lab records.</Text>
                      </View>
                    )}
                </>
              )}

              {patientTab === 'tools' &&
                ((pDetail?.tool_calls || []).length === 0 ? (
                  <View className="rounded-2xl bg-white border border-mauve/20 p-5 items-center">
                    <Text className="text-xs text-mauve">No AI tool calls logged.</Text>
                  </View>
                ) : (
                  (pDetail?.tool_calls || []).map((tc, idx) => (
                    <View
                      key={`${tc.call_id || idx}`}
                      className="rounded-2xl bg-white border border-mauve/20 p-3.5"
                    >
                      <Text className="text-xs font-bold text-plum">
                        {tc.tool_name || tc.tool} · {tc.status || 'OK'}
                      </Text>
                      {tc.masked_args_json ? (
                        <Text className="text-[11px] font-mono text-mauve mt-1">
                          Args: {tc.masked_args_json}
                        </Text>
                      ) : null}
                      {tc.result_json ? (
                        <Text className="text-[11px] font-mono text-noir/80 mt-1" numberOfLines={4}>
                          {tc.result_json}
                        </Text>
                      ) : null}
                    </View>
                  ))
                ))}
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
