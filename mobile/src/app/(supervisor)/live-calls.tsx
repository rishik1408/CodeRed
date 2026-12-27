import React, { useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import {
  ChevronUp,
  Layers,
  Play,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { WORKFLOW_STAGES } from '@/constants/theme';
import { useSupervisorSocket } from '@/hooks/useSupervisorSocket';
import type { DemoScenario } from '@/types/api';

export default function SupervisorLiveCallsScreen() {
  const queryClient = useQueryClient();
  useSupervisorSocket(true);

  const [selectedJourneyId, setSelectedJourneyId] = useState<string | null>(null);
  const [contextOpen, setContextOpen] = useState(false);
  const [scenariosOpen, setScenariosOpen] = useState(false);
  const [runningScenarioId, setRunningScenarioId] = useState<string | null>(null);

  const journeysQuery = useQuery({
    queryKey: ['supervisor-journeys'],
    queryFn: () => coveApi.listJourneys(30),
  });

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

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      {/* Header + Demo Launcher */}
      <View className="px-5 pt-2 pb-3 bg-white border-b border-mauve/15 flex-row items-center justify-between">
        <View>
          <Text className="text-xl font-bold text-noir tracking-tight">
            Live Call Inspector
          </Text>
          <Text className="text-xs text-mauve mt-0.5">
            {journeys.length} recorded journeys · Live FSM &amp; PII-masked slots
          </Text>
        </View>
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync();
            setScenariosOpen(true);
          }}
          className="px-3.5 py-2 rounded-xl bg-plum flex-row items-center gap-1.5 active:opacity-85"
        >
          <Play size={13} color="#FFFFFF" fill="#FFFFFF" />
          <Text className="text-xs font-bold text-white">Demo Flows</Text>
        </Pressable>
      </View>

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
              tintColor="#6B2D5C"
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
              <Layers size={16} color="#E8D5C4" />
              <Text className="text-xs font-bold text-alabaster">
                Extracted Context &amp; Tool Calls ({toolCalls.length})
              </Text>
            </View>
            <ChevronUp size={16} color="#E8D5C4" />
          </Pressable>
        </View>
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
              <X size={18} color="#1A0F1F" />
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
                      <Wrench size={13} color="#6B2D5C" />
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
              <Sparkles size={16} color="#6B2D5C" />
              <Text className="text-base font-bold text-noir">
                Demo Scenario Launcher
              </Text>
            </View>
            <Pressable
              onPress={() => setScenariosOpen(false)}
              className="p-2 rounded-full bg-ivory"
            >
              <X size={18} color="#1A0F1F" />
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
    </SafeAreaView>
  );
}
