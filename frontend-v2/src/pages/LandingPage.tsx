import React, { useRef, useState } from 'react'
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Languages,
  Lock,
  Mail,
  MessageSquare,
  PhoneCall,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  UserCheck,
} from 'lucide-react'
import CoveLogo from '../components/CoveLogo'
import ShapeGrid from '../components/ShapeGrid'
import { DsButton, DsCard, DsInput, DsTag } from '../components/ds'
import { useAuth } from '../context/AuthContext'
import { AuthUser } from '../lib/api'

const FALLBACK_DEMOS: AuthUser[] = [
  {
    user_id: 'USR-001',
    email: 'reception@covehospital.in',
    full_name: 'Ananya Sharma',
    role: 'staff',
    department: 'Front Desk Operations',
  },
  {
    user_id: 'USR-002',
    email: 'triage@covehospital.in',
    full_name: 'Nurse Priya Nair',
    role: 'nurse',
    department: 'Clinical Triage & Handoff',
  },
  {
    user_id: 'USR-003',
    email: 'admin@covehospital.in',
    full_name: 'Dr. Vikram Mehta',
    role: 'admin',
    department: 'Hospital Operations Command',
  },
]

const ROLE_LABEL: Record<string, { label: string; variant: 'primary' | 'danger' | 'sand' }> = {
  staff: { label: 'Front Desk', variant: 'primary' },
  nurse: { label: 'Triage Nurse', variant: 'danger' },
  admin: { label: 'Hospital Admin', variant: 'sand' },
}

export const LandingPage: React.FC = () => {
  const { login, loginAsDemo, demoAccounts } = useAuth()
  const accounts = demoAccounts.length > 0 ? demoAccounts : FALLBACK_DEMOS

  const [email, setEmail] = useState('reception@covehospital.in')
  const [password, setPassword] = useState('cove-demo-2026')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [demoLoadingEmail, setDemoLoadingEmail] = useState<string | null>(null)

  const loginCardRef = useRef<HTMLDivElement>(null)
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!isEmailValid) {
      setError('Please enter a valid hospital staff email address.')
      return
    }
    if (!password) {
      setError('Password is required.')
      return
    }
    setSubmitting(true)
    try {
      await login(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDemoClick = async (acct: AuthUser) => {
    setError(null)
    setEmail(acct.email)
    setPassword('cove-demo-2026')
    setDemoLoadingEmail(acct.email)
    try {
      await loginAsDemo(acct.email)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed')
    } finally {
      setDemoLoadingEmail(null)
    }
  }

  const scrollToLogin = () => {
    loginCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className="min-h-screen flex flex-col bg-cove-ivory text-cove-noir">
      {/* Interactive ShapeGrid Authentication & Hero Backdrop */}
      <div className="relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none z-0">
          <ShapeGrid
            shape="hexagon"
            direction="diagonal"
            lineColor="rgba(138, 108, 134, 0.22)"
            hoverColor="#4C324B"
            hoverFillColor="#E6C8B2"
            fillOpacity={0.25}
            cellSize={44}
            lineWidth={1}
            speed={0.45}
            glow={0.35}
            twinkle={0.12}
            fade={0.95}
            clickCascade={true}
          />
        </div>

        {/* Floating Rounded Navigation Bar (Figma Navigation Bars 70:7776) */}
        <div className="sticky top-4 z-40 px-4 sm:px-8 pt-4">
          <nav className="max-w-[1320px] mx-auto bg-white/95 backdrop-blur-md border border-cove-mauve/20 rounded-full px-6 py-3 shadow-[0px_8px_36px_-8px_rgba(76,50,75,0.14)] flex items-center justify-between gap-4">
            <CoveLogo theme="light" size="sm" showTagline={false} />

            <div className="hidden md:flex items-center gap-8 text-[14px] font-medium text-cove-noir/80">
              <a href="#platform" className="hover:text-cove-plum transition-colors">
                Operations Console
              </a>
              <a href="#journeys" className="hover:text-cove-plum transition-colors">
                Patient Journeys
              </a>
              <a href="#safety" className="hover:text-cove-plum transition-colors">
                Clinical Safety Gate
              </a>
            </div>

            <div className="flex items-center gap-2.5">
              <DsTag variant="success" dot className="hidden sm:inline-flex">
                System Online
              </DsTag>
              <DsButton shape="rounded" size="md" onClick={scrollToLogin} rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                Staff Sign In
              </DsButton>
            </div>
          </nav>
        </div>

        {/* Hero Section (Figma Hero 301:8692 + Cove Brand Treatment) */}
        <section className="relative z-10 max-w-[1320px] w-full mx-auto px-4 sm:px-8 pt-10 pb-14 lg:pt-14 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column: Editorial Hero */}
          <div className="lg:col-span-7 space-y-7">
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-cove-noir text-cove-sand text-[11px] font-mono tracking-ethos uppercase shadow-sm">
              <Sparkles className="w-3.5 h-3.5 text-cove-sand" />
              Trust · Care · Guidance · Together
            </div>

            <div className="space-y-4">
              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] font-bold text-cove-noir leading-[1.08] tracking-tight">
                Autonomous Hospital Reception,{' '}
                <span className="text-cove-plum italic font-semibold">That Feels Closer.</span>
              </h1>
              <p className="text-base sm:text-lg text-cove-noir/75 leading-relaxed max-w-xl">
                Cove is a voice-first clinical operations console that orchestrates end-to-end patient journeys — from multilingual intake and appointment booking to sub-second red-flag triage escalation.
              </p>
            </div>

            {/* Capability Pills */}
            <div className="flex flex-wrap gap-2.5">
              <DsTag variant="primary" icon={<Languages className="w-3 h-3" />}>
                English + Hindi / Hinglish
              </DsTag>
              <DsTag variant="danger" icon={<ShieldAlert className="w-3 h-3" />}>
                Sub-1s Clinical Safety Gate
              </DsTag>
              <DsTag variant="sand" icon={<MessageSquare className="w-3 h-3" />}>
                Voice + WhatsApp Dual-Channel
              </DsTag>
              <DsTag variant="success" icon={<Activity className="w-3 h-3" />}>
                8-Stage FSM Orchestration
              </DsTag>
            </div>

            {/* Live Metrics Strip */}
            <div className="grid grid-cols-3 gap-4 pt-2 max-w-xl">
              <DsCard variant="subtle" padding="sm">
                <p className="cove-kicker">Turn Budget</p>
                <p className="text-xl font-bold font-mono text-cove-noir mt-1">&lt; 750ms</p>
                <p className="text-[11px] text-cove-mauve mt-0.5">Real-time voice HUD</p>
              </DsCard>
              <DsCard variant="subtle" padding="sm">
                <p className="cove-kicker">Eval Suite</p>
                <p className="text-xl font-bold font-mono text-cove-success mt-1">55 / 55</p>
                <p className="text-[11px] text-cove-mauve mt-0.5">Safety & RAG verified</p>
              </DsCard>
              <DsCard variant="subtle" padding="sm">
                <p className="cove-kicker">Departments</p>
                <p className="text-xl font-bold font-mono text-cove-plum mt-1">7 Active</p>
                <p className="text-[11px] text-cove-mauve mt-0.5">Live OPD & Diagnostics</p>
              </DsCard>
            </div>
          </div>

          {/* Right Column: Figma LogIn Card (node 248:8765) + Demo Auth */}
          <div className="lg:col-span-5" ref={loginCardRef}>
            <div className="bg-white rounded-[10px] border border-cove-mauve/25 shadow-[0px_12px_40px_-8px_rgba(27,11,30,0.14)] px-[28px] py-[34px] space-y-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[22px] font-bold text-cove-noir tracking-tight leading-none">
                    Staff Sign In
                  </h2>
                  <p className="text-xs text-cove-mauve mt-1.5">
                    Access Cove Operations Console & Supervisor Command
                  </p>
                </div>
                <div className="w-9 h-9 rounded-lg bg-cove-noir text-cove-sand flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
              </div>

              {error && (
                <div className="rounded-[8px] bg-cove-alert-bg border border-cove-alert/35 px-3.5 py-2.5 text-xs text-cove-alert font-medium">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <DsInput
                  label="Email"
                  secondLabel="Mandatory"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff@covehospital.in"
                  status={email ? (isEmailValid ? 'success' : 'error') : 'default'}
                  leftIcon={<Mail className="w-4 h-4" />}
                  autoComplete="email"
                />

                <DsInput
                  label="Password"
                  secondLabel="Mandatory"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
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
                  Continue to Console
                </DsButton>
              </form>

              {/* One-Click Demo Accounts */}
              <div className="pt-4 border-t border-cove-mauve/20 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="cove-kicker">One-Click Demo Access</span>
                  <span className="text-[10px] font-mono text-cove-mauve">JWT Authenticated</span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {accounts.map((acct) => {
                    const meta = ROLE_LABEL[acct.role] ?? ROLE_LABEL.staff
                    const isLoading = demoLoadingEmail === acct.email
                    return (
                      <button
                        key={acct.user_id}
                        type="button"
                        disabled={!!demoLoadingEmail}
                        onClick={() => handleDemoClick(acct)}
                        className="w-full text-left px-3.5 py-2.5 rounded-[8px] border border-cove-mauve/25 bg-cove-ivory/50 hover:bg-cove-sand/25 hover:border-cove-plum/45 transition-all flex items-center justify-between gap-3 group"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-cove-noir truncate">
                              {acct.full_name}
                            </span>
                            <DsTag variant={meta.variant} border={false}>
                              {meta.label}
                            </DsTag>
                          </div>
                          <p className="text-[11px] text-cove-mauve truncate mt-0.5">
                            {acct.email} · {acct.department}
                          </p>
                        </div>
                        <span className="text-xs font-medium text-cove-plum group-hover:translate-x-0.5 transition-transform shrink-0">
                          {isLoading ? 'Signing in…' : 'Enter →'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      </div>

      {/* Platform & Journeys Showcase */}
      <section id="platform" className="bg-cove-noir text-cove-ivory py-16 px-4 sm:px-8 border-t border-cove-plum/40">
        <div className="max-w-[1320px] mx-auto space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-tagline text-cove-sand">
                Clinical-Grade Architecture
              </p>
              <h2 className="font-serif text-3xl font-bold text-cove-ivory mt-1">
                Three End-to-End Patient Journeys
              </h2>
            </div>
            <p className="text-sm text-cove-ivory/70 max-w-md">
              Every call is tracked across a deterministic 8-stage state machine with masked PII, grounded RAG policy citations, and instant human handoff.
            </p>
          </div>

          <div id="journeys" className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-[10px] bg-cove-noir-subtle border border-cove-plum/50 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-lg bg-cove-plum/50 text-cove-sand flex items-center justify-center">
                  <UserCheck className="w-5 h-5" />
                </div>
                <DsTag variant="sand">Journey A</DsTag>
              </div>
              <h3 className="text-lg font-semibold text-cove-ivory">
                New-Patient Registration & Booking
              </h3>
              <p className="text-xs text-cove-ivory/75 leading-relaxed">
                Guided Hindi-English code-switched registration, Aadhaar last-4 verification, live doctor slot lookup, and automated WhatsApp prep instructions.
              </p>
            </div>

            <div className="rounded-[10px] bg-cove-noir-subtle border border-cove-plum/50 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-lg bg-cove-plum/50 text-cove-sand flex items-center justify-center">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <DsTag variant="sand">Journey B</DsTag>
              </div>
              <h3 className="text-lg font-semibold text-cove-ivory">
                Rescheduling & Pre-Visit Prep
              </h3>
              <p className="text-xs text-cove-ivory/75 leading-relaxed">
                Returning patient lookup, deterministic slot swapping, fasting lipid/ultrasound prep verification, and no-show recovery outreach.
              </p>
            </div>

            <div id="safety" className="rounded-[10px] bg-cove-noir-subtle border border-cove-alert/40 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-lg bg-cove-alert/20 text-cove-alert flex items-center justify-center">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <DsTag variant="danger" dot>
                  Journey C · Red-Flag
                </DsTag>
              </div>
              <h3 className="text-lg font-semibold text-cove-ivory">
                Urgent Symptom Escalation & Handoff
              </h3>
              <p className="text-xs text-cove-ivory/75 leading-relaxed">
                Zero-diagnosis clinical safety gate detects chest pain, dyspnea, or distress in &lt;1s and dispatches a structured handoff packet to triage nurses.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-cove-plum/30 flex flex-wrap items-center justify-between gap-4 text-xs text-cove-ivory/60">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-cove-sand" />
              <span>Cove Brand System · Deep Plum Noir & Warm Alabaster</span>
            </div>
            <span className="font-mono">CARE THAT FEELS CLOSER.</span>
          </div>
        </div>
      </section>
    </div>
  )
}
