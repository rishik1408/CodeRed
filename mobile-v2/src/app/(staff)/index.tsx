import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  PhoneCall,
  Radio,
  UserCheck,
} from 'lucide-react-native';
import {
  actOnDeskQueue,
  actOnEscalation,
  fetchDeskQueue,
  fetchEscalations,
  takeoverEscalationDesk,
} from '../../api/client';
import type { DeskQueueItem, Escalation } from '../../api/types';
import { ActiveCallOverlay } from '../../components/ActiveCallOverlay';
import { CoveHeaderBar } from '../../components/CoveHeaderBar';
import { useSupervisorSocket } from '../../hooks/useSupervisorSocket';
import { useWebRtcCall } from '../../hooks/useWebRtcCall';
import { useAuthStore } from '../../store/useAuthStore';

export default function StaffTriageScreen() {
  const { user, logout } = useAuthStore();
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [deskQueue, setDeskQueue] = useState<DeskQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'CRITICAL'>('ALL');

  const rtc = useWebRtcCall('staff');

  const loadData = useCallback(async () => {
    try {
      const [escRes, dqRes] = await Promise.all([
        fetchEscalations(),
        fetchDeskQueue().catch(() => ({ queue: [] })),
      ]);
      setEscalations(escRes.escalations || []);
      setDeskQueue(dqRes.queue || []);
    } catch {} finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const { connected: wsConnected } = useSupervisorSocket(true, (ev) => {
    if (
      ev.type === 'escalation_alert' ||
      ev.type === 'escalation_updated' ||
      ev.type === 'desk_queue_updated' ||
      ev.type === 'turn_complete'
    ) {
      void loadData();
    }
  });

  const handleAction = async (
    escalationId: string,
    action: 'claim' | 'resolve' | 'deescalate'
  ) => {
    setBusyId(escalationId);
    try {
      await actOnEscalation(escalationId, action, user?.full_name || 'Staff');
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleTakeover = async (escalationId: string) => {
    setBusyId(escalationId);
    try {
      await takeoverEscalationDesk(escalationId, user?.full_name || 'Front Desk');
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeskComplete = async (queueId: string) => {
    setBusyId(queueId);
    try {
      await actOnDeskQueue(queueId, 'complete', 'Completed on Cove Mobile v2');
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const filteredEscalations = escalations.filter((e) => {
    if (filter === 'OPEN') return e.status === 'OPEN' || e.status === 'CLAIMED';
    if (filter === 'CRITICAL') return e.urgency === 'CRITICAL';
    return true;
  });

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory" edges={['top']}>
      <CoveHeaderBar subtitle="Triage" liveConnected={wsConnected} />

      {/* Active WebRTC Call Bar */}
      <ActiveCallOverlay
        callState={rtc.callState}
        peerLabel="Patient Call"
        journeyId={rtc.activeJourneyId}
        isMuted={rtc.isMuted}
        usingRelay={rtc.usingRelay}
        errorMsg={rtc.errorMsg}
        onToggleMute={rtc.toggleMute}
        onEndCall={rtc.endCall}
      />

      {/* Filter Pills */}
      <View className="px-4 py-2.5 flex-row gap-2">
        {(['ALL', 'OPEN', 'CRITICAL'] as const).map((f) => (
          <Pressable
            key={f}
            onPress={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full border ${
              filter === f
                ? 'bg-cove-plum border-cove-plum'
                : 'bg-white border-cove-sand'
            }`}
          >
            <Text
              className={`text-xs font-bold ${
                filter === f ? 'text-cove-ivory' : 'text-cove-plum'
              }`}
            >
              {f}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadData();
            }}
          />
        }
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
      >
        {loading ? (
          <View className="py-12 items-center">
            <ActivityIndicator size="large" color="#5C4752" />
          </View>
        ) : null}

        {/* Desk Queue */}
        {deskQueue.length > 0 && (
          <View>
            <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider mb-2">
              Front-Desk Takeover Queue ({deskQueue.length})
            </Text>
            <View className="gap-2.5">
              {deskQueue.map((dq) => (
                <View
                  key={dq.queue_id}
                  className="bg-amber-50 rounded-2xl p-4 border border-amber-200"
                >
                  <View className="flex-row items-center justify-between mb-1">
                    <Text className="text-sm font-bold text-cove-noir">{dq.patient_name}</Text>
                    <Text className="text-[10px] font-bold uppercase text-amber-800">
                      {dq.status}
                    </Text>
                  </View>
                  <Text className="text-xs text-cove-plum mb-3">{dq.reason}</Text>
                  <View className="flex-row gap-2">
                    <Pressable
                      onPress={() => void rtc.startCall(dq.journey_id, user?.full_name)}
                      className="flex-1 py-2 rounded-xl bg-cove-noir flex-row items-center justify-center gap-1.5"
                    >
                      <PhoneCall size={13} color="#10B981" />
                      <Text className="text-xs font-semibold text-cove-ivory">Call Patient</Text>
                    </Pressable>
                    {dq.status !== 'COMPLETED' && (
                      <Pressable
                        onPress={() => void handleDeskComplete(dq.queue_id)}
                        disabled={busyId === dq.queue_id}
                        className="flex-1 py-2 rounded-xl bg-emerald-600 flex-row items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 size={13} color="#FFFFFF" />
                        <Text className="text-xs font-semibold text-white">Complete</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Escalations List */}
        <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider">
          Clinical &amp; Reception Escalations ({filteredEscalations.length})
        </Text>

        {filteredEscalations.map((esc) => {
          const isCrit = esc.urgency === 'CRITICAL';
          const isBusy = busyId === esc.escalation_id;
          return (
            <View
              key={esc.escalation_id}
              className={`rounded-2xl p-4 border ${
                isCrit ? 'bg-red-50/70 border-red-200' : 'bg-white border-cove-sand'
              }`}
            >
              <View className="flex-row items-center justify-between mb-1.5">
                <View className="flex-row items-center gap-1.5">
                  <AlertTriangle size={14} color={isCrit ? '#E5484D' : '#F59E0B'} />
                  <Text className="text-xs font-bold uppercase text-cove-noir">
                    {esc.urgency} · {esc.status}
                  </Text>
                </View>
                <Text className="text-[10px] font-mono text-cove-mauve">
                  {esc.journey_id.slice(0, 8)}
                </Text>
              </View>

              <Text className="text-sm font-bold text-cove-noir mb-0.5">
                {esc.patient_name || 'Walk-in / Voice Caller'}
              </Text>
              <Text className="text-xs text-cove-plum mb-3">
                {esc.trigger_reason || esc.reason || 'Escalated for staff review'}
              </Text>

              <View className="flex-row flex-wrap gap-2">
                <Pressable
                  onPress={() => void rtc.startCall(esc.journey_id, user?.full_name)}
                  className="px-3 py-2 rounded-xl bg-cove-noir flex-row items-center gap-1.5"
                >
                  <PhoneCall size={13} color="#10B981" />
                  <Text className="text-xs font-semibold text-cove-ivory">Call</Text>
                </Pressable>

                {esc.status === 'OPEN' && (
                  <Pressable
                    onPress={() => void handleAction(esc.escalation_id, 'claim')}
                    disabled={isBusy}
                    className="px-3 py-2 rounded-xl bg-cove-plum flex-row items-center gap-1.5"
                  >
                    <UserCheck size={13} color="#FBF9F6" />
                    <Text className="text-xs font-semibold text-cove-ivory">Claim</Text>
                  </Pressable>
                )}

                {esc.status !== 'RESOLVED' && (
                  <Pressable
                    onPress={() => void handleAction(esc.escalation_id, 'resolve')}
                    disabled={isBusy}
                    className="px-3 py-2 rounded-xl bg-emerald-600 flex-row items-center gap-1.5"
                  >
                    <CheckCircle2 size={13} color="#FFFFFF" />
                    <Text className="text-xs font-semibold text-white">Resolve</Text>
                  </Pressable>
                )}

                <Pressable
                  onPress={() => void handleTakeover(esc.escalation_id)}
                  disabled={isBusy}
                  className="px-3 py-2 rounded-xl bg-cove-warm border border-cove-sand"
                >
                  <Text className="text-xs font-semibold text-cove-plum">Desk Takeover</Text>
                </Pressable>

                {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                  <Pressable
                    onPress={() => void handleAction(esc.escalation_id, 'deescalate')}
                    disabled={isBusy}
                    className="px-3 py-2 rounded-xl bg-white border border-cove-mauve/30"
                  >
                    <Text className="text-xs font-semibold text-cove-mauve">De-escalate</Text>
                  </Pressable>
                )}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
