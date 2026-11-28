import React, { useEffect } from 'react'
import { X } from 'lucide-react'
import type { EscalationUrgency } from '../lib/api'

interface Toast {
  id: string
  urgency: EscalationUrgency
  message: string
}

interface Props {
  toasts: Toast[]
  onDismiss: (id: string) => void
}

const URGENCY_STYLE: Record<EscalationUrgency, string> = {
  CRITICAL: 'border-coral/60 bg-coral/15 shadow-glow-red',
  URGENT:   'border-amber-500/50 bg-amber-500/10',
  STANDARD: 'border-emerald-500/40 bg-emerald-500/8',
}

export default function ToastBanner({ toasts, onDismiss }: Props) {
  // Auto-dismiss non-critical after 6s
  useEffect(() => {
    toasts.forEach(t => {
      if (t.urgency !== 'CRITICAL') {
        const id = setTimeout(() => onDismiss(t.id), 6000)
        return () => clearTimeout(id)
      }
    })
  }, [toasts, onDismiss])

  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 w-80">
      {toasts.map(t => (
        <div key={t.id} className={`toast-enter card border p-3.5 ${URGENCY_STYLE[t.urgency]}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className={`section-label ${t.urgency === 'CRITICAL' ? 'text-coral' : t.urgency === 'URGENT' ? 'text-amber-400' : 'text-emerald-400'}`}>
                ⚡ {t.urgency} Escalation
              </span>
              <p className="text-sm text-white/80 mt-0.5">{t.message}</p>
            </div>
            <button onClick={() => onDismiss(t.id)} className="btn-icon mt-0.5 flex-shrink-0 !w-7 !h-7">
              <X size={12} />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
