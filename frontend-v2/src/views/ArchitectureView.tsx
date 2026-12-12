import React, { useEffect, useState } from 'react'
import { Layers, ShieldCheck, Clock, Database, Cpu, Lock, Network } from 'lucide-react'
import { api } from '../lib/api'

interface ConfigData {
  hospital_name?: string
  assistant_name?: string
  emergency_helpline?: string
  latency_budget_ms?: Record<string, number>
  workflow_stages?: string[]
  kb_entry_count?: number
  llm_mode?: string
  ai_boundary?: {
    component: string
    mode: string
    human_oversight: string
  }[]
}

export default function ArchitectureView() {
  const [config, setConfig] = useState<ConfigData | null>(null)

  useEffect(() => {
    api<ConfigData>('/api/config')
      .then(setConfig)
      .catch(() => {})
  }, [])

  return (
    <div className="space-y-6 animate-fade-in">
      {/* System Highlights Banner */}
      <div className="card p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="live-dot" />
            <p className="section-label">Enterprise Architecture</p>
          </div>
          <h2 className="text-xl font-serif font-semibold text-white mt-1">
            {config?.hospital_name || 'ArogyaCare'} — Orchestration &amp; AI Safety Boundary
          </h2>
          <p className="text-xs text-white/50 mt-1">
            Mode: <span className="text-coral font-mono">{config?.llm_mode || 'Gemini Hybrid + Guardrails'}</span> ·{' '}
            Emergency Helpline: <span className="font-mono text-white/80">{config?.emergency_helpline || '108'}</span> ·{' '}
            Verified KB Entries: <span className="font-mono text-white/80">{config?.kb_entry_count || 12}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 bg-surface-3 border border-border px-3.5 py-2 rounded-2xl">
          <Lock size={15} className="text-coral" />
          <div className="text-right">
            <span className="text-[10px] font-mono text-white/40 block">ZERO DIAGNOSIS POLICY</span>
            <span className="text-xs font-semibold text-white">Strict Boundary Active</span>
          </div>
        </div>
      </div>

      {/* SVG System Architecture Diagram matching original visual */}
      <div className="card p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Network size={16} className="text-dot-blue" />
            <h3 className="text-base font-serif font-semibold text-white">Full-Stack Dataflow Diagram</h3>
          </div>
          <span className="text-xs font-mono text-white/40">WebSocket + REST + RAG</span>
        </div>

        <div className="overflow-x-auto">
          <svg viewBox="0 0 920 330" className="w-full min-w-[760px] h-auto">
            {/* Background container */}
            <rect x="0" y="0" width="920" height="330" rx="16" fill="#141414" stroke="#252525" strokeWidth="1" />

            {/* Channels Layer */}
            <g>
              <rect x="25" y="25" width="130" height="42" rx="10" fill="#1c1c1c" stroke="#333" strokeWidth="1" />
              <text x="90" y="51" textAnchor="middle" fill="#fff" fontSize="11" fontFamily="Bricolage Grotesque" fontWeight="600">
                Voice (WebSpeech)
              </text>

              <rect x="175" y="25" width="130" height="42" rx="10" fill="#1c1c1c" stroke="#333" strokeWidth="1" />
              <text x="240" y="51" textAnchor="middle" fill="#5DBF8F" fontSize="11" fontFamily="Bricolage Grotesque" fontWeight="600">
                WhatsApp API
              </text>

              <rect x="325" y="25" width="130" height="42" rx="10" fill="#1c1c1c" stroke="#333" strokeWidth="1" />
              <text x="390" y="51" textAnchor="middle" fill="#4A90E2" fontSize="11" fontFamily="Bricolage Grotesque" fontWeight="600">
                Supervisor WS
              </text>
            </g>

            {/* Core Orchestrator Card */}
            <rect x="25" y="105" width="430" height="64" rx="12" fill="#192338" stroke="#4A90E2" strokeWidth="1.5" />
            <text x="240" y="133" textAnchor="middle" fill="#fff" fontSize="13" fontFamily="Bricolage Grotesque" fontWeight="700">
              Patient-Journey Orchestrator
            </text>
            <text x="240" y="153" textAnchor="middle" fill="rgba(255,255,255,0.55)" fontSize="10" fontFamily="Bricolage Grotesque" fontWeight="500">
              Intent Classifier · 10-State FSM · RAG Pipeline · 409 Fallback
            </text>

            {/* Global Safety Interrupt Gate */}
            <rect x="490" y="105" width="180" height="64" rx="32" fill="#381010" stroke="#E8422C" strokeWidth="2" />
            <text x="580" y="133" textAnchor="middle" fill="#fff" fontSize="12" fontFamily="Bricolage Grotesque" fontWeight="600">
              Safety Gate (&lt;1s)
            </text>
            <text x="580" y="151" textAnchor="middle" fill="#E8422C" fontSize="9" fontFamily="Bricolage Grotesque" fontWeight="500">
              Chest Pain / Bleeding / Traps
            </text>

            {/* Human Supervisor Console */}
            <rect x="705" y="105" width="185" height="64" rx="12" fill="#1c1c1c" stroke="#333" strokeWidth="1" />
            <text x="797" y="133" textAnchor="middle" fill="#fff" fontSize="12" fontFamily="Bricolage Grotesque" fontWeight="600">
              Supervisor Center
            </text>
            <text x="797" y="151" textAnchor="middle" fill="rgba(255,255,255,0.45)" fontSize="9" fontFamily="Bricolage Grotesque" fontWeight="500">
              Live Interims · Claim / Resolve
            </text>

            {/* Tool Execution Layer */}
            <g>
              {[
                { name: 'verify_identity', label: 'Verify UHID' },
                { name: 'search_slots', label: 'Search Slots' },
                { name: 'book_slot', label: 'Slot Lock' },
                { name: 'query_knowledge', label: 'Hybrid RAG' },
              ].map((tool, idx) => (
                <g key={tool.name}>
                  <rect
                    x={25 + idx * 110}
                    y="205"
                    width="100"
                    height="40"
                    rx="8"
                    fill="#181818"
                    stroke="#2e2e2e"
                    strokeWidth="1"
                  />
                  <text
                    x={75 + idx * 110}
                    y="230"
                    textAnchor="middle"
                    fill="rgba(255,255,255,0.7)"
                    fontSize="10"
                    fontFamily="Bricolage Grotesque"
                    fontWeight="500"
                  >
                    {tool.label}
                  </text>
                </g>
              ))}
            </g>

            {/* Persistence & Audit Layer */}
            <rect x="25" y="275" width="865" height="40" rx="8" fill="#1c1c1c" stroke="#2c2c2c" strokeWidth="1" />
            <text x="457" y="300" textAnchor="middle" fill="rgba(255,255,255,0.65)" fontSize="11" fontFamily="Bricolage Grotesque" fontWeight="500">
              PostgreSQL / SQLite ACID Storage · Immutable Audit Logs · PII Masked Data Layer
            </text>

            {/* Connecting Arrows */}
            <g stroke="rgba(255,255,255,0.18)" strokeWidth="1.2" strokeDasharray="4 3">
              <line x1="90" y1="67" x2="160" y2="105" />
              <line x1="240" y1="67" x2="240" y2="105" />
              <line x1="390" y1="67" x2="320" y2="105" />
              <line x1="455" y1="137" x2="490" y2="137" stroke="#E8422C" strokeWidth="1.5" />
              <line x1="670" y1="137" x2="705" y2="137" />
              <line x1="240" y1="169" x2="240" y2="205" />
              <line x1="240" y1="245" x2="240" y2="275" />
            </g>
          </svg>
        </div>
      </div>

      {/* AI Boundary & Human Oversight Matrix */}
      <div className="card p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-dot-green" />
            <h3 className="text-base font-serif font-semibold text-white">AI Boundary &amp; Human Oversight Rules</h3>
          </div>
          <span className="text-xs font-mono text-dot-green">DETERMINISTIC GATES</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-white/40 font-mono">
                <th className="py-2.5 px-3 uppercase">Component</th>
                <th className="py-2.5 px-3 uppercase">Operating Mode</th>
                <th className="py-2.5 px-3 uppercase">Mandatory Human Oversight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 font-sans">
              {(config?.ai_boundary || []).map((row, idx) => (
                <tr key={idx} className="hover:bg-surface-3/50 transition-colors">
                  <td className="py-3 px-3 font-medium text-white/90">{row.component}</td>
                  <td className="py-3 px-3 font-mono text-coral/90">{row.mode}</td>
                  <td className="py-3 px-3 text-white/60 leading-relaxed">{row.human_oversight}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Latency Budget Breakdown Table */}
      {config?.latency_budget_ms && (
        <div className="card p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <Clock size={16} className="text-amber-400" />
              <h3 className="text-base font-serif font-semibold text-white">
                Turn Latency Budget (&lt; 800ms Target)
              </h3>
            </div>
            <span className="text-xs font-mono text-dot-green">HARD CEILING</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {Object.entries(config.latency_budget_ms).map(([k, v]) => (
              <div key={k} className="kpi-card">
                <span className="section-label truncate">{k.replace(/_/g, ' ')}</span>
                <p className="text-xl font-serif font-semibold text-white mt-1">{v}ms</p>
                <div className="w-full bg-surface-4 h-1 rounded-full mt-2 overflow-hidden">
                  <div
                    className="bg-coral h-full rounded-full"
                    style={{ width: `${Math.min(100, (v / 800) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
