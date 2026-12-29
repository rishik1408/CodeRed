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
import {
  Bell,
  CalendarClock,
  CreditCard,
  FileText,
  LogOut,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react-native';
import {
  cancelAppointment,
  fetchMyPatientSummary,
  rescheduleAppointment,
  syncMedicore,
} from '../../api/client';
import type { PatientSummaryResponse } from '../../api/types';
import { CoveLogo } from '../../components/CoveLogo';
import { useAuthStore } from '../../store/useAuthStore';

export default function PatientRecordsScreen() {
  const { user, logout } = useAuthStore();
  const [summary, setSummary] = useState<PatientSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reschedule modal
  const [reschedAptId, setReschedAptId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadSummary = useCallback(async () => {
    setError(null);
    try {
      await syncMedicore().catch(() => {});
      const data = await fetchMyPatientSummary();
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleReschedule = async () => {
    if (!reschedAptId || !newDate.trim() || !newTime.trim()) return;
    setActionBusy(true);
    try {
      await rescheduleAppointment(reschedAptId, newDate.trim(), newTime.trim());
      setReschedAptId(null);
      await loadSummary();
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
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory" edges={['top']}>
      <View className="px-4 py-2.5 bg-cove-noir flex-row items-center justify-between">
        <CoveLogo theme="dark" size="sm" />
        <Pressable
          onPress={() => void logout()}
          className="px-3 py-1.5 rounded-full bg-cove-noir-subtle flex-row items-center gap-1.5"
        >
          <LogOut size={13} color="#E5484D" />
          <Text className="text-xs font-semibold text-cove-ivory">Sign Out</Text>
        </Pressable>
      </View>

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadSummary();
            }}
          />
        }
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      >
        {loading ? (
          <View className="py-12 items-center">
            <ActivityIndicator size="large" color="#5C4752" />
          </View>
        ) : null}

        {error && (
          <View className="p-3 rounded-2xl bg-red-50 border border-red-200">
            <Text className="text-xs text-red-700 font-medium">{error}</Text>
          </View>
        )}

        {/* Patient Identity Card */}
        <View className="bg-white rounded-3xl p-4 border border-cove-sand">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="text-base font-bold text-cove-noir">
              {summary?.patient?.full_name || user?.full_name}
            </Text>
            <View className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 flex-row items-center gap-1">
              <ShieldCheck size={12} color="#10B981" />
              <Text className="text-[10px] font-bold text-emerald-800">
                {summary?.patient?.patient_id || user?.patient_id || 'PORTAL'}
              </Text>
            </View>
          </View>
          <Text className="text-xs text-cove-mauve">
            Phone: {summary?.patient?.phone || user?.phone || '—'} · TPA:{' '}
            {summary?.patient?.insurance_tpa || 'Self-Pay'}
          </Text>
        </View>

        {/* Appointments */}
        <View>
          <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider mb-2">
            Appointments ({summary?.appointments?.length || 0})
          </Text>
          <View className="gap-2.5">
            {(summary?.appointments || []).map((apt) => (
              <View
                key={apt.appointment_id}
                className="bg-white rounded-2xl p-4 border border-cove-sand"
              >
                <View className="flex-row items-center justify-between mb-1">
                  <Text className="text-sm font-bold text-cove-noir">
                    {apt.doctor_name || 'OPD Specialist'}
                  </Text>
                  <View className="px-2 py-0.5 rounded-full bg-cove-sand">
                    <Text className="text-[10px] font-bold text-cove-plum">{apt.status}</Text>
                  </View>
                </View>
                <Text className="text-xs text-cove-mauve mb-2">
                  {apt.department} · {apt.slot_date} at {apt.slot_time}
                  {apt.token_number ? ` · Token ${apt.token_number}` : ''}
                </Text>
                {apt.prep_code ? (
                  <Text className="text-[11px] text-cove-plum font-medium mb-2.5">
                    Prep: {apt.prep_code}
                  </Text>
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
                      className="flex-1 py-2 rounded-xl bg-cove-warm border border-cove-sand flex-row items-center justify-center gap-1.5"
                    >
                      <CalendarClock size={13} color="#5C4752" />
                      <Text className="text-xs font-semibold text-cove-plum">Reschedule</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleCancel(apt.appointment_id)}
                      disabled={actionBusy}
                      className="flex-1 py-2 rounded-xl bg-red-50 border border-red-200 flex-row items-center justify-center gap-1.5"
                    >
                      <XCircle size={13} color="#E5484D" />
                      <Text className="text-xs font-semibold text-red-700">Cancel</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ))}
          </View>
        </View>

        {/* Lab Reports & Billing */}
        <View>
          <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider mb-2">
            Lab Reports &amp; Billing ({summary?.reports_and_billing?.length || 0})
          </Text>
          <View className="gap-2.5">
            {(summary?.reports_and_billing || []).map((rec) => (
              <View
                key={rec.record_id}
                className="bg-white rounded-2xl p-4 border border-cove-sand"
              >
                <View className="flex-row items-center justify-between mb-1">
                  <View className="flex-row items-center gap-2 flex-1 pr-2">
                    {rec.record_type === 'BILLING' ? (
                      <CreditCard size={15} color="#5C4752" />
                    ) : (
                      <FileText size={15} color="#5C4752" />
                    )}
                    <Text className="text-sm font-bold text-cove-noir" numberOfLines={1}>
                      {rec.title}
                    </Text>
                  </View>
                  <Text className="text-[11px] font-bold text-emerald-700">{rec.status}</Text>
                </View>
                <Text className="text-xs text-cove-mauve">{rec.details}</Text>
                {rec.amount_inr > 0 && (
                  <Text className="text-xs font-bold text-cove-noir mt-1">
                    Amount: ₹{rec.amount_inr}
                  </Text>
                )}
              </View>
            ))}
          </View>
        </View>

        {/* Notifications */}
        {(summary?.notifications?.length || 0) > 0 && (
          <View>
            <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider mb-2">
              Recent Notifications
            </Text>
            <View className="gap-2">
              {summary?.notifications.map((n) => (
                <View
                  key={n.notification_id}
                  className="bg-cove-warm rounded-2xl p-3 border border-cove-sand flex-row gap-2.5"
                >
                  <Bell size={14} color="#5C4752" />
                  <View className="flex-1">
                    <Text className="text-xs font-semibold text-cove-noir">{n.body}</Text>
                    <Text className="text-[10px] text-cove-mauve mt-0.5">
                      {n.channel.toUpperCase()} · {n.status}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Reschedule Modal */}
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
