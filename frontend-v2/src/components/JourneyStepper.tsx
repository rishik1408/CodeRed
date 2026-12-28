import React from 'react'
import { Check, Lock, ShieldAlert } from 'lucide-react'
import { COVE_STAGES } from '../data/coveJourneys'

interface JourneyStepperProps {
  activeStageId: string
  verifiedStageIndex?: number
  onSelectStage?: (stageId: string) => void
}

const SHORT_LABELS: Record<string, string> = {
  INTENT_CLASSIFICATION: 'Intent',
  VERIFICATION_REGISTRATION: 'Verify',
  PRE_VISIT_INTAKE: 'Intake',
  APPOINTMENT_ORCHESTRATION: 'Schedule',
  CONFIRMATIONS_PREP: 'Prep',
  IN_HOSPITAL_COORDINATION: 'Check-In',
  POST_VISIT_FOLLOWUP: 'Follow-Up',
  HUMAN_TRIAGE_ESCALATION: 'Triage',
}

export default function JourneyStepper({
  activeStageId,
  verifiedStageIndex,
  onSelectStage,
}: JourneyStepperProps) {
  const currentIndex = COVE_STAGES.findIndex((s) => s.id === activeStageId)
  const highestVerified = Math.max(0, verifiedStageIndex ?? (currentIndex >= 0 ? currentIndex : 0))
  const maxAllowedIndex = Math.min(COVE_STAGES.length - 1, highestVerified + 1)
  const isEscalatedStage = activeStageId === 'HUMAN_TRIAGE_ESCALATION'

  return (
    <div className="px-5 sm:px-8 pt-2 overflow-x-auto flex-shrink-0">
      <div className="max-w-[1680px] mx-auto bg-white/95 border border-cove-mauve/20 rounded-full px-4 py-1.5 flex items-center justify-between gap-1.5 min-w-[780px]">
        {COVE_STAGES.map((stage, idx) => {
          const isCurrent = stage.id === activeStageId
          const isPassed = !isEscalatedStage && (currentIndex > idx || (highestVerified > idx && !isCurrent))
          const isEscalation = stage.isEscalation
          const isLocked = !isEscalatedStage && idx > maxAllowedIndex
          const label = SHORT_LABELS[stage.id] ?? stage.title

          return (
            <React.Fragment key={stage.id}>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => {
                  if (!isLocked && onSelectStage) {
                    onSelectStage(stage.id)
                  }
                }}
                className={`flex items-center gap-2 px-3 py-1 rounded-full text-[13px] transition-all whitespace-nowrap ${
                  isCurrent && isEscalation
                    ? 'bg-cove-alert text-white shadow-sm font-semibold'
                    : isCurrent
                    ? 'bg-cove-noir text-cove-ivory shadow-sm font-semibold'
                    : isPassed
                    ? 'text-cove-success font-medium hover:bg-cove-success/10'
                    : isLocked
                    ? 'text-cove-mauve/50 cursor-not-allowed opacity-65'
                    : 'text-cove-plum hover:text-cove-noir hover:bg-cove-sand/20 font-medium'
                }`}
                title={isLocked ? `${stage.title} — Complete previous steps first` : stage.title}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono font-bold ${
                    isCurrent && isEscalation
                      ? 'bg-white/20 text-white'
                      : isCurrent
                      ? 'bg-cove-sand text-cove-noir'
                      : isPassed
                      ? 'bg-cove-success/15 text-cove-success'
                      : isLocked
                      ? 'bg-cove-mauve/10 text-cove-mauve/60'
                      : 'bg-cove-plum/15 text-cove-plum'
                  }`}
                >
                  {isCurrent && isEscalation ? (
                    <ShieldAlert size={11} />
                  ) : isPassed ? (
                    <Check size={11} strokeWidth={3} />
                  ) : isLocked ? (
                    <Lock size={10} />
                  ) : (
                    stage.number
                  )}
                </span>
                <span>{label}</span>
              </button>

              {idx < COVE_STAGES.length - 1 && (
                <div
                  className={`flex-1 h-px min-w-[12px] ${
                    highestVerified > idx || currentIndex > idx ? 'bg-cove-success/40' : 'bg-cove-mauve/20'
                  }`}
                />
              )}
            </React.Fragment>
          )
        })}
      </div>
    </div>
  )
}
