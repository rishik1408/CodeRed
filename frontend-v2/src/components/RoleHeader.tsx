// Role stepper header – Patient / Front-Desk Staff / Triage Nurse / Administrator
// with per-role stage stepper (Prev/Next) matching the visual prep images.
import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import clsx from 'clsx'

export type Role = 'patient' | 'frontdesk' | 'triage' | 'admin'

const ROLES: { key: Role; label: string }[] = [
  { key: 'patient',   label: 'Patient' },
  { key: 'frontdesk', label: 'Front-Desk Staff' },
  { key: 'triage',    label: 'Triage Nurse' },
  { key: 'admin',     label: 'Administrator' },
]

interface Props {
  role: Role
  stageIndex: number
  stageTotal: number
  onRole: (r: Role) => void
  onPrev: () => void
  onNext: () => void
}

export default function RoleHeader({ role, stageIndex, stageTotal, onRole, onPrev, onNext }: Props) {
  return (
    <header className="sticky top-0 z-30 w-full bg-surface/80 backdrop-blur-xl border-b border-border">
      <div className="max-w-6xl mx-auto px-6 py-4 flex flex-col gap-3">
        {/* Role selector */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 bg-surface-3 p-1 rounded-full border border-border">
            {ROLES.map(r => (
              <button
                key={r.key}
                onClick={() => onRole(r.key)}
                className={clsx(
                  'px-5 py-1.5 rounded-full text-sm font-medium transition-all duration-200',
                  role === r.key
                    ? 'bg-surface text-white border border-border-strong shadow-card'
                    : 'text-white/40 hover:text-white/70'
                )}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* Live status pill */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-3 border border-border">
            <span className="live-dot" />
            <span className="text-xs text-white/50 font-mono">SYSTEM LIVE</span>
          </div>
        </div>

        {/* Stage stepper */}
        <div className="flex items-center gap-3">
          <button
            onClick={onPrev}
            disabled={stageIndex === 0}
            className="btn-ghost !px-3 disabled:opacity-30"
          >
            <ChevronLeft size={15} />
            Prev
          </button>
          <span className="text-sm text-white/40 font-mono tracking-widest">
            {stageIndex + 1} / {stageTotal}
          </span>
          <button
            onClick={onNext}
            disabled={stageIndex === stageTotal - 1}
            className="btn-ghost !px-3 disabled:opacity-30"
          >
            Next
            <ChevronRight size={15} />
          </button>

          {/* Stage label chip */}
          <div className="ml-auto flex items-center gap-2 text-sm text-white/30">
            <span className="font-mono text-xs">stage {String(stageIndex + 1).padStart(2, '0')}</span>
          </div>
        </div>
      </div>
    </header>
  )
}
