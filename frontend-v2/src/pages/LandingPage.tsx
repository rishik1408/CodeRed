import React, { useRef, useState } from 'react'
import {
  Activity,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Languages,
  Lock,
  Mail,
  MessageSquare,
  Mic,
  Phone,
  PhoneCall,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  User,
  UserCheck,
} from 'lucide-react'
import CoveLogo from '../components/CoveLogo'
import ShapeGrid from '../components/ShapeGrid'
import { DsButton, DsCard, DsInput, DsTag } from '../components/ds'
import { STATIC_DEMO_ACCOUNTS, useAuth } from '../context/AuthContext'
import { AuthUser } from '../lib/api'

const ROLE_LABEL: Record<string, { label: string; variant: 'primary' | 'danger' | 'sand' | 'success' }> = {
  patient: { label: 'Patient', variant: 'success' },
  staff: { label: 'Front Desk', variant: 'primary' },
  nurse: { label: 'Triage Nurse', variant: 'danger' },
  admin: { label: 'Hospital Admin', variant: 'sand' },
}

export const LandingPage: React.FC = () => {
  const { login, registerPatientAccount, loginAsDemo, demoAccounts } = useAuth()
  const allAccounts = demoAccounts.length > 0 ? demoAccounts : STATIC_DEMO_ACCOUNTS
  const patientAccounts = allAccounts.filter((a) => a.role === 'patient')
  const staffAccounts = allAccounts.filter((a) => a.role !== 'patient')

  const [portalMode, setPortalMode] = useState<'patient' | 'staff'>('patient')
  const [patientAuthTab, setPatientAuthTab] = useState<'signin' | 'signup'>('signin')

  // Sign-in form state
  const [email, setEmail] = useState('rohan@patient.cove.in')
  const [password, setPassword] = useState('cove-demo-2026')

  // Patient sign-up state
  const [regName, setRegName] = useState('')
  const [regPhone, setRegPhone] = useState('')
  const [regDob, setRegDob] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPassword, setRegPassword] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [demoLoadingEmail, setDemoLoadingEmail] = useState<string | null>(null)

  const loginCardRef = useRef<HTMLDivElement>(null)
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

  const switchPortal = (mode: 'patient' | 'staff') => {
    setPortalMode(mode)
    setError(null)
    if (mode === 'patient') {
      setEmail('rohan@patient.cove.in')
      setPassword('cove-demo-2026')
    } else {
      setEmail('reception@covehospital.in')
      setPassword('cove-demo-2026')
    }
  }

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!isEmailValid) {
      setError('Please enter a valid email address.')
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

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!regName.trim() || !regPhone.trim() || !regDob.trim() || !regEmail.trim() || !regPassword) {
      setError('Please fill in all registration fields.')
      return
    }
    setSubmitting(true)
    try {
      await registerPatientAccount({
        full_name: regName.trim(),
        phone: regPhone.trim(),
        dob: regDob.trim(),
        email: regEmail.trim(),
        password: regPassword,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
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

  const scrollToLogin = (mode: 'patient' | 'staff') => {
    switchPortal(mode)
    loginCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const visibleAccounts = portalMode === 'patient' ? patientAccounts : staffAccounts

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

        {/* Floating Rounded Navigation Bar */}
        <div className="sticky top-4 z-40 px-4 sm:px-8 pt-4">
          <nav className="max-w-[1320px] mx-auto bg-white/95 backdrop-blur-md border border-cove-mauve/20 rounded-full px-6 py-3 shadow-[0px_8px_36px_-8px_rgba(76,50,75,0.14)] flex items-center justify-between gap-4">
            <CoveLogo theme="light" size="sm" showTagline={false} />

            <div className="hidden md:flex items-center gap-8 text-[14px] font-medium text-cove-noir/80">
              <a href="#platform" className="hover:text-cove-plum transition-colors">
                Voice Reception
              </a>
              <a href="#journeys" className="hover:text-cove-plum transition-colors">
                Patient Journeys
              </a>
              <a href="#safety" className="hover:text-cove-plum transition-colors">
                Clinical Safety Gate
              </a>
            </div>

            <div className="flex items-center gap-2">
              <DsTag variant="success" dot className="hidden sm:inline-flex">
                Voice-First AI
              </DsTag>
              <button
                type="button"
                onClick={() => scrollToLogin('staff')}
                className="text-xs font-medium text-cove-plum hover:text-cove-noir px-3 py-1.5 rounded-full border border-cove-mauve/30 bg-cove-ivory/70 transition-colors"
              >
                Supervisor Login
              </button>
              <DsButton shape="rounded" size="md" onClick={() => scrollToLogin('patient')} rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                Patient Voice
              </DsButton>
            </div>
          </nav>
        </div>

        {/* Hero Section */}
        <section className="relative z-10 max-w-[1320px] w-full mx-auto px-4 sm:px-8 pt-10 pb-14 lg:pt-14 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Column: Editorial Hero */}
            <div className="lg:col-span-7 space-y-7 pt-2">
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-cove-noir text-cove-sand text-[11px] font-mono tracking-ethos uppercase shadow-sm">
                <Sparkles className="w-3.5 h-3.5 text-cove-sand" />
                Trust · Care · Guidance · Together
              </div>

              <div className="space-y-4">
                <h1 className="font-sans text-4xl sm:text-5xl lg:text-[52px] font-bold text-cove-noir leading-[1.08] tracking-tight">
                  Voice-First Hospital Care,{' '}
                  <span className="text-cove-plum font-bold">That Knows You.</span>
                </h1>
                <p className="text-base sm:text-lg text-cove-noir/75 leading-relaxed max-w-xl">
                  Speak naturally with <strong>Asha</strong> to book appointments, check lab reports, or get fasting prep instructions — with your profile already recognized so you never repeat your name or phone number. Supervisors get a dedicated real-time triage command center.
                </p>
              </div>

              {/* Capability Pills */}
              <div className="flex flex-wrap gap-2.5">
                <DsTag variant="primary" icon={<Mic className="w-3 h-3" />}>
                  Voice-First Interface
                </DsTag>
                <DsTag variant="success" icon={<UserCheck className="w-3 h-3" />}>
                  Zero-Repeat Login Profile
                </DsTag>
                <DsTag variant="sand" icon={<MessageSquare className="w-3 h-3" />}>
                  WhatsApp &amp; SMS Companion
                </DsTag>
                <DsTag variant="danger" icon={<ShieldAlert className="w-3 h-3" />}>
                  Sub-1s Clinical Safety Gate
                </DsTag>
              </div>

              {/* Role Separation Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 max-w-xl">
                <DsCard variant="subtle" padding="sm">
                  <p className="cove-kicker flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-cove-plum" />
                    Patient Experience
                  </p>
                  <p className="text-sm font-semibold text-cove-noir mt-1">Hands-Free Voice Concierge</p>
                  <p className="text-[11px] text-cove-mauve mt-0.5">
                    Speak directly with Asha, view your visits &amp; lab reports, and get WhatsApp prep cards.
                  </p>
                </DsCard>
                <DsCard variant="subtle" padding="sm">
                  <p className="cove-kicker flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-cove-alert" />
                    Supervisor Command
                  </p>
                  <p className="text-sm font-semibold text-cove-noir mt-1">Live Triage &amp; Ops Console</p>
                  <p className="text-[11px] text-cove-mauve mt-0.5">
                    Claim escalations, monitor live calls, inspect FSM slots, manage queues &amp; audit logs.
                  </p>
                </DsCard>
              </div>

              {/* Live Metrics Strip */}
              <div className="grid grid-cols-3 gap-4 max-w-xl">
                <DsCard variant="subtle" padding="sm">
                  <p className="cove-kicker">Turn Budget</p>
                  <p className="text-xl font-bold font-mono text-cove-noir mt-1">&lt; 750ms</p>
                  <p className="text-[11px] text-cove-mauve mt-0.5">Real-time voice HUD</p>
                </DsCard>
                <DsCard variant="subtle" padding="sm">
                  <p className="cove-kicker">Eval Suite</p>
                  <p className="text-xl font-bold font-mono text-cove-success mt-1">55 / 55</p>
                  <p className="text-[11px] text-cove-mauve mt-0.5">Safety &amp; RAG verified</p>
                </DsCard>
                <DsCard variant="subtle" padding="sm">
                  <p className="cove-kicker">Languages</p>
                  <p className="text-xl font-bold font-mono text-cove-plum mt-1">EN · HI</p>
                  <p className="text-[11px] text-cove-mauve mt-0.5">Hinglish code-switch</p>
                </DsCard>
              </div>
            </div>

            {/* Right Column: Dual-Portal Auth Card (Patient vs Supervisor) */}
            <div className="lg:col-span-5" ref={loginCardRef}>
              <div className="bg-white rounded-[12px] border border-cove-mauve/25 shadow-[0px_12px_40px_-8px_rgba(27,11,30,0.14)] px-[26px] py-[28px] space-y-5">
                {/* Portal Role Toggle */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[10px] bg-cove-ivory border border-cove-mauve/25">
                  <button
                    type="button"
                    onClick={() => switchPortal('patient')}
                    className={`py-2 px-3 rounded-[7px] text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                      portalMode === 'patient'
                        ? 'bg-cove-plum text-white shadow-sm'
                        : 'text-cove-noir/70 hover:text-cove-noir'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Patient Voice
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPortal('staff')}
                    className={`py-2 px-3 rounded-[7px] text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                      portalMode === 'staff'
                        ? 'bg-cove-noir text-cove-sand shadow-sm'
                        : 'text-cove-noir/70 hover:text-cove-noir'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Supervisor / Staff
                  </button>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[20px] font-bold text-cove-noir tracking-tight leading-none">
                      {portalMode === 'patient'
                        ? patientAuthTab === 'signup'
                          ? 'Create Patient Account'
                          : 'Patient Sign In'
                        : 'Supervisor & Staff Sign In'}
                    </h2>
                    <p className="text-xs text-cove-mauve mt-1.5">
                      {portalMode === 'patient'
                        ? 'Signed-in patients never need to repeat their name or phone on voice calls.'
                        : 'Access Triage Escalations, Live Call Inspector, Queues & Analytics.'}
                    </p>
                  </div>
                  {portalMode === 'patient' && (
                    <div className="flex gap-1 bg-cove-ivory p-0.5 rounded-lg border border-cove-mauve/25 text-[11px] shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPatientAuthTab('signin')
                          setError(null)
                        }}
                        className={`px-2.5 py-1 rounded-md font-medium ${
                          patientAuthTab === 'signin' ? 'bg-white text-cove-noir shadow-sm' : 'text-cove-mauve'
                        }`}
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPatientAuthTab('signup')
                          setError(null)
                        }}
                        className={`px-2.5 py-1 rounded-md font-medium ${
                          patientAuthTab === 'signup' ? 'bg-white text-cove-noir shadow-sm' : 'text-cove-mauve'
                        }`}
                      >
                        Register
                      </button>
                    </div>
                  )}
                </div>

                {error && (
                  <div className="rounded-[8px] bg-cove-alert-bg border border-cove-alert/35 px-3.5 py-2.5 text-xs text-cove-alert font-medium">
                    {error}
                  </div>
                )}

                {portalMode === 'patient' && patientAuthTab === 'signup' ? (
                  <form onSubmit={handleSignUp} className="space-y-3">
                    <DsInput
                      label="Full Name"
                      type="text"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Aarav Sharma"
                      leftIcon={<User className="w-4 h-4" />}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <DsInput
                        label="10-Digit Phone"
                        type="tel"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="9876543210"
                        leftIcon={<Phone className="w-4 h-4" />}
                      />
                      <DsInput
                        label="Date of Birth"
                        type="text"
                        value={regDob}
                        onChange={(e) => setRegDob(e.target.value)}
                        placeholder="14/08/2007"
                        leftIcon={<Calendar className="w-4 h-4" />}
                      />
                    </div>
                    <DsInput
                      label="Email"
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="you@example.com"
                      leftIcon={<Mail className="w-4 h-4" />}
                    />
                    <DsInput
                      label="Password"
                      type="password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      leftIcon={<Lock className="w-4 h-4" />}
                    />
                    <DsButton
                      type="submit"
                      size="lg"
                      loading={submitting}
                      className="w-full"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      Register &amp; Start Voice Session
                    </DsButton>
                  </form>
                ) : (
                  <form onSubmit={handleSignIn} className="space-y-3.5">
                    <DsInput
                      label="Email"
                      secondLabel="Mandatory"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={portalMode === 'patient' ? 'rohan@patient.cove.in' : 'staff@covehospital.in'}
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
                      {portalMode === 'patient' ? 'Enter Patient Voice Portal' : 'Open Supervisor Command'}
                    </DsButton>
                  </form>
                )}

                {/* One-Click Demo Accounts */}
                <div className="pt-3.5 border-t border-cove-mauve/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="cove-kicker">
                      {portalMode === 'patient' ? '1-Click Patient Profiles' : '1-Click Supervisor & Staff'}
                    </span>
                    <span className="text-[10px] font-mono text-cove-mauve">JWT Authenticated</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {visibleAccounts.map((acct) => {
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
                              {acct.patient_id
                                ? `${acct.patient_id} · ••••••${(acct.phone || '').slice(-4)} · Pre-verified`
                                : `${acct.email} · ${acct.department}`}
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
      <section id="platform" className="bg-cove-noir text-cove-ivory py-14 px-4 sm:px-8 border-t border-cove-plum/40">
        <div className="max-w-[1320px] mx-auto space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-tagline text-cove-sand">
                Clinical-Grade Architecture
              </p>
              <h2 className="font-sans text-3xl font-bold tracking-tight text-cove-ivory mt-1">
                Voice-First Patient Care Meets Live Operations
              </h2>
            </div>
            <p className="text-sm text-cove-ivory/70 max-w-md">
              Primary voice orchestration supplemented by WhatsApp prep cards, patient self-service summaries, and a dedicated Supervisor Command Center.
            </p>
          </div>

          <div id="journeys" className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-[10px] bg-cove-noir-subtle border border-cove-plum/50 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-lg bg-cove-plum/50 text-cove-sand flex items-center justify-center">
                  <Mic className="w-5 h-5" />
                </div>
                <DsTag variant="sand">Voice-First</DsTag>
              </div>
              <h3 className="text-lg font-semibold text-cove-ivory">
                Zero-Friction Spoken Booking
              </h3>
              <p className="text-xs text-cove-ivory/75 leading-relaxed">
                Signed-in patients skip repeating their name or phone number. Speak in English, Hindi, or Hinglish to lock OPD slots instantly.
              </p>
            </div>

            <div className="rounded-[10px] bg-cove-noir-subtle border border-cove-plum/50 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-lg bg-cove-plum/50 text-cove-sand flex items-center justify-center">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <DsTag variant="sand">Omnichannel</DsTag>
              </div>
              <h3 className="text-lg font-semibold text-cove-ivory">
                WhatsApp &amp; Prep Supplements
              </h3>
              <p className="text-xs text-cove-ivory/75 leading-relaxed">
                Every booking or fasting instruction spoken on the call automatically syncs to the WhatsApp Companion and your Upcoming Visits card.
              </p>
            </div>

            <div id="safety" className="rounded-[10px] bg-cove-noir-subtle border border-cove-alert/40 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-lg bg-cove-alert/20 text-cove-alert flex items-center justify-center">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <DsTag variant="danger" dot>
                  Supervisor Handoff
                </DsTag>
              </div>
              <h3 className="text-lg font-semibold text-cove-ivory">
                Sub-1s Triage &amp; Dedicated Staff UI
              </h3>
              <p className="text-xs text-cove-ivory/75 leading-relaxed">
                Urgent red-flag symptoms trigger an immediate safety halt and dispatch a masked handoff ticket to the Supervisor Command Center.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-cove-plum/30 flex flex-wrap items-center justify-between gap-4 text-xs text-cove-ivory/60">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-cove-sand" />
              <span>Cove Brand System · Deep Plum Noir &amp; Warm Alabaster</span>
            </div>
            <span className="font-mono">CARE THAT FEELS CLOSER.</span>
          </div>
        </div>
      </section>
    </div>
  )
}
