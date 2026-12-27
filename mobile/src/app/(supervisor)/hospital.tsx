import React, { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Clock, MapPin, Stethoscope, Users } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { WakingUpBanner } from '@/components/WakingUpBanner';

export default function SupervisorHospitalScreen() {
  const [selectedDept, setSelectedDept] = useState<string>('ALL');

  const hospitalQuery = useQuery({
    queryKey: ['hospital-overview'],
    queryFn: coveApi.hospitalOverview,
  });

  const data = hospitalQuery.data;
  const doctors = data?.doctors || [];
  const queues = data?.queues || [];
  const appointments = data?.appointments || [];

  const departments = ['ALL', ...queues.map((q) => q.department)];

  const filteredDoctors =
    selectedDept === 'ALL'
      ? doctors
      : doctors.filter((d) => d.department === selectedDept);
  const filteredQueues =
    selectedDept === 'ALL'
      ? queues
      : queues.filter((q) => q.department === selectedDept);
  const filteredAppts =
    selectedDept === 'ALL'
      ? appointments
      : appointments.filter((a) => a.department === selectedDept);

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      <View className="px-5 pt-2 pb-3 bg-white border-b border-mauve/15">
        <Text className="text-xl font-bold text-noir tracking-tight">
          Hospital OPD &amp; Schedules
        </Text>
        <Text className="text-xs text-mauve mt-0.5">
          7 Departments · Live queue wait times &amp; doctor rosters
        </Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="pt-3 gap-2"
        >
          {departments.map((dept) => {
            const active = dept === selectedDept;
            return (
              <Pressable
                key={dept}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setSelectedDept(dept);
                }}
                className={`px-3.5 py-1.5 rounded-full border ${
                  active
                    ? 'bg-noir border-noir'
                    : 'bg-ivory border-mauve/25'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${
                    active ? 'text-alabaster' : 'text-noir'
                  }`}
                >
                  {dept}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <WakingUpBanner />

      {hospitalQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="p-4 gap-5 pb-10"
          refreshControl={
            <RefreshControl
              refreshing={hospitalQuery.isRefetching}
              onRefresh={() => {
                void hospitalQuery.refetch();
              }}
              tintColor="#6B2D5C"
            />
          }
        >
          {/* Live OPD Queues */}
          <View className="gap-2.5">
            <Text className="text-xs font-bold uppercase tracking-wider text-mauve px-1">
              Live Department Queues ({filteredQueues.length})
            </Text>
            {filteredQueues.map((q) => (
              <View
                key={q.department}
                className="rounded-2xl bg-white border border-mauve/20 p-4 flex-row items-center justify-between shadow-sm"
              >
                <View className="flex-1">
                  <Text className="text-sm font-bold text-noir">
                    {q.department}
                  </Text>
                  <View className="mt-1 flex-row items-center gap-3">
                    <View className="flex-row items-center gap-1">
                      <Users size={12} color="#8A7385" />
                      <Text className="text-xs text-mauve">
                        {q.waiting_count} waiting
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-1">
                      <Clock size={12} color="#8A7385" />
                      <Text className="text-xs text-mauve">
                        ~{q.avg_wait_min} min wait
                      </Text>
                    </View>
                  </View>
                </View>

                <View className="bg-ivory border border-plum/20 px-3 py-1.5 rounded-xl">
                  <Text
                    className="text-xs font-bold text-plum"
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {q.current_token}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          {/* Doctors */}
          <View className="gap-2.5">
            <Text className="text-xs font-bold uppercase tracking-wider text-mauve px-1">
              Specialists ({filteredDoctors.length})
            </Text>
            {filteredDoctors.map((doc) => (
              <View
                key={doc.doctor_id}
                className="rounded-2xl bg-white border border-mauve/20 p-4 shadow-sm"
              >
                <View className="flex-row items-start justify-between gap-2">
                  <View className="flex-1">
                    <Text className="text-sm font-bold text-noir">{doc.name}</Text>
                    <Text className="text-xs text-plum font-semibold mt-0.5">
                      {doc.department} · {doc.qualification}
                    </Text>
                  </View>
                  <Text
                    className="text-sm font-bold text-noir"
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    ₹{doc.consultation_fee}
                  </Text>
                </View>
                <View className="mt-2.5 pt-2.5 border-t border-mauve/15 flex-row items-center justify-between">
                  <View className="flex-row items-center gap-1">
                    <MapPin size={12} color="#8A7385" />
                    <Text className="text-xs text-mauve">{doc.room_no}</Text>
                  </View>
                  <Text className="text-xs text-mauve">
                    {doc.available_days} · {doc.languages}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          {/* Recent Appointments */}
          <View className="gap-2.5">
            <Text className="text-xs font-bold uppercase tracking-wider text-mauve px-1">
              OPD Schedule ({filteredAppts.length})
            </Text>
            {filteredAppts.slice(0, 12).map((a) => (
              <View
                key={a.appointment_id}
                className="rounded-2xl bg-white border border-mauve/20 p-3.5 flex-row items-center justify-between"
              >
                <View className="flex-1 pr-2">
                  <Text className="text-xs font-bold text-noir">
                    {a.patient_name || a.patient_id} → {a.doctor_name || a.doctor_id}
                  </Text>
                  <Text className="text-[11px] text-mauve mt-0.5">
                    {a.department} · {a.slot_date} {a.slot_time} · {a.token_number}
                  </Text>
                </View>
                <View className="px-2.5 py-1 rounded-full bg-ivory">
                  <Text className="text-[10px] font-bold text-plum">
                    {a.status}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
