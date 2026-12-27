import React, { useState } from 'react';
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import {
  ExternalLink,
  FlaskConical,
  MessageCircle,
  Receipt,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { TELEGRAM_BOT_URL } from '@/constants/theme';
import { useAuthStore } from '@/store/useAuthStore';

type Segment = 'reports' | 'billing' | 'companion';

export default function PatientRecordsScreen() {
  const user = useAuthStore((s) => s.user);
  const [segment, setSegment] = useState<Segment>('reports');

  const summaryQuery = useQuery({
    queryKey: ['patient-summary', user?.patient_id],
    queryFn: coveApi.patientSummary,
  });

  const records = summaryQuery.data?.reports_and_billing || [];
  const labReports = records.filter((r) => r.record_type === 'LAB_REPORT');
  const billingRecords = records.filter((r) => r.record_type === 'BILLING');
  const notifications = summaryQuery.data?.notifications || [];

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      <View className="px-5 pt-2 pb-3.5 bg-white border-b border-mauve/15">
        <Text className="text-xl font-bold text-noir tracking-tight">
          Reports, Billing &amp; Companion
        </Text>

        {/* Segmented Control */}
        <View className="mt-3 flex-row bg-ivory p-1 rounded-2xl border border-mauve/20">
          {(
            [
              { key: 'reports', label: 'Lab Reports' },
              { key: 'billing', label: 'Billing' },
              { key: 'companion', label: 'WhatsApp / TG' },
            ] as const
          ).map((tab) => (
            <Pressable
              key={tab.key}
              onPress={() => {
                void Haptics.selectionAsync();
                setSegment(tab.key);
              }}
              className={`flex-1 py-2 rounded-xl items-center ${
                segment === tab.key ? 'bg-noir' : 'bg-transparent'
              }`}
            >
              <Text
                className={`text-xs font-bold ${
                  segment === tab.key ? 'text-alabaster' : 'text-mauve'
                }`}
              >
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <WakingUpBanner />

      {summaryQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="p-4 gap-3 pb-10"
          refreshControl={
            <RefreshControl
              refreshing={summaryQuery.isRefetching}
              onRefresh={() => {
                void summaryQuery.refetch();
              }}
              tintColor="#6B2D5C"
            />
          }
        >
          {segment === 'reports' &&
            (labReports.length === 0 ? (
              <View className="rounded-3xl bg-white border border-mauve/20 p-6 items-center">
                <FlaskConical size={28} color="#6B2D5C" />
                <Text className="mt-2.5 text-sm font-bold text-noir">
                  No Lab Reports On File
                </Text>
              </View>
            ) : (
              labReports.map((rec) => (
                <View
                  key={rec.record_id}
                  className="rounded-2xl bg-white border border-mauve/20 p-4 shadow-sm"
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="flex-1 text-sm font-bold text-noir">
                      {rec.title}
                    </Text>
                    <View
                      className={`px-2.5 py-0.5 rounded-full ${
                        rec.status === 'READY' ? 'bg-emerald-50' : 'bg-amber-50'
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-bold ${
                          rec.status === 'READY'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {rec.status}
                      </Text>
                    </View>
                  </View>
                  <Text className="mt-1.5 text-xs text-mauve leading-4">
                    {rec.summary}
                  </Text>
                </View>
              ))
            ))}

          {segment === 'billing' &&
            (billingRecords.length === 0 ? (
              <View className="rounded-3xl bg-white border border-mauve/20 p-6 items-center">
                <Receipt size={28} color="#6B2D5C" />
                <Text className="mt-2.5 text-sm font-bold text-noir">
                  No Billing Invoices Found
                </Text>
              </View>
            ) : (
              billingRecords.map((rec) => (
                <View
                  key={rec.record_id}
                  className="rounded-2xl bg-white border border-mauve/20 p-4 shadow-sm"
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="flex-1 text-sm font-bold text-noir">
                      {rec.title}
                    </Text>
                    <Text
                      className="text-base font-bold text-plum"
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      ₹{rec.amount_inr}
                    </Text>
                  </View>
                  <View className="mt-1 flex-row items-center justify-between">
                    <Text className="flex-1 text-xs text-mauve mr-2">
                      {rec.summary}
                    </Text>
                    <View
                      className={`px-2.5 py-0.5 rounded-full ${
                        rec.status === 'PAID' ? 'bg-emerald-50' : 'bg-amber-50'
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-bold ${
                          rec.status === 'PAID'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {rec.status}
                      </Text>
                    </View>
                  </View>
                </View>
              ))
            ))}

          {segment === 'companion' && (
            <View className="gap-3">
              {/* Telegram Bot Deep Link Card */}
              <View className="rounded-3xl bg-noir p-5 border border-sand/15">
                <Text className="text-xs font-bold uppercase tracking-widest text-sand/80">
                  24x7 Appointment Memory Bot
                </Text>
                <Text className="mt-1 text-lg font-bold text-alabaster">
                  Continue with Asha on Telegram
                </Text>
                <Text className="mt-1 text-xs text-sand/75 leading-4">
                  Get day-before fasting reminders, 30-min arrival nudges, and voice note support at @Asha_Cove_bot.
                </Text>
                <Pressable
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    void Linking.openURL(TELEGRAM_BOT_URL);
                  }}
                  className="mt-3.5 bg-plum rounded-xl py-3 px-4 flex-row items-center justify-center gap-2 active:opacity-85"
                >
                  <MessageCircle size={16} color="#FFFFFF" />
                  <Text className="text-xs font-bold text-white">
                    Open @Asha_Cove_bot in Telegram
                  </Text>
                  <ExternalLink size={13} color="#FFFFFF" />
                </Pressable>
              </View>

              <Text className="text-xs font-bold uppercase tracking-wider text-mauve px-1 mt-1">
                Synced WhatsApp &amp; Telegram Logs
              </Text>
              {notifications.map((n) => (
                <View
                  key={n.notification_id}
                  className="rounded-2xl bg-white border border-mauve/20 p-4 shadow-sm"
                >
                  <View className="flex-row items-center justify-between mb-1.5">
                    <View className="px-2 py-0.5 rounded-full bg-ivory">
                      <Text className="text-[10px] font-bold uppercase text-plum">
                        {n.channel} · {n.message_type}
                      </Text>
                    </View>
                    <Text className="text-[10px] font-semibold text-emerald-700">
                      {n.status}
                    </Text>
                  </View>
                  <Text className="text-xs text-noir leading-4">{n.body}</Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
