import React from 'react'
import { Activity, BarChart3, LogOut, PhoneCall, ShieldCheck } from 'lucide-react'
import CoveLogo from './CoveLogo'
import { DsButton, DsTag } from './ds'
import { useAuth } from '../context/AuthContext'

interface CoveHeaderProps {
  currentTab: 'operations' | 'supervisor'
  onTabChange: (tab: 'operations' | 'supervisor') => void
  selectedJourneyKey: string
  onJourneyChange: (key: string) => void
  isLiveMicActive: boolean
  onToggleLiveMic: () => void
  hasCriticalAlert?: boolean
}

const ROLE_TAG: Record<string, { label: string; variant: 'primary' | 'danger' | 'sand' }> = {
  staff: { label: 'Front Desk', variant: 'sand' },
  nurse: { label: 'Triage Nurse', variant: 'danger' },
  admin: { label: 'Admin', variant: 'primary' },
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
  const { user, logout } = useAuth()
  const roleMeta = user ? ROLE_TAG[user.role] ?? ROLE_TAG.staff : ROLE_TAG.staff

  return (
    <header className="sticky top-0 z-40 w-full bg-cove-noir text-cove-ivory border-b border-cove-plum/40 shadow-cove-deep backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Brand Area */}
        <div className="flex items-center gap-4">
          <CoveLogo theme="dark" size="sm" showTagline={true} />
          <div className="hidden xl:flex items-center gap-2 pl-4 border-l border-cove-plum/40 text-[9px] font-mono tracking-ethos text-cove-sand/75 uppercase">
            <span>Trust</span>
            <span>&bull;</span>
            <span>Care</span>
            <span>&bull;</span>
            <span>Guidance</span>
            <span>&bull;</span>
            <span>Together</span>
          </div>
        </div>

        {/* Journey Selector Pill Group (Figma Navigation Pattern) */}
        <div className="flex items-center gap-1 bg-cove-noir-subtle p-1 rounded-[10px] border border-cove-plum/50">
          <button
            onClick={() => onJourneyChange('journey_a')}
            className={`text-xs px-3 py-1.5 rounded-[6px] transition-all font-medium ${
              selectedJourneyKey === 'journey_a'
                ? 'bg-cove-plum text-cove-ivory shadow-sm'
                : 'text-cove-ivory/65 hover:text-cove-ivory hover:bg-cove-plum/30'
            }`}
          >
            A: New Patient
          </button>

          <button
            onClick={() => onJourneyChange('journey_b')}
            className={`text-xs px-3 py-1.5 rounded-[6px] transition-all font-medium ${
              selectedJourneyKey === 'journey_b'
                ? 'bg-cove-plum text-cove-ivory shadow-sm'
                : 'text-cove-ivory/65 hover:text-cove-ivory hover:bg-cove-plum/30'
            }`}
          >
            B: Reschedule
          </button>

          <button
            onClick={() => onJourneyChange('journey_c')}
            className={`text-xs px-3 py-1.5 rounded-[6px] transition-all font-medium flex items-center gap-1.5 ${
              selectedJourneyKey === 'journey_c'
                ? 'bg-cove-alert text-white shadow-alert-glow'
                : 'text-cove-alert hover:bg-cove-alert/20'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
            C: Safety Alert
          </button>

          <div className="w-px h-4 bg-cove-plum/50 mx-0.5" />

          <DsButton
            size="sm"
            variant={isLiveMicActive ? 'danger' : 'sand'}
            shape="default"
            onClick={onToggleLiveMic}
            leftIcon={<PhoneCall className="w-3 h-3" />}
          >
            {isLiveMicActive ? 'Mic Live' : 'Live Voice'}
          </DsButton>
        </div>

        {/* View Switcher + Authenticated Staff Pill */}
        <div className="flex items-center gap-2.5">
          <div className="flex bg-cove-plum/35 p-1 rounded-[10px] border border-cove-plum/60">
            <button
              onClick={() => onTabChange('operations')}
              className={`text-xs px-3 py-1.5 rounded-[6px] transition-all flex items-center gap-1.5 ${
                currentTab === 'operations'
                  ? 'bg-cove-sand text-cove-noir font-semibold shadow-sm'
                  : 'text-cove-ivory/70 hover:text-cove-ivory'
              }`}
            >
              <Activity size={13} />
              Console
            </button>

            <button
              onClick={() => onTabChange('supervisor')}
              className={`text-xs px-3 py-1.5 rounded-[6px] transition-all flex items-center gap-1.5 relative ${
                currentTab === 'supervisor'
                  ? 'bg-cove-sand text-cove-noir font-semibold shadow-sm'
                  : 'text-cove-ivory/70 hover:text-cove-ivory'
              }`}
            >
              <BarChart3 size={13} />
              Supervisor
              {hasCriticalAlert && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-cove-alert animate-ping" />
              )}
            </button>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-cove-noir-subtle border border-cove-plum/40 text-[10px] font-mono text-cove-sand">
            <ShieldCheck size={12} className="text-cove-success" />
            <span>SAFETY GATE</span>
          </div>

          {user && (
            <div className="flex items-center gap-2 pl-2.5 border-l border-cove-plum/40">
              <div className="hidden sm:flex flex-col items-end leading-tight">
                <span className="text-xs font-medium text-cove-ivory">{user.full_name}</span>
                <DsTag variant={roleMeta.variant} border={false} className="h-[18px] text-[10px] px-1.5 mt-0.5">
                  {roleMeta.label}
                </DsTag>
              </div>
              <button
                onClick={logout}
                title="Sign Out"
                className="p-2 rounded-[8px] bg-cove-plum/35 hover:bg-cove-plum text-cove-ivory/80 hover:text-white transition-colors border border-cove-plum/50"
              >
                <LogOut size={14} />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
