import React, { useState } from 'react'
import { ArrowRight, Lock, Mail, Phone, ShieldCheck, User, X } from 'lucide-react'
import { DsButton, DsInput, DsTag } from './ds'
import { STATIC_DEMO_ACCOUNTS, useAuth } from '../context/AuthContext'
import { AuthUser } from '../lib/api'

interface AuthModalProps {
  isOpen: boolean
  initialMode?: 'patient' | 'staff'
  onClose: () => void
}

const ROLE_META: Record<string, { label: string; variant: 'primary' | 'danger' | 'sand' | 'success' }> = {
  staff: { label: 'Supervisor', variant: 'sand' },
  nurse: { label: 'Triage Nurse', variant: 'danger' },
  admin: { label: 'Hospital Admin', variant: 'sand' },
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, initialMode = 'staff', onClose }) => {
  const { login, loginAsDemo, registerPatientAccount, demoAccounts } = useAuth()
  const accounts = demoAccounts.length > 0 ? demoAccounts : STATIC_DEMO_ACCOUNTS

  const [portalMode, setPortalMode] = useState<'patient' | 'staff'>(initialMode)
  const [patientTab, setPatientTab] = useState<'signin' | 'register'>('signin')
  const [email, setEmail] = useState(
    initialMode === 'patient' ? 'rohan@patient.cove.in' : 'admin@covehospital.in'
  )
  const [password, setPassword] = useState('cove-demo-2026')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [demoLoadingEmail, setDemoLoadingEmail] = useState<string | null>(null)

  React.useEffect(() => {
    if (isOpen) {
      setPortalMode(initialMode)
      setError(null)
      setEmail(initialMode === 'patient' ? 'rohan@patient.cove.in' : 'admin@covehospital.in')
      setPassword('cove-demo-2026')
    }
  }, [isOpen, initialMode])

  if (!isOpen) return null

  const switchPortal = (mode: 'patient' | 'staff') => {
    setPortalMode(mode)
    setError(null)
    setPatientTab('signin')
    setEmail(mode === 'patient' ? 'rohan@patient.cove.in' : 'admin@covehospital.in')
    setPassword('cove-demo-2026')
  }

  const visibleStaffAccounts =
    portalMode === 'staff'
      ? accounts.filter(
          (a) =>
            a.role !== 'patient' &&
            (a.role !== 'staff' || a.email.toLowerCase().endsWith('@covesupervisor.in'))
        )
      : []

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      if (portalMode === 'patient' && patientTab === 'register') {
        if (!fullName.trim() || !phone.trim() || !dob.trim() || !email.trim() || !password) {
          throw new Error('Please fill in all registration fields.')
        }
        await registerPatientAccount({ full_name: fullName, phone, dob, email, password })
      } else {
        await login(email, password)
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDemoClick = async (acct: AuthUser) => {
    setError(null)
    setDemoLoadingEmail(acct.email)
    try {
      await loginAsDemo(acct.email)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed')
    } finally {
      setDemoLoadingEmail(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-cove-noir/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to Cove"
    >
      <div className="relative w-full max-w-[440px] bg-white border border-[#e3dcd7] rounded-[14px] shadow-[0_24px_64px_-12px_rgba(27,11,30,0.28)] p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute top-4 right-4 p-1.5 rounded-md text-[#6b6268] hover:text-cove-noir hover:bg-[#f4efec] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-cove-mauve">
            Cove Access
          </p>
          <h2 className="font-display text-[22px] font-bold text-cove-noir mt-1 tracking-tight">
            {portalMode === 'patient' ? 'Patient Voice Portal' : 'Operations & Triage Console'}
          </h2>
          <p className="text-xs text-[#665c63] mt-1 font-light">
            {portalMode === 'staff'
              ? 'Sign in with demo credentials or pick a one-click staff account below.'
              : 'Sign in with your account credentials.'}
          </p>
        </div>

        {/* Portal Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-[8px] bg-[#f4efec] border border-[#e7e0db]">
          <button
            type="button"
            onClick={() => switchPortal('staff')}
            className={`py-2 rounded-[6px] text-xs font-medium transition-all ${
              portalMode === 'staff'
                ? 'bg-white text-cove-noir shadow-sm border border-[#e3dcd7]'
                : 'text-[#6a6067] hover:text-cove-noir'
            }`}
          >
            Staff &amp; Supervisor
          </button>
          <button
            type="button"
            onClick={() => switchPortal('patient')}
            className={`py-2 rounded-[6px] text-xs font-medium transition-all ${
              portalMode === 'patient'
                ? 'bg-white text-cove-noir shadow-sm border border-[#e3dcd7]'
                : 'text-[#6a6067] hover:text-cove-noir'
            }`}
          >
            Patient Portal
          </button>
        </div>

        {portalMode === 'patient' && (
          <div className="flex items-center gap-4 border-b border-[#ebe5e1] pb-2 text-xs">
            <button
              type="button"
              onClick={() => setPatientTab('signin')}
              className={`font-medium pb-1 border-b-2 transition-colors ${
                patientTab === 'signin'
                  ? 'border-cove-noir text-cove-noir'
                  : 'border-transparent text-[#7b7077]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setPatientTab('register')}
              className={`font-medium pb-1 border-b-2 transition-colors ${
                patientTab === 'register'
                  ? 'border-cove-noir text-cove-noir'
                  : 'border-transparent text-[#7b7077]'
              }`}
            >
              New Patient Registration
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-[8px] bg-cove-alert-bg border border-cove-alert/35 px-3 py-2 text-xs text-cove-alert font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {portalMode === 'patient' && patientTab === 'register' && (
            <>
              <DsInput
                label="Full Name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Meera Krishnan"
                leftIcon={<User className="w-4 h-4" />}
              />
              <div className="grid grid-cols-2 gap-3">
                <DsInput
                  label="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  leftIcon={<Phone className="w-4 h-4" />}
                />
                <DsInput
                  label="Date of Birth"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </div>
            </>
          )}

          <DsInput
            label="Email"
            secondLabel="Required"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@covehospital.in"
            leftIcon={<Mail className="w-4 h-4" />}
            autoComplete="email"
          />

          <DsInput
            label="Password"
            secondLabel="Required"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            helperText="Demo password: cove-demo-2026"
            leftIcon={<Lock className="w-4 h-4" />}
            autoComplete="current-password"
          />

          <DsButton
            type="submit"
            size="lg"
            loading={submitting}
            className="w-full"
            rightIcon={<ArrowRight className="w-4 h-4" />}
          >
            {portalMode === 'patient' && patientTab === 'register'
              ? 'Create Patient Account'
              : 'Continue to Cove'}
          </DsButton>
        </form>

        {/* 1-Click Demo Accounts (Staff & Supervisor only) */}
        {portalMode === 'staff' && visibleStaffAccounts.length > 0 && (
          <div className="pt-3.5 border-t border-[#ebe5e1] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-cove-mauve">
                One-Click Demo Access
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-cove-success">
                <ShieldCheck className="w-3 h-3" /> JWT Verified
              </span>
            </div>

            <div className="space-y-1.5">
              {visibleStaffAccounts.map((acct) => {
                const meta = ROLE_META[acct.role] ?? ROLE_META.admin
                const isBusy = demoLoadingEmail === acct.email
                return (
                  <button
                    key={acct.user_id}
                    type="button"
                    disabled={!!demoLoadingEmail}
                    onClick={() => handleDemoClick(acct)}
                    className="w-full text-left px-3 py-2 rounded-[8px] border border-[#e7e0db] bg-[#faf8f6] hover:bg-[#fdf1ec] hover:border-[#cbb5b2] transition-all flex items-center justify-between gap-2 group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-cove-noir truncate">
                          {acct.full_name}
                        </span>
                        <DsTag variant={meta.variant} border={false} className="h-[18px] text-[10px] px-1.5">
                          {meta.label}
                        </DsTag>
                      </div>
                      <p className="text-[11px] font-mono text-[#7a7076] truncate mt-0.5">
                        {acct.email}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-cove-plum group-hover:translate-x-0.5 transition-transform shrink-0">
                      {isBusy ? 'Signing in…' : 'Enter →'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
