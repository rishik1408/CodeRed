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
import { BedDouble, Building2, Database, RefreshCw, Stethoscope } from 'lucide-react-native';
import {
  fetchHospitalOverview,
  fetchMedicoreAdmissions,
  fetchMedicoreBeds,
  fetchMedicoreStatus,
  syncMedicore,
} from '../../api/client';
import { CoveHeaderBar } from '../../components/CoveHeaderBar';

export default function StaffHospitalScreen() {
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [medicore, setMedicore] = useState<Record<string, unknown> | null>(null);
  const [beds, setBeds] = useState<Record<string, unknown>[]>([]);
  const [admissions, setAdmissions] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [ov, mc, bd, adm] = await Promise.all([
        fetchHospitalOverview(),
        fetchMedicoreStatus().catch(() => null),
        fetchMedicoreBeds().catch(() => ({ beds: [] })),
        fetchMedicoreAdmissions().catch(() => ({ admissions: [] })),
      ]);
      setOverview(ov);
      setMedicore(mc);
      setBeds((bd as { beds?: Record<string, unknown>[] }).beds || []);
      setAdmissions((adm as { admissions?: Record<string, unknown>[] }).admissions || []);
    } catch {} finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncMedicore();
      await loadData();
    } finally {
      setSyncing(false);
    }
  };

  const doctors =
    (overview?.doctors as {
      doctor_id: string;
      name: string;
      department: string;
      specialty?: string;
      consultation_fee?: number;
      room_no?: string;
    }[]) || [];
  const queues =
    (overview?.queues as {
      department: string;
      current_token?: string;
      waiting_count?: number;
      avg_wait_min?: number;
    }[]) || [];

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory" edges={['top']}>
      <CoveHeaderBar subtitle="Hospital" />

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
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      >
        {loading && (
          <View className="py-12 items-center">
            <ActivityIndicator size="large" color="#5C4752" />
          </View>
        )}

        {/* MediCore HIS */}
        <View className="bg-white rounded-3xl p-4 border border-cove-sand">
          <View className="flex-row items-center justify-between mb-2">
            <View className="flex-row items-center gap-2">
              <Database size={16} color="#5C4752" />
              <Text className="text-sm font-bold text-cove-noir">MediCore HIS</Text>
            </View>
            <Pressable
              onPress={handleSync}
              disabled={syncing}
              className="px-3 py-1.5 rounded-xl bg-cove-plum flex-row items-center gap-1.5"
            >
              <RefreshCw size={12} color="#FBF9F6" />
              <Text className="text-xs font-semibold text-cove-ivory">
                {syncing ? 'Syncing…' : 'Sync'}
              </Text>
            </Pressable>
          </View>
          <Text className="text-xs text-cove-mauve">
            Status: {String(medicore?.status || (medicore?.enabled ? 'Connected' : 'Local DB'))} ·{' '}
            {beds.length} beds · {admissions.length} admissions
          </Text>
        </View>

        {/* OPD Queues */}
        <View className="bg-white rounded-3xl p-4 border border-cove-sand">
          <View className="flex-row items-center gap-2 mb-3">
            <Building2 size={16} color="#5C4752" />
            <Text className="text-sm font-bold text-cove-noir">
              OPD Department Queues ({queues.length})
            </Text>
          </View>
          <View className="gap-2">
            {queues.map((q) => (
              <View
                key={q.department}
                className="flex-row items-center justify-between py-2 border-b border-cove-sand/50"
              >
                <View>
                  <Text className="text-xs font-bold text-cove-noir">{q.department}</Text>
                  <Text className="text-[10px] text-cove-mauve">
                    Token: {q.current_token || '—'}
                  </Text>
                </View>
                <Text className="text-xs font-semibold text-cove-plum">
                  {q.waiting_count ?? 0} waiting · {q.avg_wait_min ?? 0}m
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Doctors On Duty */}
        <View className="bg-white rounded-3xl p-4 border border-cove-sand">
          <View className="flex-row items-center gap-2 mb-3">
            <Stethoscope size={16} color="#5C4752" />
            <Text className="text-sm font-bold text-cove-noir">
              Doctors On Duty ({doctors.length})
            </Text>
          </View>
          <View className="gap-2.5">
            {doctors.slice(0, 10).map((doc) => (
              <View
                key={doc.doctor_id}
                className="p-3 rounded-2xl bg-cove-warm border border-cove-sand flex-row items-center justify-between"
              >
                <View className="flex-1 pr-2">
                  <Text className="text-xs font-bold text-cove-noir">{doc.name}</Text>
                  <Text className="text-[11px] text-cove-mauve">
                    {doc.department} {doc.room_no ? `· Room ${doc.room_no}` : ''}
                  </Text>
                </View>
                {doc.consultation_fee ? (
                  <Text className="text-xs font-bold text-cove-plum">
                    ₹{doc.consultation_fee}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </View>

        {/* Beds Summary */}
        {beds.length > 0 && (
          <View className="bg-white rounded-3xl p-4 border border-cove-sand">
            <View className="flex-row items-center gap-2 mb-2">
              <BedDouble size={16} color="#5C4752" />
              <Text className="text-sm font-bold text-cove-noir">Bed Availability</Text>
            </View>
            <View className="flex-row flex-wrap gap-2">
              {beds.slice(0, 8).map((b, i) => (
                <View
                  key={String(b.bed_id || i)}
                  className="px-3 py-1.5 rounded-xl bg-cove-warm border border-cove-sand"
                >
                  <Text className="text-[11px] font-semibold text-cove-noir">
                    {String(b.ward || b.bed_number || `Bed ${i + 1}`)} · {String(b.status || 'OPEN')}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
