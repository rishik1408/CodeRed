import React from 'react'
import { Check, ShieldAlert, ChevronRight } from 'lucide-react'
import { COVE_STAGES, type JourneyStage } from '../data/coveJourneys'

interface JourneyStepperProps {
  activeStageId: string
  onSelectStage?: (stageId: string) => void
}

export default function JourneyStepper({
  activeStageId,
  onSelectStage,
}: JourneyStepperProps) {
  const currentIndex = COVE_STAGES.findIndex((s) => s.id === activeStageId)
  const isEscalatedStage = activeStageId === 'HUMAN_TRIAGE_ESCALATION'

  return (
    <div className="w-full bg-cove-ivory border-b border-cove-mauve/20 py-3 px-4 sm:px-6 overflow-x-auto">
      <div className="max-w-7xl mx-auto flex items-center justify-between min-w-[880px] gap-2">
        {COVE_STAGES.map((stage, idx) => {
          const isCurrent = stage.id === activeStageId
          const isPassed = !isEscalatedStage && currentIndex > idx
          const isEscalation = stage.isEscalation

          return (
            <React.Fragment key={stage.id}>
              {/* Stepper Node */}
              <button
                onClick={() => onSelectStage && onSelectStage(stage.id)}
                className={`group flex items-center gap-2 p-1.5 rounded-xl text-left transition-all ${
                  isCurrent && isEscalation
                    ? 'bg-cove-alert/15 border border-cove-alert/50 shadow-sm'
                    : isCurrent
                    ? 'bg-white border border-cove-plum/40 shadow-sm'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                {/* Stage Number / Check Icon */}
                <div
                  className={`w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-mono font-bold transition-all ${
                    isCurrent && isEscalation
                      ? 'bg-cove-alert text-white shadow-alert-glow animate-pulse'
                      : isCurrent
                      ? 'bg-cove-noir text-cove-sand'
                      : isPassed
                      ? 'bg-cove-success text-white'
                      : 'bg-cove-mauve/20 text-cove-plum'
                  }`}
                >
                  {isCurrent && isEscalation ? (
                    <ShieldAlert size={12} />
                  ) : isPassed ? (
                    <Check size={12} strokeWidth={2.5} />
                  ) : (
                    <span>{stage.number}</span>
                  )}
                </div>

                {/* Stage Title & Subtitle */}
                <div className="flex flex-col">
                  <span
                    className={`text-xs font-serif font-medium leading-tight ${
                      isCurrent && isEscalation
                        ? 'text-cove-alert font-bold'
                        : isCurrent
                        ? 'text-cove-noir font-semibold'
                        : 'text-cove-plum/70'
                    }`}
                  >
                    {stage.title}
                  </span>
                  <span className="text-[9px] font-mono text-cove-mauve leading-none truncate max-w-[100px]">
                    {stage.sublabel}
                  </span>
                </div>
              </button>

              {/* Connecting Divider Arrow */}
              {idx < COVE_STAGES.length - 1 && (
                <ChevronRight
                  size={12}
                  className={`flex-shrink-0 ${
                    currentIndex > idx ? 'text-cove-success' : 'text-cove-mauve/40'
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
