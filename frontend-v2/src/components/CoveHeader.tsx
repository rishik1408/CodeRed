import React from 'react'
import { Activity, BarChart3, ShieldCheck, PhoneCall, Sparkles } from 'lucide-react'
import CoveLogo from './CoveLogo'

interface CoveHeaderProps {
  currentTab: 'operations' | 'supervisor'
  onTabChange: (tab: 'operations' | 'supervisor') => void
  selectedJourneyKey: string
  onJourneyChange: (key: string) => void
  isLiveMicActive: boolean
  onToggleLiveMic: () => void
  hasCriticalAlert?: boolean
}

export default function CoveHeader({
  currentTab,
  onTabChange,
  selectedJourneyKey,
  onJourneyChange,
  isLiveMicActive,
  onToggleLiveMic,
  hasCriticalAlert,
}: CoveHeaderProps) {
  return (
    <header className="sticky top-0 z-40 w-full bg-cove-noir text-cove-ivory border-b border-cove-plum/40 shadow-cove-deep backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Brand Area with Cove Logo & Tagline */}
        <div className="flex items-center gap-6">
          <CoveLogo theme="dark" size="md" showTagline={true} />

          <div className="hidden lg:flex items-center gap-2 pl-4 border-l border-cove-plum/40 text-[9px] font-mono tracking-ethos text-cove-sand/80 uppercase">
            <span>Trust</span>
            <span>&bull;</span>
            <span>Care</span>
            <span>&bull;</span>
            <span>Guidance</span>
            <span>&bull;</span>
            <span>Together</span>
          </div>
        </div>

        {/* Journey Switcher + Quick Demos */}
        <div className="flex items-center gap-1.5 bg-cove-noir-subtle p-1 rounded-xl border border-cove-plum/50">
          <span className="text-[10px] font-mono text-cove-mauve px-2 uppercase font-medium">
            Journey:
          </span>

          <button
            onClick={() => onJourneyChange('journey_a')}
            className={`text-xs font-sans px-3 py-1.5 rounded-lg transition-all ${
              selectedJourneyKey === 'journey_a'
                ? 'bg-cove-plum text-cove-ivory font-medium shadow-sm'
                : 'text-cove-ivory/60 hover:text-cove-ivory hover:bg-cove-plum/30'
            }`}
          >
            A: New Patient
          </button>

          <button
            onClick={() => onJourneyChange('journey_b')}
            className={`text-xs font-sans px-3 py-1.5 rounded-lg transition-all ${
              selectedJourneyKey === 'journey_b'
                ? 'bg-cove-plum text-cove-ivory font-medium shadow-sm'
                : 'text-cove-ivory/60 hover:text-cove-ivory hover:bg-cove-plum/30'
            }`}
          >
            B: Reschedule (Hinglish)
          </button>

          <button
            onClick={() => onJourneyChange('journey_c')}
            className={`text-xs font-sans px-3 py-1.5 rounded-lg transition-all relative ${
              selectedJourneyKey === 'journey_c'
                ? 'bg-cove-alert text-white font-medium shadow-alert-glow'
                : 'text-cove-alert hover:bg-cove-alert/20'
            }`}
          >
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cove-alert animate-pulse" />
              C: Safety Alert
            </span>
          </button>

          {/* Live Mic Toggle */}
          <button
            onClick={onToggleLiveMic}
            className={`text-xs font-sans px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
              isLiveMicActive
                ? 'bg-cove-success text-white font-medium'
                : 'text-cove-sand hover:bg-cove-sand/15'
            }`}
            title="Connect your browser microphone for live voice turn processing"
          >
            <PhoneCall size={12} />
            {isLiveMicActive ? 'Live Mic Active' : 'Live Voice'}
          </button>
        </div>

        {/* View Switcher: Operations Console vs Supervisor & Analytics */}
        <div className="flex items-center gap-2">
          <div className="flex bg-cove-plum/40 p-1 rounded-xl border border-cove-plum/60">
            <button
              onClick={() => onTabChange('operations')}
              className={`text-xs font-sans px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                currentTab === 'operations'
                  ? 'bg-cove-sand text-cove-noir font-semibold shadow-sm'
                  : 'text-cove-ivory/70 hover:text-cove-ivory'
              }`}
            >
              <Activity size={13} />
              Operations Console
            </button>

            <button
              onClick={() => onTabChange('supervisor')}
              className={`text-xs font-sans px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 relative ${
                currentTab === 'supervisor'
                  ? 'bg-cove-sand text-cove-noir font-semibold shadow-sm'
                  : 'text-cove-ivory/70 hover:text-cove-ivory'
              }`}
            >
              <BarChart3 size={13} />
              Supervisor &amp; Analytics
              {hasCriticalAlert && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-cove-alert animate-ping" />
              )}
            </button>
          </div>

          {/* Safety Gate Indicator */}
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cove-noir-subtle border border-cove-plum/40 text-[10px] font-mono text-cove-sand">
            <ShieldCheck size={12} className="text-cove-success" />
            <span>SAFETY GATE ACTIVE</span>
          </div>
        </div>
      </div>
    </header>
  )
}
