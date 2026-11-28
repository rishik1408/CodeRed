import React, { useState, useEffect } from 'react'
import {
  Users,
  Activity,
  AlertTriangle,
  Clock,
  TrendingUp,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  MessageCircle,
  PhoneCall,
  Search,
  Filter,
  Eye,
  Check,
  Zap,
} from 'lucide-react'
import { api, type Escalation, type KpiData, type HospitalOverview } from '../lib/api'

interface SupervisorAnalyticsViewProps {
  onSelectJourney?: (journeyKey: string) => void
}

export default function SupervisorAnalyticsView({ onSelectJourney }: SupervisorAnalyticsViewProps) {
  const [escalations, setEscalations] = useState<Escalation[]>([])
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null)
  const [hospital, setHospital] = useState<HospitalOverview | null>(null)
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'CRITICAL' | 'OPEN'>('ALL')
  const [resolvedIds, setResolvedIds] = useState<string[]>([])

  useEffect(() => {
    // Load live backend data if available, fallback gracefully
    Promise.all([
      api<{ escalations: Escalation[] }>('/api/escalations').catch(() => null),
      api<Record<string, unknown>>('/api/analytics').catch(() => null),
      api<HospitalOverview>('/api/hospital/overview').catch(() => null),
    ]).then(([eData, aData, hData]) => {
      if (eData?.escalations) setEscalations(eData.escalations)
      if (aData) setAnalytics(aData)
      if (hData) setHospital(hData)
    })
  }, [])

  const sampleCalls = [
    {
      id: 'JRN-2026-0911',
      caller: 'Rahul Verma',
      phone: '+91 98199 •••••',
      state: 'ESCALATED_TO_HUMAN',
      channel: 'Emergency Bridge',
      lang: 'en-IN',
      latency: 185,
      urgency: 'CRITICAL',
      key: 'journey_c',
    },
    {
      id: 'JRN-2026-0419',
      caller: 'Karan Malhotra',
      phone: '+91 98111 •••••',
      state: 'CONFIRMATION_AND_PREP',
      channel: 'Voice + WhatsApp',
      lang: 'en-IN',
      latency: 342,
      urgency: 'STANDARD',
      key: 'journey_a',
    },
    {
      id: 'JRN-2026-0382',
      caller: 'Sunita Sharma',
      phone: '+91 98765 •••••',
      state: 'CONFIRMATION_AND_PREP',
      channel: 'Voice + WhatsApp',
      lang: 'hi-IN (Hinglish)',
      latency: 295,
      urgency: 'STANDARD',
      key: 'journey_b',
    },
  ]

  const sampleBottlenecks = [
    { department: 'Cardiology OPD', waitMin: 42, queue: 14, doctors: 2, status: 'HIGH LOAD' },
    { department: 'Orthopedics & Joint Care', waitMin: 18, queue: 6, doctors: 3, status: 'OPTIMAL' },
    { department: 'Pediatrics & Neonatal', waitMin: 25, queue: 9, doctors: 2, status: 'MODERATE' },
    { department: 'General Medicine', waitMin: 12, queue: 4, doctors: 4, status: 'OPTIMAL' },
  ]

  const sampleNoShowWatch = [
    {
      id: 'APT-1082',
      patient: 'Vikram Joshi',
      department: 'Cardiology',
      time: 'Tomorrow, 2:30 PM',
      riskScore: 0.78,
      status: 'Outreach Sent',
    },
    {
      id: 'APT-1094',
      patient: 'Ananya Deshmukh',
      department: 'Orthopedics',
      time: 'Friday, 11:00 AM',
      riskScore: 0.64,
      status: 'Pending Confirmation',
    },
    {
      id: 'APT-1102',
      patient: 'Harish Mehta',
      department: 'Neurology',
      time: 'Friday, 4:15 PM',
      riskScore: 0.52,
      status: 'WhatsApp Verified',
    },
  ]

  const handleResolveEscalation = (id: string) => {
    setResolvedIds((prev) => [...prev, id])
    api(`/api/escalations/${id}/action`, {
      method: 'POST',
      body: JSON.stringify({ action: 'resolve', staff_name: 'Triage Nurse Kavya', notes: 'Resolved on console' }),
    }).catch(() => {})
  }

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* KPI Cards Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Active Live Calls', val: '3 Channels', icon: PhoneCall, color: 'text-cove-noir' },
          { label: 'Today Total Journeys', val: '142', icon: Users, color: 'text-cove-noir' },
          { label: 'Mean Turn Latency', val: '274ms', icon: Clock, color: 'text-cove-success' },
          { label: 'Latency Ceiling', val: '< 800ms', icon: Zap, color: 'text-cove-plum' },
          { label: 'Open Escalations', val: '1 Critical', icon: AlertTriangle, color: 'text-cove-alert' },
          { label: 'No-Show Recovery', val: '91.4%', icon: TrendingUp, color: 'text-cove-success' },
        ].map((kpi, idx) => (
          <div key={idx} className="cove-card p-4 space-y-1">
            <div className="flex items-center justify-between text-cove-mauve">
              <span className="cove-kicker">{kpi.label}</span>
              <kpi.icon size={13} />
            </div>
            <p className={`text-xl font-serif font-bold ${kpi.color}`}>{kpi.val}</p>
          </div>
        ))}
      </div>

      {/* Main Grid: Live Calls Queue + Human Escalation Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Live Calls Monitor (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="cove-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <div className="flex items-center gap-2">
                <Activity size={16} className="text-cove-plum" />
                <span className="cove-kicker">Live Call Roster &amp; Active Journeys</span>
              </div>
              <span className="text-[11px] font-mono text-cove-mauve">
                3 CONCURRENT INBOUND CHANNELS
              </span>
            </div>

            <div className="space-y-2.5">
              {sampleCalls.map((c) => (
                <div
                  key={c.id}
                  className={`p-3.5 rounded-xl border transition-all flex items-center justify-between gap-4 ${
                    c.urgency === 'CRITICAL'
                      ? 'bg-cove-alert/10 border-cove-alert/50 shadow-alert-glow'
                      : 'bg-cove-ivory/60 border-cove-mauve/20 hover:border-cove-plum'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-serif font-semibold text-cove-noir text-sm">{c.caller}</span>
                      <span className="font-mono text-[11px] text-cove-mauve">{c.phone}</span>
                      {c.urgency === 'CRITICAL' && (
                        <span className="badge-cove-urgent text-[10px]">CRITICAL</span>
                      )}
                    </div>
                    <p className="text-[11px] text-cove-plum/80 font-mono">
                      State: <strong>{c.state}</strong> &bull; {c.channel} &bull; {c.lang}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono text-xs">
                      <span className={c.latency <= 800 ? 'text-cove-success font-medium' : 'text-cove-alert'}>
                        {c.latency}ms
                      </span>
                    </div>

                    <button
                      onClick={() => onSelectJourney && onSelectJourney(c.key)}
                      className="btn-cove-ghost !py-1 !px-2.5 text-xs"
                      title="Inspect Journey on Operations Console"
                    >
                      <Eye size={12} /> Inspect
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Department Queue Bottlenecks Table */}
          <div className="cove-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <span className="cove-kicker">Department Queue Bottlenecks</span>
              <span className="text-[11px] font-mono text-cove-mauve">LIVE OPD METRICS</span>
            </div>

            <div className="space-y-2">
              {sampleBottlenecks.map((b) => (
                <div
                  key={b.department}
                  className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-serif font-semibold text-cove-noir">{b.department}</p>
                    <p className="text-[11px] text-cove-mauve font-mono">
                      {b.doctors} doctors active &bull; Queue depth: {b.queue} patients
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-semibold text-cove-noir">
                      {b.waitMin} min avg wait
                    </span>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                        b.status === 'HIGH LOAD'
                          ? 'badge-cove-urgent'
                          : b.status === 'MODERATE'
                          ? 'badge-cove-warning'
                          : 'badge-cove-success'
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Human Escalation Queue & Predictive No-Show Watch (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Human Escalation Queue */}
          <div className="cove-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <div className="flex items-center gap-2">
                <AlertTriangle size={16} className="text-cove-alert" />
                <span className="cove-kicker">Human Triage Escalation Queue</span>
              </div>
              <span className="badge-cove-urgent text-[10px]">1 UNRESOLVED</span>
            </div>

            {/* Escalation Item Card */}
            <div className="p-4 rounded-xl border border-cove-alert/50 bg-cove-alert-bg space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="badge-cove-urgent text-[10px] font-bold">
                    CRITICAL &bull; CARDIAC DISTRESS
                  </span>
                  <p className="font-serif font-semibold text-cove-noir text-sm mt-1">
                    Rahul Verma (UHID: AROG-3419)
                  </p>
                  <p className="text-xs text-cove-plum mt-0.5 leading-snug">
                    &ldquo;Sudden heavy tightness in chest spreading down left arm with cold sweat&rdquo;
                  </p>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-white/70 border border-cove-alert/30 text-[11px] text-cove-plum space-y-0.5 font-mono">
                <p>
                  Target: <strong>Triage Nurse Kavya / ER Bay 01</strong>
                </p>
                <p>
                  Safety Gate Latency: <strong>42ms (Sub-1s limit)</strong>
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => onSelectJourney && onSelectJourney('journey_c')}
                  className="btn-cove-plum flex-1 justify-center !py-1.5 text-xs"
                >
                  Inspect Handoff Packet
                </button>
                <button
                  onClick={() => handleResolveEscalation('ESC-0911')}
                  className="btn-cove-sand !py-1.5 text-xs"
                >
                  <Check size={12} /> Resolve
                </button>
              </div>
            </div>
          </div>

          {/* Predictive No-Show Risk Table */}
          <div className="cove-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <div className="flex items-center gap-2">
                <Calendar size={16} className="text-cove-plum" />
                <span className="cove-kicker">Predictive No-Show Watchlist</span>
              </div>
              <span className="text-[10px] font-mono text-cove-mauve">ML RISK MODEL</span>
            </div>

            <div className="space-y-2">
              {sampleNoShowWatch.map((n) => (
                <div
                  key={n.id}
                  className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-medium text-cove-noir">{n.patient}</p>
                    <p className="text-[11px] text-cove-mauve">
                      {n.department} &bull; {n.time}
                    </p>
                  </div>

                  <div className="text-right">
                    <span className="badge-cove-warning text-[10px]">
                      {Math.round(n.riskScore * 100)}% RISK
                    </span>
                    <p className="text-[10px] text-cove-plum font-mono mt-0.5">{n.status}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
