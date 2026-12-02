import React from 'react'
import { Check, ShieldAlert } from 'lucide-react'
import { COVE_STAGES } from '../data/coveJourneys'

interface JourneyStepperProps {
  activeStageId: string
  onSelectStage?: (stageId: string) => void
}

const SHORT_LABELS: Record<string, string> = {
  CALL_INTENT_CLASSIFICATION: 'Intent',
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
  onSelectStage,
}: JourneyStepperProps) {
  const currentIndex = COVE_STAGES.findIndex((s) => s.id === activeStageId)
  const isEscalatedStage = activeStageId === 'HUMAN_TRIAGE_ESCALATION'

  return (
    <div className="px-5 sm:px-8 pt-2.5 overflow-x-auto flex-shrink-0">
      <div className="max-w-[1680px] mx-auto bg-white/85 backdrop-blur-md border border-cove-mauve/20 rounded-full px-4 py-1.5 flex items-center justify-between gap-1.5 min-w-[780px]">
        {COVE_STAGES.map((stage, idx) => {
          const isCurrent = stage.id === activeStageId
          const isPassed = !isEscalatedStage && currentIndex > idx
          const isEscalation = stage.isEscalation
          const label = SHORT_LABELS[stage.id] ?? stage.title

          return (
            <React.Fragment key={stage.id}>
              <button
                onClick={() => onSelectStage && onSelectStage(stage.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-[13px] transition-all whitespace-nowrap ${
                  isCurrent && isEscalation
                    ? 'bg-cove-alert text-white shadow-sm font-semibold'
                    : isCurrent
                    ? 'bg-cove-noir text-cove-ivory shadow-sm font-semibold'
                    : isPassed
                    ? 'text-cove-success font-medium hover:bg-cove-success/10'
                    : 'text-cove-mauve hover:text-cove-noir hover:bg-white/70'
                }`}
                title={stage.title}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono font-bold ${
                    isCurrent && isEscalation
                      ? 'bg-white/20 text-white'
                      : isCurrent
                      ? 'bg-cove-sand text-cove-noir'
                      : isPassed
                      ? 'bg-cove-success/15 text-cove-success'
                      : 'bg-cove-mauve/15 text-cove-mauve'
                  }`}
                >
                  {isCurrent && isEscalation ? (
                    <ShieldAlert size={11} />
                  ) : isPassed ? (
                    <Check size={11} strokeWidth={3} />
                  ) : (
                    stage.number
                  )}
                </span>
                <span>{label}</span>
              </button>

              {idx < COVE_STAGES.length - 1 && (
                <div
                  className={`flex-1 h-px min-w-[12px] ${
                    currentIndex > idx ? 'bg-cove-success/40' : 'bg-cove-mauve/20'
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
