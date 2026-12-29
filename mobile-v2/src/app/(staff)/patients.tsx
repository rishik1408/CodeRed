import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BellRing, PhoneCall, Radio, Search, User, X } from 'lucide-react-native';
import {
  fetchJourneyDetail,
  fetchJourneys,
  fetchPatientDetail,
  fetchPatientsDirectory,
  triggerOutreach,
} from '../../api/client';
import type { Journey, PatientDirectoryEntry } from '../../api/types';
import { ActiveCallOverlay } from '../../components/ActiveCallOverlay';
import { CoveHeaderBar } from '../../components/CoveHeaderBar';
import { useSupervisorSocket } from '../../hooks/useSupervisorSocket';
import { useWebRtcCall } from '../../hooks/useWebRtcCall';
import { useAuthStore } from '../../store/useAuthStore';

export default function StaffPatientsScreen() {
  const { user } = useAuthStore();
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [patients, setPatients] = useState<PatientDirectoryEntry[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedDetail, setSelectedDetail] = useState<Record<string, unknown> | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [outreachMsg, setOutreachMsg] = useState<string | null>(null);

  const rtc = useWebRtcCall('staff');

  const loadAll = useCallback(async () => {
    try {
      const [jRes, pRes] = await Promise.all([
        fetchJourneys(15).catch(() => ({ journeys: [] })),
        fetchPatientsDirectory().catch(() => ({ patients: [] })),
      ]);
      setJourneys(jRes.journeys || []);
      setPatients(pRes.patients || []);
    } catch {} finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const { connected: wsConnected } = useSupervisorSocket(true, (ev) => {
    if (
      ev.type === 'journey_created' ||
      ev.type === 'journey_updated' ||
      ev.type === 'turn_complete'
    ) {
      void loadAll();
    }
  });

  const openPatient = async (patientId: string) => {
    setDetailLoading(true);
    setOutreachMsg(null);
    try {
      const detail = await fetchPatientDetail(patientId);
      setSelectedDetail(detail);
    } catch {} finally {
      setDetailLoading(false);
    }
  };

  const openJourney = async (journeyId: string) => {
    setDetailLoading(true);
    setOutreachMsg(null);
    try {
      const detail = await fetchJourneyDetail(journeyId);
      setSelectedDetail({
        patient: {
          patient_id: detail.journey.patient_id || 'GUEST',
          full_name: detail.journey.patient_name || 'Live Voice Caller',
          phone: detail.journey.caller_phone || '—',
        },
        journeys: [detail.journey],
        turns: detail.turns || [],
      });
    } catch {} finally {
      setDetailLoading(false);
    }
  };

  const handleOutreach = async (patientId: string) => {
    try {
      await triggerOutreach(patientId, 'no_show_recovery');
      setOutreachMsg('Outreach reminder queued & logged.');
    } catch {
      setOutreachMsg('Unable to trigger outreach.');
    }
  };

  const filtered = patients.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.patient.full_name.toLowerCase().includes(q) ||
      p.patient.patient_id.toLowerCase().includes(q) ||
      (p.patient.phone || '').toLowerCase().includes(q)
    );
  });

  const detailPatient = selectedDetail?.patient as
    | { patient_id: string; full_name: string; phone: string; insurance_tpa?: string }
    | undefined;
  const detailJourneys =
    (selectedDetail?.journeys as {
      journey_id: string;
      current_state: string;
      active_channel: string;
    }[]) || [];
  const detailTurns =
    (selectedDetail?.turns as { turn_id: number; speaker: string; masked_text: string }[]) || [];

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory" edges={['top']}>
      <CoveHeaderBar subtitle="Live Calls" liveConnected={wsConnected} />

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

      {/* Search */}
      <View className="px-4 pt-3 pb-2">
        <View className="bg-white border border-cove-mauve/25 rounded-2xl px-3.5 py-2.5 flex-row items-center gap-2">
          <Search size={16} color="#8A6C86" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name, UHID, or phone…"
            placeholderTextColor="#8A6C86"
            className="flex-1 text-sm text-cove-noir"
          />
        </View>
      </View>

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadAll();
            }}
          />
        }
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
      >
        {loading && (
          <View className="py-12 items-center">
            <ActivityIndicator size="large" color="#4C324B" />
          </View>
        )}

        {/* Active / Recent Live Calls */}
        {journeys.length > 0 && !search.trim() && (
          <View className="gap-2">
            <View className="flex-row items-center gap-1.5">
              <Radio size={13} color="#2E7D5B" />
              <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider">
                Live &amp; Recent Journeys ({journeys.length})
              </Text>
            </View>
            {journeys.slice(0, 6).map((j) => (
              <Pressable
                key={j.journey_id}
                onPress={() => void openJourney(j.journey_id)}
                className="bg-cove-noir rounded-2xl p-3.5 border border-cove-plum/50 flex-row items-center justify-between"
              >
                <View className="flex-1 pr-3">
                  <Text className="text-sm font-bold text-cove-ivory" numberOfLines={1}>
                    {j.patient_name || `Caller · ${j.journey_id.slice(0, 8)}`}
                  </Text>
                  <Text className="text-[11px] text-cove-sand/80 mt-0.5">
                    {j.active_channel.toUpperCase()} · {j.language.toUpperCase()} · {j.current_state}
                  </Text>
                </View>
                <Pressable
                  onPress={() => void rtc.startCall(j.journey_id, user?.full_name)}
                  className="px-3 py-2 rounded-xl bg-cove-sand flex-row items-center gap-1.5"
                >
                  <PhoneCall size={13} color="#1B0B1E" />
                  <Text className="text-xs font-bold text-cove-noir">Call</Text>
                </Pressable>
              </Pressable>
            ))}
          </View>
        )}

        <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider mt-1">
          Patient Directory ({filtered.length})
        </Text>

        {filtered.map((entry) => (
          <Pressable
            key={entry.patient.patient_id}
            onPress={() => void openPatient(entry.patient.patient_id)}
            className="bg-white rounded-2xl p-4 border border-cove-mauve/25"
          >
            <View className="flex-row items-center justify-between mb-1">
              <View className="flex-row items-center gap-2">
                <User size={15} color="#4C324B" />
                <Text className="text-sm font-bold text-cove-noir">
                  {entry.patient.full_name}
                </Text>
              </View>
              <Text className="text-[11px] font-mono text-cove-mauve">
                {entry.patient.patient_id}
              </Text>
            </View>
            <Text className="text-xs text-cove-mauve mb-2">
              {entry.patient.phone} · {entry.journey_count} journeys · {entry.appointment_count} visits
            </Text>
            {entry.latest_journey && (
              <View className="flex-row items-center justify-between pt-2 border-t border-cove-mauve/15">
                <Text className="text-[11px] font-semibold text-cove-plum">
                  {entry.latest_journey.current_state}
                </Text>
                <Pressable
                  onPress={() =>
                    void rtc.startCall(entry.latest_journey!.journey_id, user?.full_name)
                  }
                  className="px-2.5 py-1 rounded-full bg-cove-noir flex-row items-center gap-1"
                >
                  <PhoneCall size={11} color="#E6C8B2" />
                  <Text className="text-[10px] font-bold text-cove-ivory">Call</Text>
                </Pressable>
              </View>
            )}
          </Pressable>
        ))}
      </ScrollView>

      {/* Patient / Journey Detail Modal */}
      <Modal visible={Boolean(selectedDetail) || detailLoading} transparent animationType="slide">
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-cove-ivory rounded-t-3xl max-h-[85%] p-5 border-t border-cove-mauve/25">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-lg font-bold text-cove-noir">
                {detailPatient?.full_name || 'Patient Record'}
              </Text>
              <Pressable onPress={() => setSelectedDetail(null)}>
                <X size={20} color="#4C324B" />
              </Pressable>
            </View>

            {detailLoading ? (
              <ActivityIndicator size="large" color="#4C324B" className="my-8" />
            ) : (
              <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
                <Text className="text-xs text-cove-mauve">
                  UHID: {detailPatient?.patient_id} · Phone: {detailPatient?.phone} · TPA:{' '}
                  {detailPatient?.insurance_tpa || 'Self-Pay'}
                </Text>

                {detailJourneys[0] && (
                  <View className="bg-white rounded-2xl p-3.5 border border-cove-mauve/25">
                    <Text className="text-xs font-bold text-cove-plum mb-1">
                      Journey ({detailJourneys[0].active_channel}) · {detailJourneys[0].current_state}
                    </Text>
                    <View className="flex-row gap-2 mt-2">
                      <Pressable
                        onPress={() => {
                          setSelectedDetail(null);
                          void rtc.startCall(detailJourneys[0].journey_id, user?.full_name);
                        }}
                        className="flex-1 py-2.5 rounded-xl bg-cove-noir flex-row items-center justify-center gap-1.5"
                      >
                        <PhoneCall size={14} color="#E6C8B2" />
                        <Text className="text-xs font-bold text-cove-ivory">WebRTC Call</Text>
                      </Pressable>
                      {detailPatient && detailPatient.patient_id !== 'GUEST' && (
                        <Pressable
                          onPress={() => void handleOutreach(detailPatient.patient_id)}
                          className="flex-1 py-2.5 rounded-xl bg-cove-plum flex-row items-center justify-center gap-1.5"
                        >
                          <BellRing size={14} color="#FAF4EC" />
                          <Text className="text-xs font-bold text-cove-ivory">Outreach</Text>
                        </Pressable>
                      )}
                    </View>
                    {outreachMsg && (
                      <Text className="text-xs text-emerald-700 font-medium mt-2">
                        {outreachMsg}
                      </Text>
                    )}
                  </View>
                )}

                <Text className="text-xs font-bold text-cove-plum uppercase">
                  Recent Transcript Turns ({detailTurns.length})
                </Text>
                {detailTurns.slice(-10).map((t) => (
                  <View
                    key={t.turn_id}
                    className="bg-white rounded-xl p-3 border border-cove-mauve/20"
                  >
                    <Text className="text-[10px] font-bold uppercase text-cove-mauve mb-0.5">
                      {t.speaker}
                    </Text>
                    <Text className="text-xs text-cove-noir">{t.masked_text}</Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
