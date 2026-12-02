import React from 'react'
import { Activity, BarChart3, LogOut, ShieldAlert } from 'lucide-react'
import CoveLogo from './CoveLogo'
import { DsTag } from './ds'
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
  hasCriticalAlert,
}: CoveHeaderProps) {
  const { user, logout } = useAuth()
  const roleMeta = user ? ROLE_TAG[user.role] ?? ROLE_TAG.staff : ROLE_TAG.staff

  return (
    <header className="sticky top-0 z-40 w-full bg-cove-noir/95 backdrop-blur-md text-cove-ivory border-b border-cove-plum/45 shadow-cove-deep flex-shrink-0">
      <div className="max-w-[1680px] mx-auto px-5 sm:px-8 py-2.5 flex items-center justify-between gap-4">
        {/* Left: Brand + View Switcher */}
        <div className="flex items-center gap-5">
          <CoveLogo theme="dark" size="md" showTagline={false} />

          <div className="h-6 w-px bg-cove-plum/50 hidden sm:block" />

          <div className="flex items-center bg-cove-noir-subtle p-1 rounded-full border border-cove-plum/50">
            <button
              onClick={() => onTabChange('supervisor')}
              className={`text-[13px] px-4 py-1.5 rounded-full transition-all flex items-center gap-2 relative ${
                currentTab === 'supervisor'
                  ? 'bg-cove-sand text-cove-noir font-semibold shadow-sm'
                  : 'text-cove-ivory/75 hover:text-cove-ivory'
              }`}
            >
              <BarChart3 size={15} />
              Command Center
              {hasCriticalAlert && (
                <span className="w-2 h-2 rounded-full bg-cove-alert animate-ping" />
              )}
            </button>

            <button
              onClick={() => onTabChange('operations')}
              className={`text-[13px] px-4 py-1.5 rounded-full transition-all flex items-center gap-2 ${
                currentTab === 'operations'
                  ? 'bg-cove-sand text-cove-noir font-semibold shadow-sm'
                  : 'text-cove-ivory/75 hover:text-cove-ivory'
              }`}
            >
              <Activity size={15} />
              Live Call Inspector
            </button>
          </div>
        </div>

        {/* Center: Clean Preset Switcher */}
        {currentTab === 'operations' && (
          <div className="hidden lg:flex items-center gap-1.5 bg-cove-noir-subtle p-1 rounded-full border border-cove-plum/50">
            <button
              onClick={() => onJourneyChange('journey_a')}
              className={`text-[13px] px-4 py-1.5 rounded-full transition-all font-medium ${
                selectedJourneyKey === 'journey_a'
                  ? 'bg-cove-plum text-cove-ivory shadow-sm'
                  : 'text-cove-ivory/70 hover:text-cove-ivory hover:bg-cove-plum/30'
              }`}
            >
              New Patient
            </button>

            <button
              onClick={() => onJourneyChange('journey_b')}
              className={`text-[13px] px-4 py-1.5 rounded-full transition-all font-medium ${
                selectedJourneyKey === 'journey_b'
                  ? 'bg-cove-plum text-cove-ivory shadow-sm'
                  : 'text-cove-ivory/70 hover:text-cove-ivory hover:bg-cove-plum/30'
              }`}
            >
              Reschedule
            </button>

            <button
              onClick={() => onJourneyChange('journey_c')}
              className={`text-[13px] px-4 py-1.5 rounded-full transition-all font-medium flex items-center gap-1.5 ${
                selectedJourneyKey === 'journey_c'
                  ? 'bg-cove-alert text-white shadow-sm'
                  : 'text-cove-alert hover:bg-cove-alert/20'
              }`}
            >
              <ShieldAlert size={14} />
              Safety Alert
            </button>
          </div>
        )}

        {/* Right: User Identity + Sign Out */}
        <div className="flex items-center gap-3">
          {hasCriticalAlert && (
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cove-alert/20 border border-cove-alert/40 text-xs font-medium text-red-200">
              <span className="w-2 h-2 rounded-full bg-cove-alert animate-ping" />
              Escalation Active
            </span>
          )}

          {user && (
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-2">
                <span className="text-sm font-medium text-cove-ivory">{user.full_name}</span>
                <DsTag variant={roleMeta.variant} border={false} className="h-[22px] text-[11px] px-2.5">
                  {roleMeta.label}
                </DsTag>
              </div>
              <button
                onClick={logout}
                title="Sign Out"
                className="p-2 rounded-full bg-cove-plum/40 hover:bg-cove-plum text-cove-ivory/80 hover:text-white transition-colors border border-cove-plum/50"
              >
                <LogOut size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
