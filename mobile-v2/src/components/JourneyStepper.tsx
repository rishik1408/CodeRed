import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Check, Lock, ShieldAlert } from 'lucide-react-native';
import { COVE_STAGES, mapBackendStateToStageIndex } from '../constants/theme';

interface JourneyStepperProps {
  currentState?: string;
  verifiedStageIndex?: number;
  onSelectStage?: (stageId: string) => void;
}

export function JourneyStepper({
  currentState,
  verifiedStageIndex,
  onSelectStage,
}: JourneyStepperProps) {
  const isEscalated =
    currentState === 'ESCALATED_TO_HUMAN' || currentState === 'HUMAN_TRIAGE_ESCALATION';
  const currentIndex = mapBackendStateToStageIndex(currentState);
  const highestVerified = Math.max(0, verifiedStageIndex ?? currentIndex);
  const maxAllowed = Math.min(COVE_STAGES.length - 1, highestVerified + 1);

  return (
    <View className="px-4 pt-2 pb-1">
      <View className="bg-white/95 border border-cove-mauve/25 rounded-full py-1.5 px-2">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, alignItems: 'center', paddingHorizontal: 4 }}
        >
          {COVE_STAGES.map((stage, idx) => {
            const isCurrent = !isEscalated && idx === currentIndex;
            const isPassed = !isEscalated && (currentIndex > idx || (highestVerified > idx && !isCurrent));
            const isLocked = !isEscalated && idx > maxAllowed;

            return (
              <React.Fragment key={stage.id}>
                <Pressable
                  disabled={isLocked}
                  onPress={() => {
                    if (!isLocked && onSelectStage) onSelectStage(stage.id);
                  }}
                  className={`flex-row items-center gap-1.5 px-2.5 py-1 rounded-full ${
                    isCurrent
                      ? 'bg-cove-noir'
                      : isPassed
                      ? 'bg-emerald-50'
                      : isLocked
                      ? 'opacity-55'
                      : 'bg-cove-warm'
                  }`}
                >
                  <View
                    className={`w-4 h-4 rounded-full items-center justify-center ${
                      isCurrent
                        ? 'bg-cove-sand'
                        : isPassed
                        ? 'bg-cove-success/20'
                        : isLocked
                        ? 'bg-cove-mauve/15'
                        : 'bg-cove-plum/15'
                    }`}
                  >
                    {isPassed ? (
                      <Check size={10} color="#2E7D5B" strokeWidth={3} />
                    ) : isLocked ? (
                      <Lock size={9} color="#8A6C86" />
                    ) : (
                      <Text
                        className={`text-[9px] font-bold ${
                          isCurrent ? 'text-cove-noir' : 'text-cove-plum'
                        }`}
                      >
                        {stage.number}
                      </Text>
                    )}
                  </View>
                  <Text
                    className={`text-[11px] font-semibold ${
                      isCurrent
                        ? 'text-cove-ivory'
                        : isPassed
                        ? 'text-cove-success'
                        : isLocked
                        ? 'text-cove-mauve'
                        : 'text-cove-plum'
                    }`}
                  >
                    {stage.short}
                  </Text>
                </Pressable>
                {idx < COVE_STAGES.length - 1 && (
                  <View
                    className={`w-3 h-[1px] ${
                      isPassed ? 'bg-cove-success/40' : 'bg-cove-mauve/25'
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}

          {isEscalated && (
            <View className="flex-row items-center gap-1.5 px-3 py-1 rounded-full bg-cove-alert">
              <ShieldAlert size={11} color="#FFFFFF" />
              <Text className="text-[11px] font-bold text-white">Triage Escalated</Text>
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
}
