import React from 'react'
import {
  Activity,
  BarChart3,
  Building2,
  LogOut,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react'
import CoveLogo from './CoveLogo'
import { SmoothTabBar, type SmoothTabItem } from './SmoothTabNavigation'
import { DsTag } from './ds'
import { useAuth } from '../context/AuthContext'

export type ConsoleTab =
  | 'supervisor'
  | 'triage'
  | 'safety'
  | 'admin_ops'
  | 'admin_gov'

interface CoveHeaderProps {
  currentTab: ConsoleTab
  onTabChange: (tab: ConsoleTab) => void
  hasCriticalAlert?: boolean
  onOpenVoiceSettings?: () => void
  onSimulateReload?: () => void
  isTabLoading?: boolean
}

const ROLE_TAG: Record<string, { label: string; variant: 'primary' | 'danger' | 'sand' }> = {
  staff: { label: 'Supervisor', variant: 'sand' },
  nurse: { label: 'Triage Nurse', variant: 'danger' },
  admin: { label: 'Hospital Admin', variant: 'primary' },
}

export default function CoveHeader({
  currentTab,
  onTabChange,
  hasCriticalAlert,
  onOpenVoiceSettings,
  onSimulateReload,
  isTabLoading = false,
}: CoveHeaderProps) {
  const { user, logout } = useAuth()
  const role = user?.role ?? 'admin'
  const roleMeta = ROLE_TAG[role] ?? ROLE_TAG.admin

  const roleTabs: SmoothTabItem[] =
    role === 'staff'
      ? [{ id: 'supervisor', label: 'Supervisor Portal', icon: <BarChart3 size={15} /> }]
      : role === 'nurse'
      ? [
          {
            id: 'triage',
            label: 'Triage Queue',
            icon: (
              <span className="relative inline-flex items-center">
                <Stethoscope size={15} />
                {hasCriticalAlert && (
                  <span className="ml-1.5 w-2 h-2 rounded-full bg-cove-alert animate-ping" />
                )}
              </span>
            ),
          },
          { id: 'safety', label: 'Safety & Protocols', icon: <ShieldCheck size={15} /> },
        ]
      : [
          { id: 'admin_ops', label: 'Operations & Evals', icon: <BarChart3 size={15} /> },
          { id: 'admin_gov', label: 'Governance & Faults', icon: <Building2 size={15} /> },
        ]

  return (
    <header className="sticky top-0 z-40 w-full bg-cove-noir text-cove-ivory border-b border-cove-plum/45 shadow-cove-deep flex-shrink-0">
      <div className="w-full px-5 sm:px-8 py-2.5 flex items-center justify-between gap-4">
        {/* Left: Brand + Role-Specific View Switcher */}
        <div className="flex items-center gap-5">
          <CoveLogo theme="dark" size="md" showTagline={false} />

          <div className="h-6 w-px bg-cove-plum/50 hidden sm:block" />

          <div className="flex items-center gap-2">
            <SmoothTabBar
              tabs={roleTabs}
              activeTab={currentTab}
              onChange={(id) => onTabChange(id as ConsoleTab)}
              theme="dark"
              layoutId="activeTabShadow"
            />
            {onSimulateReload && (
              <button
                type="button"
                onClick={onSimulateReload}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium bg-cove-noir-subtle border border-cove-plum/50 text-cove-sand/90 hover:text-cove-ivory hover:bg-cove-plum/40 transition-colors"
                title="Simulate Reload"
              >
                <RefreshCw size={12} className={isTabLoading ? 'animate-spin' : ''} />
                <span>Simulate Reload</span>
              </button>
            )}
          </div>
        </div>

        {/* Center: Role Context Badge */}
        <div className="hidden lg:flex items-center gap-2 px-4 py-1.5 rounded-full bg-cove-noir-subtle border border-cove-plum/50 text-xs text-cove-sand/90">
          {role === 'nurse' && (
            <>
              <Stethoscope size={14} className="text-cove-alert" />
              <span>Clinical Escalation &amp; Read-Only Call Review</span>
            </>
          )}
          {role === 'admin' && (
            <>
              <Building2 size={14} className="text-cove-sand" />
              <span>Hospital Command, Evals &amp; System Resilience</span>
            </>
          )}
          {role === 'staff' && (
            <>
              <BarChart3 size={14} className="text-cove-sand" />
              <span>Supervisor Operations &amp; Doctor Dispatch</span>
            </>
          )}
        </div>

        {/* Right: Admin Settings (admin only) + User Identity + Sign Out */}
        <div className="flex items-center gap-3">
          {hasCriticalAlert && (
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cove-alert/20 border border-cove-alert/40 text-xs font-medium text-red-200">
              <span className="w-2 h-2 rounded-full bg-cove-alert animate-ping" />
              Escalation Active
            </span>
          )}

          {role === 'admin' && onOpenVoiceSettings && (
            <button
              onClick={onOpenVoiceSettings}
              title="Voice & Integration Settings"
              className="p-2 rounded-full bg-cove-plum/40 hover:bg-cove-plum text-cove-ivory/80 hover:text-white transition-colors border border-cove-plum/50"
            >
              <Settings size={16} />
            </button>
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
