// Stage detail panel (Interface / System Action / Handoff Boundary cards)
// + legend row — matches bottom section of visual prep images
import React from 'react'
import clsx from 'clsx'

export type StageType = 'Standard Step' | 'Decision / Gate' | 'Escalation'

export interface Stage {
  index: number
  label: string
  type: StageType
  interface: string
  systemAction: string
  handoffBoundary: string
}

const TYPE_STYLE: Record<StageType, string> = {
  'Standard Step':  'bg-surface-4 text-white/60 border-border',
  'Decision / Gate':'bg-surface-4 text-white/60 border-border',
  'Escalation':     'bg-coral/20 text-coral border-coral/40',
}

export default function StageDetail({ stage }: { stage: Stage }) {
  return (
    <div className="animate-slide-up space-y-4">
      {/* Stage header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <span className="section-label">Stage {String(stage.index).padStart(2, '0')}</span>
          <h2 className="text-2xl font-serif font-semibold text-white">{stage.label}</h2>
        </div>
        <span className={clsx('text-xs font-medium px-3 py-1 rounded-full border', TYPE_STYLE[stage.type])}>
          {stage.type}
        </span>
      </div>

      {/* Detail cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          { label: 'Interface',        value: stage.interface },
          { label: 'System Action',    value: stage.systemAction },
          { label: 'Handoff Boundary', value: stage.handoffBoundary },
        ].map(c => (
          <div key={c.label} className="card-inner p-4 space-y-2">
            <p className="section-label">{c.label}</p>
            <p className="text-sm text-white/80 leading-relaxed">{c.value}</p>
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-6 pt-1 border-t border-border">
        <LegendItem shape="rect" label="Standard step" />
        <LegendItem shape="diamond" label="Decision / Gate" />
        <LegendItem shape="pill-red" label="Escalation / Alert" />
      </div>
    </div>
  )
}

function LegendItem({ shape, label }: { shape: 'rect' | 'diamond' | 'pill-red'; label: string }) {
  return (
    <div className="flex items-center gap-2">
      {shape === 'rect'      && <div className="w-6 h-3.5 rounded border border-white/30 bg-transparent" />}
      {shape === 'diamond'   && (
        <svg width="18" height="14" viewBox="0 0 18 14">
          <polygon points="9,0 18,7 9,14 0,7" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
        </svg>
      )}
      {shape === 'pill-red'  && <div className="w-7 h-3.5 rounded-full border border-coral/60 bg-transparent" />}
      <span className="text-xs text-white/35 font-mono">{label}</span>
    </div>
  )
}
