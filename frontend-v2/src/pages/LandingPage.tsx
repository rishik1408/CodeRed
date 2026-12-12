import React, { useRef, useState } from 'react'
import {
  Activity,
  ArrowRight,
  Baby,
  Bone,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  HeartPulse,
  Languages,
  Lock,
  Mail,
  MessageSquare,
  Mic,
  Phone,
  PhoneCall,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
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

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Speak or Message Naturally',
    desc: 'Call or chat with Asha in English, Hindi, or Hinglish. Signed-in patients skip repeating their name or phone number.',
    badge: 'Voice + WhatsApp',
  },
  {
    step: '02',
    title: 'Safety & Privacy Gate',
    desc: 'Every turn runs deterministic red-flag checks (<15 ms) and DPDP PII masking + DOB verification before touching records.',
    badge: 'Deterministic',
  },
  {
    step: '03',
    title: 'Live Slot & RAG Orchestration',
    desc: 'Our 10-state FSM locks OPD slots atomically in SQLite and answers prep or policy queries strictly from grounded hospital KB.',
    badge: 'ACID + Grounded',
  },
  {
    step: '04',
    title: 'Prep Sync & Human Handoff',
    desc: 'Booking cards and fasting reminders sync to WhatsApp & Telegram automatically, while urgent symptoms alert the Supervisor Desk.',
    badge: 'Human-in-Loop',
  },
]

const SPECIALITIES = [
  {
    name: 'Cardiology',
    doctor: 'Dr. Rajesh Sharma',
    room: 'OPD-204 · ₹900',
    hours: 'Mon–Sat',
    desc: 'ECG, 2D Echo, TMT stress testing, Holter monitoring, and hypertension or lipid follow-ups.',
    icon: HeartPulse,
    accent: 'text-cove-alert bg-cove-alert/10',
  },
  {
    name: 'General Medicine',
    doctor: 'Dr. Ananya Deshmukh',
    room: 'OPD-102 · ₹600',
    hours: 'Mon–Sat',
    desc: 'Adult OPD consultations, fever evaluations, diabetes & thyroid management, and preventive health checkups.',
    icon: Stethoscope,
    accent: 'text-cove-plum bg-cove-plum/10',
  },
  {
    name: 'Orthopedics',
    doctor: 'Dr. Vikramaditya Rao',
    room: 'OPD-301 · ₹800',
    hours: 'Mon–Sat',
    desc: 'Joint & knee pain consultations, sports injuries, fracture follow-ups, and physiotherapy coordination.',
    icon: Bone,
    accent: 'text-cove-noir bg-cove-sand/40',
  },
  {
    name: 'Pediatrics',
    doctor: 'Dr. Meera Iyer',
    room: 'OPD-110 · ₹650',
    hours: 'Mon–Sat',
    desc: 'Child wellness visits, routine immunization & vaccination clinics, and pediatric OPD care.',
    icon: Baby,
    accent: 'text-cove-success bg-cove-success/10',
  },
  {
    name: 'Gynecology & OBG',
    doctor: 'Dr. Priya Nair',
    room: 'OPD-212 · ₹750',
    hours: 'Mon–Sat',
    desc: 'Antenatal care (ANC), pregnancy checkups, gynecology consultations, and women’s preventive health.',
    icon: UserCheck,
    accent: 'text-cove-plum bg-cove-plum/10',
  },
  {
    name: 'Gastroenterology',
    doctor: 'Dr. Arjun Kulkarni',
    room: 'OPD-218 · ₹850',
    hours: 'Mon–Fri',
    desc: 'Digestive health, acidity & reflux evaluation, liver care, and Upper GI endoscopy procedures.',
    icon: Activity,
    accent: 'text-cove-warning bg-cove-warning/10',
  },
  {
    name: 'Radiology & Diagnostics',
    doctor: 'Dr. Kavita Menon',
    room: 'DIAG-B1 · ₹500',
    hours: '7 AM–8 PM',
    desc: 'Fasting blood labs from 7 AM plus X-Ray, Abdominal Ultrasound, CT, and MRI imaging.',
    icon: ScanLine,
    accent: 'text-cove-noir bg-cove-mauve/15',
  },
  {
    name: '24×7 Emergency & Triage',
    doctor: 'Triage & Trauma Desk',
    room: 'Gate 1 ER · Helpline 108',
    hours: '24×7 Open',
    desc: 'Immediate sub-second red-flag escalation for cardiac, stroke, or respiratory distress with live nurse handoff.',
    icon: ShieldAlert,
    accent: 'text-cove-alert bg-cove-alert/15',
  },
]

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
            <a href="#home" className="focus:outline-none">
              <CoveLogo theme="light" size="sm" showTagline={false} />
            </a>

            <div className="hidden md:flex items-center gap-8 text-[14px] font-medium text-cove-noir/80">
              <a href="#home" className="hover:text-cove-plum transition-colors">
                Home
              </a>
              <a href="#features" className="hover:text-cove-plum transition-colors">
                Features
              </a>
              <a href="#how-it-works" className="hover:text-cove-plum transition-colors">
                How It Works
              </a>
              <a href="#about" className="hover:text-cove-plum transition-colors">
                About &amp; Specialities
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

        {/* HOME: Hero + Dual-Portal Auth Section */}
        <section id="home" className="relative z-10 max-w-[1320px] w-full mx-auto px-4 sm:px-8 pt-10 pb-14 lg:pt-14 lg:pb-20">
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

      {/* FEATURES & HOW IT WORKS */}
      <section id="features" className="bg-cove-noir text-cove-ivory py-16 px-4 sm:px-8 border-t border-cove-plum/40">
        <div className="max-w-[1320px] mx-auto space-y-12">
          {/* How It Works (4 Steps) */}
          <div id="how-it-works" className="space-y-7">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-tagline text-cove-sand font-semibold">
                  Features · How It Works
                </p>
                <h2 className="font-sans text-3xl sm:text-4xl font-bold tracking-tight text-cove-ivory mt-1">
                  Four steps to safer, faster care.
                </h2>
              </div>
              <p className="text-sm text-cove-ivory/70 max-w-md">
                From the first spoken greeting to slot booking, prep reminders, and human triage escalation — orchestrated under an 800 ms turn budget.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-2xl bg-cove-noir-subtle border border-cove-plum/50 p-6 flex flex-col justify-between gap-4 hover:border-cove-sand/50 transition-colors"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-2xl font-extrabold text-cove-sand tracking-tight">
                        {item.step}
                      </span>
                      <DsTag variant="sand">{item.badge}</DsTag>
                    </div>
                    <h3 className="text-lg font-semibold text-cove-ivory leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-cove-ivory/75 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Core Capabilities */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
            <div className="rounded-2xl bg-cove-noir-subtle border border-cove-plum/50 p-6 space-y-3">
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

            <div className="rounded-2xl bg-cove-noir-subtle border border-cove-plum/50 p-6 space-y-3">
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
                Every booking or fasting instruction spoken on the call automatically syncs to the WhatsApp Companion, Telegram reminders, and Upcoming Visits.
              </p>
            </div>

            <div className="rounded-2xl bg-cove-noir-subtle border border-cove-alert/40 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-lg bg-cove-alert/20 text-cove-alert flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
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
        </div>
      </section>

      {/* ABOUT & SPECIALITIES */}
      <section id="about" className="bg-cove-ivory text-cove-noir py-16 px-4 sm:px-8 border-t border-cove-mauve/20">
        <div className="max-w-[1320px] mx-auto space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-7 space-y-3">
              <p className="cove-kicker flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-cove-plum" />
                About ArogyaCare · Clinical Specialities
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-cove-noir">
                Multispecialty hospital care with{' '}
                <span className="text-cove-plum">transparent human oversight.</span>
              </h2>
              <p className="text-sm sm:text-base text-cove-noir/75 leading-relaxed max-w-2xl">
                ArogyaCare Multispecialty Hospital runs OPD consultations Monday–Saturday (9:00 AM – 6:30 PM) alongside a 24×7 Emergency &amp; Trauma Center, ICU, and Pharmacy. Cashless TPA support covers Star Health, HDFC Ergo, ICICI Lombard, Niva Bupa, CGHS, and ECHS.
              </p>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 gap-3">
              <DsCard variant="subtle" padding="sm">
                <p className="cove-kicker flex items-center gap-1">
                  <Clock className="w-3 h-3 text-cove-plum" /> OPD Hours
                </p>
                <p className="text-sm font-bold text-cove-noir mt-1">Mon–Sat · 9 AM – 6:30 PM</p>
                <p className="text-[11px] text-cove-mauve mt-0.5">Emergency &amp; Pharmacy 24×7</p>
              </DsCard>
              <DsCard variant="subtle" padding="sm">
                <p className="cove-kicker flex items-center gap-1">
                  <Languages className="w-3 h-3 text-cove-success" /> Care Access
                </p>
                <p className="text-sm font-bold text-cove-noir mt-1">EN · HI · Hinglish</p>
                <p className="text-[11px] text-cove-mauve mt-0.5">DPDP masked &amp; DOB verified</p>
              </DsCard>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {SPECIALITIES.map((spec) => {
              const Icon = spec.icon
              return (
                <div
                  key={spec.name}
                  className="bg-white rounded-2xl border border-cove-mauve/25 p-5 shadow-cove flex flex-col justify-between gap-4 hover:border-cove-plum/45 transition-all"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${spec.accent}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-cove-ivory text-cove-plum border border-cove-mauve/25">
                        {spec.hours}
                      </span>
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-cove-noir">{spec.name}</h3>
                      <p className="text-xs font-medium text-cove-plum mt-0.5">{spec.doctor}</p>
                    </div>
                    <p className="text-xs text-cove-noir/70 leading-relaxed">{spec.desc}</p>
                  </div>
                  <div className="pt-3 border-t border-cove-mauve/15 flex items-center justify-between text-[11px] text-cove-mauve font-medium">
                    <span>{spec.room}</span>
                    <button
                      type="button"
                      onClick={() => scrollToLogin('patient')}
                      className="text-cove-plum font-semibold hover:underline"
                    >
                      Book →
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-cove-noir text-cove-ivory py-8 px-4 sm:px-8 border-t border-cove-plum/40">
        <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-cove-ivory/70">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-cove-sand" />
            <span>ArogyaCare Multispecialty Hospital · Cove Voice Orchestrator</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#home" className="hover:text-cove-sand transition-colors">Home</a>
            <a href="#features" className="hover:text-cove-sand transition-colors">Features</a>
            <a href="#how-it-works" className="hover:text-cove-sand transition-colors">How It Works</a>
            <a href="#about" className="hover:text-cove-sand transition-colors">Specialities</a>
          </div>
          <span className="font-semibold tracking-wider text-cove-sand uppercase">CARE THAT FEELS CLOSER.</span>
        </div>
      </footer>
    </div>
  )
}
