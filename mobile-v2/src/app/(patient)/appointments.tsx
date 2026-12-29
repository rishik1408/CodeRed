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
import { CalendarClock, Clock, Stethoscope, X, XCircle } from 'lucide-react-native';
import {
  cancelAppointment,
  fetchMyPatientSummary,
  rescheduleAppointment,
  syncMedicore,
} from '../../api/client';
import type { PatientSummaryResponse } from '../../api/types';
import { CoveHeaderBar } from '../../components/CoveHeaderBar';

export default function PatientAppointmentsScreen() {
  const [summary, setSummary] = useState<PatientSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reschedAptId, setReschedAptId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      await syncMedicore().catch(() => {});
      const data = await fetchMyPatientSummary();
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load appointments');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReschedule = async () => {
    if (!reschedAptId || !newDate.trim() || !newTime.trim()) return;
    setActionBusy(true);
    try {
      await rescheduleAppointment(reschedAptId, newDate.trim(), newTime.trim());
      setReschedAptId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reschedule failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancel = async (appointmentId: string) => {
    setActionBusy(true);
    try {
      await cancelAppointment(appointmentId, 'Patient cancelled via Cove Mobile v2');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setActionBusy(false);
    }
  };

  const appointments = summary?.appointments || [];

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory" edges={['top']}>
      <CoveHeaderBar subtitle="Visits" />

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
          />
        }
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
      >
        <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider">
          Scheduled Appointments ({appointments.length})
        </Text>

        {loading && (
          <View className="py-12 items-center">
            <ActivityIndicator size="large" color="#5C4752" />
          </View>
        )}

        {error && (
          <View className="p-3 rounded-2xl bg-red-50 border border-red-200">
            <Text className="text-xs text-red-700 font-medium">{error}</Text>
          </View>
        )}

        {!loading && appointments.length === 0 && (
          <View className="bg-white rounded-3xl p-6 border border-cove-sand items-center">
            <Stethoscope size={28} color="#85737D" />
            <Text className="text-sm font-bold text-cove-noir mt-2">No Appointments Yet</Text>
            <Text className="text-xs text-cove-mauve text-center mt-1">
              Use the Voice AI tab to book an appointment with Asha or Rohan.
            </Text>
          </View>
        )}

        {appointments.map((apt) => (
          <View
            key={apt.appointment_id}
            className="bg-white rounded-3xl p-4 border border-cove-sand shadow-sm"
          >
            <View className="flex-row items-center justify-between mb-1.5">
              <Text className="text-base font-bold text-cove-noir">
                {apt.doctor_name || 'OPD Specialist'}
              </Text>
              <View
                className={`px-2.5 py-0.5 rounded-full ${
                  apt.status === 'CANCELLED' ? 'bg-red-50' : 'bg-emerald-50'
                }`}
              >
                <Text
                  className={`text-[10px] font-bold ${
                    apt.status === 'CANCELLED' ? 'text-red-700' : 'text-emerald-800'
                  }`}
                >
                  {apt.status}
                </Text>
              </View>
            </View>

            <Text className="text-xs font-semibold text-cove-plum mb-1">{apt.department}</Text>
            <View className="flex-row items-center gap-1.5 mb-2">
              <Clock size={12} color="#85737D" />
              <Text className="text-xs text-cove-mauve">
                {apt.slot_date} at {apt.slot_time}
                {apt.token_number ? ` · Token ${apt.token_number}` : ''}
              </Text>
            </View>

            {apt.prep_code ? (
              <View className="px-3 py-2 rounded-xl bg-cove-warm border border-cove-sand mb-3">
                <Text className="text-[11px] font-semibold text-cove-plum">
                  Prep Checklist: {apt.prep_code}
                </Text>
              </View>
            ) : null}

            {apt.status !== 'CANCELLED' && (
              <View className="flex-row gap-2">
                <Pressable
                  onPress={() => {
                    setReschedAptId(apt.appointment_id);
                    setNewDate(apt.slot_date);
                    setNewTime(apt.slot_time);
                  }}
                  disabled={actionBusy}
                  className="flex-1 py-2.5 rounded-xl bg-cove-warm border border-cove-sand flex-row items-center justify-center gap-1.5"
                >
                  <CalendarClock size={14} color="#5C4752" />
                  <Text className="text-xs font-semibold text-cove-plum">Reschedule</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleCancel(apt.appointment_id)}
                  disabled={actionBusy}
                  className="flex-1 py-2.5 rounded-xl bg-red-50 border border-red-200 flex-row items-center justify-center gap-1.5"
                >
                  <XCircle size={14} color="#E5484D" />
                  <Text className="text-xs font-semibold text-red-700">Cancel</Text>
                </Pressable>
              </View>
            )}
          </View>
        ))}
      </ScrollView>

      <Modal visible={Boolean(reschedAptId)} transparent animationType="slide">
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-cove-ivory rounded-t-3xl p-5 border-t border-cove-sand">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-lg font-bold text-cove-noir">Reschedule Visit</Text>
              <Pressable onPress={() => setReschedAptId(null)}>
                <X size={20} color="#5C4752" />
              </Pressable>
            </View>
            <Text className="text-xs font-semibold text-cove-plum mb-1">New Date (YYYY-MM-DD)</Text>
            <TextInput
              value={newDate}
              onChangeText={setNewDate}
              placeholder="2026-12-30"
              className="bg-white border border-cove-sand rounded-xl px-3.5 py-2.5 text-sm text-cove-noir mb-3"
            />
            <Text className="text-xs font-semibold text-cove-plum mb-1">New Time (HH:MM)</Text>
            <TextInput
              value={newTime}
              onChangeText={setNewTime}
              placeholder="11:30"
              className="bg-white border border-cove-sand rounded-xl px-3.5 py-2.5 text-sm text-cove-noir mb-4"
            />
            <Pressable
              onPress={handleReschedule}
              disabled={actionBusy}
              className="bg-cove-noir rounded-2xl py-3.5 items-center"
            >
              <Text className="text-sm font-bold text-cove-ivory">Confirm Reschedule</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
