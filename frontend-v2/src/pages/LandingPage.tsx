import React, { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Activity,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  FileText,
  HeartPulse,
  Menu,
  MessageSquare,
  Phone,
  PhoneCall,
  ShieldAlert,
  Stethoscope,
  X,
} from 'lucide-react'
import AgentRelay, { type RelayAgent } from '../components/AgentRelay'
import { AuthModal } from '../components/AuthModal'
import CoveLogo from '../components/CoveLogo'
import StrokeText from '../components/StrokeText'
import RevopsPipelineHero, {
  type PipelineNode,
  type QueryPreset,
} from '../components/ui/revops-pipeline-hero'

const HEALTHCARE_SOURCES: PipelineNode[] = [
  {
    id: 'voice-line',
    name: 'Inbound Voice',
    role: 'source',
    status: 'Live 24x7',
    category: 'Patient calls',
    icon: <PhoneCall className="h-5 w-5 text-cove-plum" strokeWidth={2.2} />,
  },
  {
    id: 'opd-ehr',
    name: 'Hospital EHR',
    role: 'source',
    status: 'Synced 1m ago',
    category: 'Patient records',
    icon: <Stethoscope className="h-5 w-5 text-cove-plum" strokeWidth={2.2} />,
  },
  {
    id: 'vitals-triage',
    name: 'Triage Intake',
    role: 'source',
    status: '<15 ms gate',
    category: 'Symptom check',
    icon: <HeartPulse className="h-5 w-5 text-cove-alert" strokeWidth={2.2} />,
  },
  {
    id: 'lab-lis',
    name: 'Diagnostics LIS',
    role: 'source',
    status: 'Live reports',
    category: 'Pathology & MRI',
    icon: <FileText className="h-5 w-5 text-cove-plum" strokeWidth={2.2} />,
  },
  {
    id: 'opd-schedule',
    name: 'OPD Rosters',
    role: 'source',
    status: '7 departments',
    category: 'Doctor slots',
    icon: <Calendar className="h-5 w-5 text-cove-plum" strokeWidth={2.2} />,
  },
]

const HEALTHCARE_DESTINATIONS: PipelineNode[] = [
  {
    id: 'nurse-station',
    name: 'Triage Nurse',
    role: 'destination',
    status: 'Priority alerts',
    category: 'Red-flag handoff',
    icon: <ShieldAlert className="h-5 w-5 text-cove-alert" strokeWidth={2.2} />,
  },
  {
    id: 'whatsapp-prep',
    name: 'WhatsApp Prep',
    role: 'destination',
    status: 'Auto-reminders',
    category: 'Patient prep',
    icon: <MessageSquare className="h-5 w-5 text-cove-success" strokeWidth={2.2} />,
  },
  {
    id: 'opd-queue',
    name: 'OPD Queue',
    role: 'destination',
    status: 'Live tokens',
    category: 'Check-in desk',
    icon: <Activity className="h-5 w-5 text-cove-plum" strokeWidth={2.2} />,
  },
  {
    id: 'billing-tpa',
    name: 'Billing & TPA',
    role: 'destination',
    status: 'Cashless sync',
    category: 'Pre-approvals',
    icon: <Building2 className="h-5 w-5 text-cove-plum" strokeWidth={2.2} />,
  },
]

function PatientBadge({ initials }: { initials: string }) {
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cove-plum/15 font-mono text-[9px] font-semibold text-cove-noir">
      {initials}
    </span>
  )
}

const HEALTHCARE_PRESETS: QueryPreset[] = [
  {
    id: 'cardio-followups',
    label: 'Cardiology follow-ups',
    segments: [
      { text: 'Show ' },
      { text: 'cardiology patients', bold: true },
      { text: ' needing ' },
      { text: 'fasting lipid prep', bold: true },
      { text: ' before tomorrow’s OPD' },
    ],
    activeSourceIds: ['voice-line', 'opd-ehr', 'lab-lis', 'opd-schedule'],
    activeDestinationIds: ['whatsapp-prep', 'opd-queue'],
    contacts: [
      { id: 'p1', name: 'Rohan V.', company: 'Cardiology', lastSeen: '10:30 AM', avatar: <PatientBadge initials="RV" /> },
      { id: 'p2', name: 'Lakshmi N.', company: 'Orthopedics', lastSeen: '02:30 PM', avatar: <PatientBadge initials="LN" /> },
      { id: 'p3', name: 'Fatima S.', company: 'Gynecology', lastSeen: '11:30 AM', avatar: <PatientBadge initials="FS" /> },
      { id: 'p4', name: 'Amitabh J.', company: 'Gastro', lastSeen: '09:30 AM', dimmed: true, avatar: <PatientBadge initials="AJ" /> },
      { id: 'p5', name: 'Meera K.', company: 'Radiology', lastSeen: '04:00 PM', dimmed: true, avatar: <PatientBadge initials="MK" /> },
    ],
  },
  {
    id: 'urgent-triage',
    label: 'Urgent triage handoffs',
    segments: [
      { text: 'Route callers reporting ' },
      { text: 'chest tightness', bold: true },
      { text: ' straight to ' },
      { text: 'triage nurse line', bold: true },
      { text: ' with summary' },
    ],
    activeSourceIds: ['voice-line', 'vitals-triage', 'opd-ehr'],
    activeDestinationIds: ['nurse-station', 'opd-queue'],
    contacts: [
      { id: 'u1', name: 'Anita S.', company: 'Critical', lastSeen: '<1s gate', avatar: <PatientBadge initials="AS" /> },
      { id: 'u2', name: 'Vikram D.', company: 'Urgent', lastSeen: 'Transferred', avatar: <PatientBadge initials="VD" /> },
      { id: 'u3', name: 'Priya R.', company: 'Triage', lastSeen: 'Nurse Priya', avatar: <PatientBadge initials="PR" /> },
      { id: 'u4', name: 'Suresh M.', company: 'ER Desk', lastSeen: 'Claimed', dimmed: true, avatar: <PatientBadge initials="SM" /> },
      { id: 'u5', name: 'Kavita B.', company: 'Ward 3', lastSeen: 'Resolved', dimmed: true, avatar: <PatientBadge initials="KB" /> },
    ],
  },
  {
    id: 'missed-slots',
    label: 'No-show recovery',
    segments: [
      { text: 'Surface ' },
      { text: 'missed morning slots', bold: true },
      { text: ' for automated ' },
      { text: 'WhatsApp rebooking', bold: true },
    ],
    activeSourceIds: ['opd-schedule', 'opd-ehr', 'lab-lis'],
    activeDestinationIds: ['whatsapp-prep', 'billing-tpa', 'opd-queue'],
    contacts: [
      { id: 'm1', name: 'Amitabh J.', company: 'Gastro', lastSeen: 'No-show', avatar: <PatientBadge initials="AJ" /> },
      { id: 'm2', name: 'Ravi K.', company: 'MRI Desk', lastSeen: 'Pre-auth', avatar: <PatientBadge initials="RK" /> },
      { id: 'm3', name: 'Joseph D.', company: 'Billing', lastSeen: 'Refund', avatar: <PatientBadge initials="JD" /> },
      { id: 'm4', name: 'Arjun P.', company: 'OPD', lastSeen: 'Rebooked', dimmed: true, avatar: <PatientBadge initials="AP" /> },
      { id: 'm5', name: 'Neha T.', company: 'Physio', lastSeen: 'Confirmed', dimmed: true, avatar: <PatientBadge initials="NT" /> },
    ],
  },
]

const HOW_STEPS = [
  {
    num: '01',
    title: 'Answer',
    body: 'Cove picks up on the first ring, at any hour, on as many lines as you need.',
  },
  {
    num: '02',
    title: 'Understand',
    body: 'It works out what the patient needs and checks it against your hospital’s rules and schedules.',
  },
  {
    num: '03',
    title: 'Resolve',
    body: 'Routine requests like bookings, changes and directions are completed on the call.',
  },
  {
    num: '04',
    title: 'Hand off',
    body: 'Anything urgent or complex goes to the right person on your team, with a summary attached.',
  },
]

const HANDOFF_DESKS: RelayAgent[] = [
  { id: 'triage', name: 'Triage nurse line', task: 'Urgent symptoms & red-flag escalations', color: '#D9383A' },
  { id: 'billing', name: 'Billing & TPA desk', task: 'Pre-approvals, deposits & invoices', color: '#4C324B' },
  { id: 'diagnostics', name: 'Diagnostics desk', task: 'Lab reports & radiology status', color: '#2E7D5B' },
  { id: 'opd', name: 'OPD front desk', task: 'Speciality changes & walk-in tokens', color: '#8A6C86' },
  { id: 'oncall', name: 'On-call team', task: 'After-hours ward & ICU queries', color: '#1B0B1E' },
]

const HANDOFF_SUMMARIES = [
  {
    id: 'triage',
    title: 'Summary to Triage nurse line',
    caller: 'Anita S.',
    reason: 'Chest pain while booking',
    note: 'Transferred live. Symptoms and history passed on.',
  },
  {
    id: 'billing',
    title: 'Summary to Billing & TPA desk',
    caller: 'Ravi K.',
    reason: 'MRI pre-approval',
    note: 'Callback requested before 5 PM. Policy number noted.',
  },
  {
    id: 'diagnostics',
    title: 'Summary to Diagnostics desk',
    caller: 'Meera J.',
    reason: 'Report not received',
    note: 'Test date and ordering doctor attached.',
  },
]

const LAB_NOTES = [
  {
    id: 'waveform',
    title: 'What makes a phone call feel natural',
    body: 'Latency, interruptions and turn-taking on a real hospital phone line.',
  },
  {
    id: 'handoff-graph',
    title: 'Teaching an agent when to hand off',
    body: 'How Cove decides a call needs a person, and what it passes on.',
  },
  {
    id: 'eval-suite',
    title: 'Testing a voice agent before it ships',
    body: 'Building evals from call scenarios that reflect how patients really ask.',
  },
]

export const LandingPage: React.FC = () => {
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'patient' | 'staff'>('staff')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [selectedDesk, setSelectedDesk] = useState('triage')
  const [showHeaderAuth, setShowHeaderAuth] = useState(false)
  const heroLoginRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = heroLoginRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        // Show sticky header login buttons only after scrolling past the hero's main login buttons
        setShowHeaderAuth(!entry.isIntersecting && entry.boundingClientRect.top < 80)
      },
      { threshold: 0, rootMargin: '-64px 0px 0px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const openAuth = (mode: 'patient' | 'staff') => {
    setAuthMode(mode)
    setAuthModalOpen(true)
    setMobileMenuOpen(false)
  }

  return (
    <div className="min-h-screen bg-cove-ivory text-cove-noir editorial-grain relative selection:bg-cove-sand/60 selection:text-cove-noir">
      {/* 1. Announcement Bar & Sticky Navigation */}
      <div className="border-b border-cove-mauve/25 bg-cove-ivory-dark/70">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-2 flex items-center justify-center text-center">
          <button
            type="button"
            onClick={() => openAuth('staff')}
            className="inline-flex items-center gap-2 font-mono text-[11px] text-cove-plum hover:text-cove-noir transition-colors"
          >
            <Phone className="w-3 h-3 text-cove-plum shrink-0" />
            <span>
              <strong className="font-semibold text-cove-noir">Introducing Cove</strong> — The AI receptionist that answers every call to your hospital, day and night.
            </span>
            <ArrowUpRight className="w-3 h-3 shrink-0" />
          </button>
        </div>
      </div>

      <header className="sticky top-0 z-40 bg-cove-ivory/92 backdrop-blur-md border-b border-cove-mauve/25">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          {/* Left Nav */}
          <nav className="hidden md:flex items-center gap-7 text-[13px] font-normal text-cove-noir/75">
            <a href="#use-cases" className="inline-flex items-center gap-1 hover:text-cove-noir transition-colors">
              Use cases <ChevronDown className="w-3.5 h-3.5 opacity-60" />
            </a>
            <a href="#how-it-works" className="hover:text-cove-noir transition-colors">
              How it works
            </a>
            <a href="#handoffs" className="hover:text-cove-noir transition-colors">
              Handoffs
            </a>
          </nav>

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 -ml-2 rounded-md text-cove-noir hover:bg-cove-ivory-dark"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          {/* Center Cove Logo */}
          <a href="#top" className="focus:outline-none">
            <CoveLogo theme="light" size="sm" showTagline={false} />
          </a>

          {/* Right Nav + Scroll-Revealed Login Actions */}
          <div className="flex items-center gap-5 min-w-[220px] justify-end">
            <div className="hidden md:flex items-center gap-7 text-[13px] font-normal text-cove-noir/75">
              <a href="#lab-notes" className="hover:text-cove-noir transition-colors">
                Lab notes
              </a>
            </div>

            <AnimatePresence>
              {showHeaderAuth && (
                <motion.div
                  key="header-auth-actions"
                  initial={{ opacity: 0, y: -8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.96 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  className="flex items-center gap-3"
                >
                  <button
                    type="button"
                    onClick={() => openAuth('patient')}
                    className="hidden md:inline-flex items-center px-3.5 py-2 rounded-[6px] bg-cove-plum hover:bg-cove-plum-light text-cove-ivory border border-cove-plum text-[13px] font-medium transition-colors"
                  >
                    Patient portal
                  </button>

                  <button
                    type="button"
                    onClick={() => openAuth('staff')}
                    className="bg-[#3A223B] hover:bg-cove-plum text-cove-ivory border border-[#3A223B] px-4 py-2 rounded-[6px] text-[13px] font-medium transition-colors shadow-xs whitespace-nowrap"
                  >
                    Staff / Supervisor Login
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-cove-mauve/25 bg-cove-ivory px-4 py-4 space-y-3 text-sm">
            <a href="#use-cases" onClick={() => setMobileMenuOpen(false)} className="block py-1 text-cove-noir">
              Use cases
            </a>
            <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="block py-1 text-cove-noir">
              How it works
            </a>
            <a href="#handoffs" onClick={() => setMobileMenuOpen(false)} className="block py-1 text-cove-noir">
              Handoffs
            </a>
            <a href="#lab-notes" onClick={() => setMobileMenuOpen(false)} className="block py-1 text-cove-noir">
              Lab notes
            </a>
            <div className="pt-2 border-t border-cove-mauve/25 flex gap-2">
              <button
                type="button"
                onClick={() => openAuth('patient')}
                className="flex-1 py-2 rounded-[6px] bg-cove-plum text-cove-ivory border border-cove-plum text-xs font-medium"
              >
                Patient portal
              </button>
              <button
                type="button"
                onClick={() => openAuth('staff')}
                className="flex-1 py-2 rounded-[6px] bg-cove-plum text-cove-ivory border border-cove-plum text-xs font-medium"
              >
                Staff / Supervisor Login
              </button>
            </div>
          </div>
        )}
      </header>

      {/* 2. Centered Hero with Cove StrokeText + Behind-Hero Healthcare Pipeline */}
      <section
        id="top"
        style={{ minHeight: 'calc(100vh - 96px)' }}
        className="relative border-b border-cove-mauve/25 overflow-hidden flex flex-col justify-center"
      >
        <div
          className="absolute inset-0 editorial-grid-bg pointer-events-none"
          style={{
            maskImage: 'radial-gradient(ellipse 75% 80% at 50% 45%, black 35%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 75% 80% at 50% 45%, black 35%, transparent 100%)',
          }}
        />

        {/* Healthcare Pipeline behind Logo -> Sign in / Patient portal, synced at 0.75x */}
        <div className="hidden lg:flex absolute inset-0 items-stretch justify-center z-0 pointer-events-none">
          <div className="w-full h-full pointer-events-auto">
            <RevopsPipelineHero
              showNavbar={false}
              showPartnerStrip={false}
              showHeaderCopy={false}
              showCenterCard={false}
              syncEntrance={true}
              pipelineHeightClass="h-full min-h-[calc(100svh-96px)]"
              connectLabel="Triage & Verify"
              syncLabel="Route & Sync"
              sources={HEALTHCARE_SOURCES}
              destinations={HEALTHCARE_DESTINATIONS}
              presets={HEALTHCARE_PRESETS}
              defaultPresetId="cardio-followups"
              className="h-full"
            />
          </div>
        </div>

        {/* Soft center ivory halo so hero typography remains crisp over the bridge line */}
        <div
          className="pointer-events-none absolute inset-0 z-[5]"
          style={{
            background:
              'radial-gradient(ellipse 36% 62% at 50% 50%, rgba(250, 244, 236, 0.92) 45%, rgba(250, 244, 236, 0) 100%)',
          }}
        />

        <div className="relative z-10 pointer-events-none max-w-[680px] mx-auto px-4 sm:px-8 py-24 sm:py-32 text-center">
          <div className="flex items-center justify-center gap-4 sm:gap-5 max-w-[460px] mx-auto pointer-events-auto">
            {/* Synced Cove Shelter Crest Logo */}
            <svg
              viewBox="0 0 120 96"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="w-16 h-14 sm:w-20 sm:h-16 shrink-0 cove-logo-sync"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="heroCoveArc" x1="12" y1="78" x2="105" y2="18" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#1B0B1E" />
                  <stop offset="58%" stopColor="#4C324B" />
                  <stop offset="100%" stopColor="#8A6C86" />
                </linearGradient>
                <linearGradient id="heroCoveWave" x1="14" y1="78" x2="112" y2="70" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#1B0B1E" />
                  <stop offset="55%" stopColor="#4C324B" />
                  <stop offset="100%" stopColor="#8A6C86" />
                </linearGradient>
              </defs>
              <path
                d="M12 78C10 42 36 14 68 14C92 14 108 30 112 52C102 36 88 28 70 28C44 28 24 46 18 72L12 78Z"
                fill="url(#heroCoveArc)"
              />
              <path
                d="M12 78C26 56 44 48 64 56C82 64 96 72 114 66C106 82 88 86 70 80C50 74 34 62 14 78H12Z"
                fill="url(#heroCoveWave)"
              />
              <path
                d="M90 36L93 45L102 48L93 51L90 60L87 51L78 48L87 45L90 36Z"
                fill="#4C324B"
                className="cove-sparkle-sync"
              />
            </svg>

            <div className="w-[220px] sm:w-[290px]">
              <StrokeText
                text="Cove"
                strokeColor="#4C324B"
                fillColor="#1B0B1E"
                strokeWidth={1.6}
                drawDuration={1.75}
                fillDelay={0.2}
                stagger={0.095}
                ease="power2.out"
                trigger="mount"
                fillMode="wipe"
                wipeFrom="left"
                fontSize={96}
                fontWeight={800}
                letterSpacing={-3}
                hoverRedraw={true}
              />
            </div>
          </div>

          <p className="font-serif italic text-3xl sm:text-5xl lg:text-[54px] font-normal text-cove-plum mt-2 leading-tight">
            your AI receptionist
          </p>

          <p className="mt-7 max-w-[500px] mx-auto text-base sm:text-[17px] font-light text-cove-noir/75 leading-[1.6]">
            Cove answers every call to your hospital on the first ring, books and reschedules appointments, and hands patients to your staff with the full context.
          </p>

          <div ref={heroLoginRef} className="mt-9 flex flex-wrap items-center justify-center gap-3.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => openAuth('staff')}
              className="bg-[#3A223B] hover:bg-cove-plum text-cove-ivory border border-[#3A223B] px-6 py-3 rounded-[6px] text-[13px] font-medium transition-colors shadow-xs"
            >
              Staff / Supervisor Login
            </button>
            <button
              type="button"
              onClick={() => openAuth('patient')}
              className="bg-cove-plum hover:bg-cove-plum-light text-cove-ivory border border-cove-plum px-6 py-3 rounded-[6px] text-[13px] font-medium transition-colors"
            >
              Patient portal
            </button>
          </div>
        </div>
      </section>

      {/* 3. Use Cases Intro (Deep Plum-Noir Background + Cream Typography) */}
      <section id="use-cases" className="border-b border-cove-noir bg-cove-noir-subtle text-cove-ivory">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-20 sm:py-24">
          <div className="max-w-[660px]">
            <p className="font-mono text-[11px] text-cove-sand tracking-wide">
              Use cases
            </p>
            <h2 className="mt-3 font-display text-3xl sm:text-[44px] font-bold tracking-[-0.025em] text-cove-ivory leading-[1.1]">
              Everything patients call
              <span className="block font-serif italic font-normal text-cove-sand mt-1">
                the front desk about
              </span>
            </h2>
            <p className="mt-5 text-[16px] sm:text-[17px] font-light text-cove-ivory/85 leading-[1.65]">
              Routine requests are completed on the call. Anything urgent or complex goes to the right person on your team, with a summary attached.
            </p>
          </div>
        </div>
      </section>

      {/* 4. "How it works": Four-Step Timeline + Example Conversation Mockup */}
      <section id="how-it-works" className="border-b border-cove-mauve/25">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-20 sm:py-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
            {/* Left: Heading + 4-Step Vertical Timeline */}
            <div className="lg:col-span-5">
              <p className="font-mono text-[11px] text-cove-mauve">
                How a call works
              </p>
              <h2 className="mt-3 font-display text-3xl sm:text-[40px] font-bold tracking-[-0.025em] text-cove-noir leading-[1.12]">
                From first ring to resolved,
                <span className="block font-serif italic font-normal text-cove-plum mt-1">
                  in one conversation
                </span>
              </h2>

              <div className="mt-10 relative pl-7 space-y-8">
                <div className="absolute left-[4px] top-2 bottom-2 w-px bg-cove-mauve/35" />

                {HOW_STEPS.map((s) => (
                  <div key={s.num} className="relative">
                    <span className="absolute -left-[27px] top-1.5 w-[9px] h-[9px] rounded-full bg-cove-plum ring-4 ring-cove-ivory" />
                    <p className="font-mono text-[11px] text-cove-mauve">{s.num}</p>
                    <h3 className="mt-1 font-display text-[18px] font-bold text-cove-noir">
                      {s.title}
                    </h3>
                    <p className="mt-1.5 text-[14px] font-light text-cove-noir/75 leading-[1.6]">
                      {s.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: HTML/CSS Example Call Mockup */}
            <div className="lg:col-span-7">
              <div className="bg-white border border-cove-mauve/25 rounded-[12px] shadow-cove overflow-hidden">
                <div className="px-5 py-3.5 border-b border-cove-mauve/20 flex items-center justify-between font-mono text-[11px] text-cove-mauve">
                  <span>Main line · ArogyaCare Hospital</span>
                  <span>Example call</span>
                </div>

                <div className="p-5 sm:p-6 space-y-4 bg-cove-ivory/40">
                  <p className="text-center font-mono text-[11px] text-cove-mauve">
                    Incoming call · 08:42 AM
                  </p>

                  <div className="max-w-[85%] bg-white border border-cove-mauve/25 rounded-[10px] px-4 py-3 shadow-xs">
                    <p className="font-mono text-[10px] text-cove-mauve">Cove</p>
                    <p className="mt-1 text-[13px] text-cove-noir leading-relaxed">
                      Good morning, ArogyaCare Hospital. How can I help you today?
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-2">
                    <div className="max-w-[85%] bg-cove-noir text-cove-ivory rounded-[10px] px-4 py-3">
                      <p className="font-mono text-[10px] text-cove-sand/80">Patient</p>
                      <p className="mt-1 text-[13px] leading-relaxed">
                        Hi, I need to move my cardiology follow-up on Thursday.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full border border-cove-mauve/30 bg-white font-mono text-[10px] text-cove-plum">
                        Caller verified
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full border border-cove-mauve/30 bg-white font-mono text-[10px] text-cove-plum">
                        Reschedule
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full border border-cove-mauve/30 bg-white font-mono text-[10px] text-cove-plum">
                        Cardiology OPD
                      </span>
                    </div>
                  </div>

                  <div className="max-w-[85%] bg-white border border-cove-mauve/25 rounded-[10px] px-4 py-3 shadow-xs">
                    <p className="font-mono text-[10px] text-cove-mauve">Cove</p>
                    <p className="mt-1 text-[13px] text-cove-noir leading-relaxed">
                      Of course. Dr. Sharma has Friday at 9:15 AM or 2:00 PM. Which would you prefer?
                    </p>
                  </div>

                  <div className="flex justify-end">
                    <div className="max-w-[85%] bg-cove-noir text-cove-ivory rounded-[10px] px-4 py-3">
                      <p className="font-mono text-[10px] text-cove-sand/80">Patient</p>
                      <p className="mt-1 text-[13px] leading-relaxed">
                        Friday morning, please. Can you text me the details?
                      </p>
                    </div>
                  </div>

                  <div className="bg-cove-ivory-dark/80 border border-cove-mauve/25 rounded-[10px] px-4 py-3 flex items-center gap-3">
                    <span className="w-6 h-6 rounded-full bg-cove-plum text-cove-ivory flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <div>
                      <p className="text-[13px] font-medium text-cove-noir">
                        Rescheduled to Fri, 9:15 AM
                      </p>
                      <p className="text-[11px] font-light text-cove-plum">
                        Confirmation sent by SMS &amp; WhatsApp
                      </p>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <div className="max-w-[85%] bg-cove-noir text-cove-ivory rounded-[10px] px-4 py-3">
                      <p className="font-mono text-[10px] text-cove-sand/80">Patient</p>
                      <p className="mt-1 text-[13px] leading-relaxed">
                        One more thing. I’ve had some chest tightness since yesterday.
                      </p>
                    </div>
                  </div>

                  <div className="max-w-[85%] bg-white border border-cove-mauve/25 rounded-[10px] px-4 py-3 shadow-xs">
                    <p className="font-mono text-[10px] text-cove-mauve">Cove</p>
                    <p className="mt-1 text-[13px] text-cove-noir leading-relaxed">
                      Thank you for telling me. I’m connecting you to our triage nurse now, and I’ll pass on what you’ve said.
                    </p>
                  </div>

                  <div className="bg-cove-alert-bg border border-cove-alert/30 rounded-[10px] px-4 py-3 flex items-center gap-3">
                    <span className="w-6 h-6 rounded-full bg-cove-alert text-white flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <div>
                      <p className="text-[13px] font-medium text-cove-noir">
                        Transferred to the triage nurse line
                      </p>
                      <p className="text-[11px] font-light text-cove-plum">
                        Summary of the call attached
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Grounded in Your Hospital's Own Rules + After Hours (Deep Plum-Noir Background + Cream Typography) */}
      <section className="border-b border-cove-noir bg-cove-noir-subtle text-cove-ivory">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-20 sm:py-28 space-y-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
            {/* Left: Rules Adapter UI Mockup */}
            <div className="lg:col-span-7 order-2 lg:order-1">
              <div className="bg-white border border-cove-mauve/25 rounded-[12px] shadow-cove overflow-hidden">
                <div className="px-5 py-3.5 border-b border-cove-mauve/20 flex items-center justify-between font-mono text-[11px] text-cove-mauve">
                  <span>Hospital context</span>
                  <span>Example rules</span>
                </div>

                <div className="p-5 sm:p-6 space-y-4 bg-cove-ivory/40">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] bg-cove-noir text-cove-ivory rounded-[10px] px-4 py-3">
                      <p className="font-mono text-[10px] text-cove-sand/80">Patient</p>
                      <p className="mt-1 text-[13px]">
                        Can I book a cardiology follow-up with any available doctor tomorrow?
                      </p>
                    </div>
                  </div>

                  {/* Rules Table */}
                  <div className="bg-white border border-cove-mauve/25 rounded-[10px] overflow-hidden text-[12px]">
                    <div className="px-4 py-2.5 bg-cove-ivory-dark/70 border-b border-cove-mauve/20 flex items-center justify-between gap-4">
                      <span className="font-mono text-[11px] text-cove-mauve w-32 shrink-0">
                        Booking rules
                      </span>
                      <span className="text-cove-noir font-medium flex-1">
                        Follow-ups stay with the same doctor
                      </span>
                      <Check className="w-3.5 h-3.5 text-cove-plum shrink-0" />
                    </div>
                    <div className="px-4 py-2.5 border-b border-cove-mauve/20 flex items-center justify-between gap-4">
                      <span className="font-mono text-[11px] text-cove-mauve w-32 shrink-0">
                        Departments
                      </span>
                      <span className="text-cove-noir/80 flex-1">
                        Cardiology OPD, Room 204
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                      <span className="font-mono text-[11px] text-cove-mauve w-32 shrink-0">
                        Escalation paths
                      </span>
                      <span className="text-cove-noir/80 flex-1">
                        Chest pain goes straight to the triage nurse line
                      </span>
                    </div>
                  </div>

                  <div className="max-w-[85%] bg-white border border-cove-mauve/25 rounded-[10px] px-4 py-3 shadow-xs">
                    <p className="font-mono text-[10px] text-cove-mauve">Cove</p>
                    <p className="mt-1 text-[13px] text-cove-noir leading-relaxed">
                      Dr. Sharma’s clinic runs Monday to Saturday, so the earliest follow-up is Monday at 11:00 AM. Shall I book it?
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Copy */}
            <div className="lg:col-span-5 order-1 lg:order-2">
              <p className="font-mono text-[11px] text-cove-sand">
                Hospital context
              </p>
              <h2 className="mt-3 font-display text-3xl sm:text-[40px] font-bold tracking-[-0.025em] text-cove-ivory leading-[1.12]">
                Grounded in your hospital’s own rules
              </h2>
              <p className="mt-5 text-[16px] font-light text-cove-ivory/85 leading-[1.65]">
                Departments, doctors’ schedules, booking policies and escalation paths shape every answer, so patients hear what your staff would tell them.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => openAuth('staff')}
                  className="bg-cove-noir hover:bg-cove-noir-subtle text-cove-ivory border border-cove-sand/40 px-5 py-2.5 rounded-[6px] text-[13px] font-medium transition-colors shadow-xs"
                >
                  Staff / Supervisor Login
                </button>
                <button
                  type="button"
                  onClick={() => openAuth('patient')}
                  className="bg-cove-ivory hover:bg-cove-sand text-cove-noir border border-cove-ivory px-5 py-2.5 rounded-[6px] text-[13px] font-medium transition-colors"
                >
                  Patient portal
                </button>
              </div>
            </div>
          </div>

          {/* After Hours Band */}
          <div className="pt-8 border-t border-cove-ivory/20">
            <div className="max-w-[580px]">
              <p className="font-mono text-[11px] text-cove-sand">
                After hours
              </p>
              <h2 className="mt-3 font-display text-3xl sm:text-[42px] font-bold tracking-[-0.025em] text-cove-ivory leading-[1.1]">
                The front desk closes at night.
                <span className="block font-serif italic font-normal text-cove-sand mt-1">
                  Cove doesn’t.
                </span>
              </h2>
              <p className="mt-4 text-[16px] font-light text-cove-ivory/85 leading-[1.65]">
                Patients don’t only call between nine and five. Cove answers every line at every hour, and still hands anything urgent to your on-call team.
              </p>
            </div>

            <div className="mt-8 bg-white border border-cove-mauve/25 rounded-[12px] shadow-cove p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                { window: '00:00 – 06:00', status: 'On-call triage & night queries', count: '14 calls' },
                { window: '06:00 – 09:00', status: 'Fasting lab prep & early OPD', count: '42 calls' },
                { window: '09:00 – 18:00', status: 'Peak OPD booking & overflow', count: '218 calls' },
                { window: '18:00 – 24:00', status: 'Report status & next-day prep', count: '38 calls' },
              ].map((slot) => (
                <div key={slot.window} className="p-3.5 rounded-[8px] bg-cove-ivory/70 border border-cove-mauve/20">
                  <p className="font-mono text-[11px] text-cove-mauve">{slot.window}</p>
                  <p className="mt-1.5 text-[13px] font-medium text-cove-noir">{slot.status}</p>
                  <p className="mt-1 font-mono text-[11px] text-cove-plum">{slot.count}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. Handoffs: React Bits <AgentRelay /> + Summary Cards */}
      <section id="handoffs" className="border-b border-cove-mauve/25">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-20 sm:py-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
            {/* Left Copy */}
            <div className="lg:col-span-5">
              <p className="font-mono text-[11px] text-cove-mauve">Handoffs</p>
              <h2 className="mt-3 font-display text-3xl sm:text-[42px] font-bold tracking-[-0.025em] text-cove-noir leading-[1.1]">
                Knows when to say
                <span className="block font-serif italic font-normal text-cove-plum mt-1">
                  “let me get someone for you”
                </span>
              </h2>
              <p className="mt-5 text-[16px] font-light text-cove-noir/75 leading-[1.65]">
                Cove hands the call to your staff along with a summary of the conversation, so the patient doesn’t have to repeat themselves. Select a desk to preview how calls route.
              </p>

              <ul className="mt-6 space-y-2.5 text-[14px] text-cove-noir/85">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-cove-plum mt-0.5 shrink-0" />
                  <span>Urgent symptoms go straight to your triage team</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-cove-plum mt-0.5 shrink-0" />
                  <span>Billing, reports and referrals reach the desk that owns them</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-cove-plum mt-0.5 shrink-0" />
                  <span>Every handoff lands with the structured call summary attached</span>
                </li>
              </ul>
            </div>

            {/* Right: React Bits AgentRelay + 3 Summary Cards */}
            <div className="lg:col-span-7">
              <div className="bg-white border border-cove-mauve/25 rounded-[12px] shadow-cove p-5 sm:p-6 space-y-5 bg-cove-ivory/35">
                <div className="bg-white border border-cove-mauve/20 rounded-[10px] p-5 sm:p-6 flex justify-center overflow-x-auto">
                  <AgentRelay
                    agents={HANDOFF_DESKS}
                    value={selectedDesk}
                    onChange={(id) => setSelectedDesk(id)}
                    label="Cove"
                    width={460}
                    spacing={10}
                    duration={680}
                  />
                </div>

                {/* 3 Summary Cards */}
                {HANDOFF_SUMMARIES.map((card) => {
                  const isActive = selectedDesk === card.id
                  return (
                    <div
                      key={card.title}
                      className={`rounded-[10px] p-4 border transition-all ${
                        isActive
                          ? 'bg-cove-sand/20 border-cove-plum/45 shadow-xs'
                          : 'bg-white border-cove-mauve/25'
                      }`}
                    >
                      <p className="font-mono text-[11px] text-cove-mauve">{card.title}</p>
                      <div className="mt-2.5 grid grid-cols-12 gap-3 text-[12px]">
                        <div className="col-span-3">
                          <p className="font-mono text-[10px] text-cove-mauve">Caller</p>
                          <p className="mt-0.5 font-medium text-cove-noir">{card.caller}</p>
                        </div>
                        <div className="col-span-4">
                          <p className="font-mono text-[10px] text-cove-mauve">Reason</p>
                          <p className="mt-0.5 text-cove-noir/85">{card.reason}</p>
                        </div>
                        <div className="col-span-5">
                          <p className="font-mono text-[10px] text-cove-mauve">Note</p>
                          <p className="mt-0.5 font-light text-cove-noir/75">{card.note}</p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Three Blog / Resource Cards (Deep Plum-Noir Background + Cream Headings) */}
      <section id="lab-notes" className="border-b border-cove-noir bg-cove-noir-subtle text-cove-ivory">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-20 sm:py-28">
          <p className="font-mono text-[11px] text-cove-sand">Lab notes</p>
          <h2 className="mt-3 font-display text-3xl sm:text-[40px] font-bold tracking-[-0.025em] text-cove-ivory">
            Writing from the lab
          </h2>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
            {LAB_NOTES.map((note) => (
              <article key={note.id} className="bg-white border border-cove-mauve/25 rounded-[12px] shadow-cove overflow-hidden flex flex-col">
                <div className="h-44 editorial-dot-bg border-b border-cove-mauve/20 flex items-center justify-center p-6">
                  {note.id === 'waveform' && (
                    <div className="flex items-center gap-1.5 h-16" aria-hidden="true">
                      {[28, 48, 34, 62, 42, 74, 52, 68, 38, 56, 30, 44].map((h, idx) => (
                        <span
                          key={idx}
                          className="w-1.5 rounded-full bg-cove-plum"
                          style={{ height: `${h}%` }}
                        />
                      ))}
                    </div>
                  )}

                  {note.id === 'handoff-graph' && (
                    <svg viewBox="0 0 220 90" className="w-48 h-24" aria-hidden="true">
                      <line x1="20" y1="45" x2="95" y2="45" stroke="#8A6C86" strokeWidth="1.5" strokeDasharray="4 4" />
                      <path d="M 118 45 C 145 45, 155 20, 195 20" fill="none" stroke="#2E7D5B" strokeWidth="1.5" strokeDasharray="4 4" />
                      <path d="M 118 45 C 145 45, 155 70, 195 70" fill="none" stroke="#D9383A" strokeWidth="1.5" />
                      <circle cx="20" cy="45" r="7" fill="#FAF4EC" stroke="#2E7D5B" strokeWidth="1.5" />
                      <rect x="95" y="32" width="26" height="26" rx="6" fill="#1B0B1E" />
                      <circle cx="195" cy="20" r="7" fill="#FAF4EC" stroke="#2E7D5B" strokeWidth="1.5" />
                      <circle cx="195" cy="70" r="7" fill="#FAF4EC" stroke="#D9383A" strokeWidth="1.5" />
                    </svg>
                  )}

                  {note.id === 'eval-suite' && (
                    <div className="w-52 bg-white border border-cove-mauve/30 rounded-[8px] p-3.5 space-y-2 shadow-xs" aria-hidden="true">
                      {[
                        { ok: true, w: 'w-28' },
                        { ok: true, w: 'w-24' },
                        { ok: false, w: 'w-26' },
                        { ok: true, w: 'w-20' },
                      ].map((item, idx) => (
                        <div key={idx} className="flex items-center gap-2.5">
                          <span className={`font-mono text-[10px] ${item.ok ? 'text-cove-success' : 'text-cove-alert'}`}>
                            {item.ok ? '✓' : '×'}
                          </span>
                          <span className={`h-1.5 rounded-full bg-cove-mauve/25 ${item.w}`} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-5 sm:p-6 flex-1 flex flex-col">
                  <p className="font-mono text-[11px] text-cove-mauve">Lab note · In progress</p>
                  <h3 className="mt-2 font-display text-[17px] font-bold text-cove-noir leading-snug">
                    {note.title}
                  </h3>
                  <p className="mt-2 text-[13px] font-light text-cove-noir/75 leading-relaxed">
                    {note.body}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 8. Closing Call to Action & Footer (Cream Background) */}
      <section className="border-b border-cove-mauve/25 bg-cove-ivory-dark/60">
        <div className="max-w-[900px] mx-auto px-4 sm:px-8 py-20 sm:py-24 text-center">
          <p className="font-mono text-[11px] text-cove-mauve">Get started</p>
          <h2 className="mt-3 font-display text-3xl sm:text-[46px] font-bold tracking-[-0.025em] text-cove-noir leading-[1.08]">
            Ready when your lines are
            <span className="block font-serif italic font-normal text-cove-plum mt-1">
              try Cove live
            </span>
          </h2>
          <p className="mt-4 max-w-[480px] mx-auto text-[15px] font-light text-cove-noir/75 leading-relaxed">
            Speak directly with the patient voice receptionist or sign in to test live workflows.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={() => openAuth('staff')}
              className="bg-[#3A223B] hover:bg-cove-plum text-cove-ivory border border-[#3A223B] px-6 py-3 rounded-[6px] text-[13px] font-medium transition-colors shadow-xs"
            >
              Staff / Supervisor Login
            </button>
            <button
              type="button"
              onClick={() => openAuth('patient')}
              className="bg-cove-plum hover:bg-cove-plum-light text-cove-ivory border border-cove-plum px-6 py-3 rounded-[6px] text-[13px] font-medium transition-colors"
            >
              Patient portal
            </button>
          </div>
        </div>
      </section>

      <footer className="max-w-[1200px] mx-auto px-4 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-[12px] text-cove-plum">
        <CoveLogo theme="light" size="sm" showTagline={false} />

        <div className="flex items-center gap-6 font-mono text-[11px] text-cove-mauve">
          <a href="#use-cases" className="hover:text-cove-noir transition-colors">Use cases</a>
          <a href="#how-it-works" className="hover:text-cove-noir transition-colors">How it works</a>
          <a href="#handoffs" className="hover:text-cove-noir transition-colors">Handoffs</a>
          <a href="#lab-notes" className="hover:text-cove-noir transition-colors">Lab notes</a>
        </div>

        <p className="font-mono text-[11px] text-cove-mauve">
          Safety gate active · Zero diagnosis policy
        </p>
      </footer>

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  )
}
