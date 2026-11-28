import React from 'react'
import {
  UserCheck,
  CalendarCheck,
  BookOpen,
  Terminal,
  ShieldCheck,
  Clock,
  ExternalLink,
  MapPin,
  Stethoscope,
  Sparkles,
} from 'lucide-react'
import type { CoveJourneyData } from '../data/coveJourneys'

interface ExtractedContextPanelProps {
  journey: CoveJourneyData
}

export default function ExtractedContextPanel({ journey }: ExtractedContextPanelProps) {
  const { patient, appointment, groundedKnowledge, toolAudits } = journey

  return (
    <div className="space-y-4">
      {/* 1. Verified Patient Record Card */}
      <div className="cove-card p-5 space-y-3">
        <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/20">
          <div className="flex items-center gap-2">
            <UserCheck size={16} className="text-cove-plum" />
            <span className="cove-kicker">Verified Patient Record</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="badge-cove-neutral">
              UHID: {patient.uhid}
            </span>
            {patient.isNewPatient ? (
              <span className="badge-cove-warning">NEW REGISTRATION</span>
            ) : (
              <span className="badge-cove-success">RETURNING PATIENT</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-2.5 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15">
            <span className="text-[10px] font-mono text-cove-mauve block">FULL NAME</span>
            <span className="font-serif font-semibold text-cove-noir text-sm">{patient.fullName}</span>
          </div>

          <div className="p-2.5 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15">
            <span className="text-[10px] font-mono text-cove-mauve block">PRIMARY CONTACT</span>
            <span className="font-mono text-cove-noir text-xs">{patient.phoneMasked}</span>
          </div>

          <div className="p-2.5 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15">
            <span className="text-[10px] font-mono text-cove-mauve block">DATE OF BIRTH</span>
            <span className="font-mono text-cove-noir text-xs">{patient.dob}</span>
          </div>

          <div className="p-2.5 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15">
            <span className="text-[10px] font-mono text-cove-mauve block">INSURANCE STATUS</span>
            <span className="font-medium text-xs text-cove-noir">
              {patient.insuranceVerified ? 'Verified Active (TPA)' : 'Self-Pay / Not Linked'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Slot & Department Availability Card */}
      <div className="cove-card p-5 space-y-3">
        <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/20">
          <div className="flex items-center gap-2">
            <CalendarCheck size={16} className="text-cove-plum" />
            <span className="cove-kicker">Department &amp; Slot Availability</span>
          </div>

          <span
            className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md ${
              appointment.slotStatus === 'ESCALATED'
                ? 'badge-cove-urgent'
                : appointment.slotStatus === 'RESCHEDULED'
                ? 'badge-cove-warning'
                : 'badge-cove-success'
            }`}
          >
            SLOT {appointment.slotStatus}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 space-y-1">
            <div className="flex items-center gap-1.5 text-cove-plum">
              <Stethoscope size={13} />
              <span className="text-[10px] font-mono uppercase text-cove-mauve">ASSIGNED SPECIALIST</span>
            </div>
            <p className="font-serif font-semibold text-cove-noir text-sm">{appointment.doctorName}</p>
            <p className="text-[11px] text-cove-mauve">{appointment.department}</p>
          </div>

          <div className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 space-y-1">
            <div className="flex items-center gap-1.5 text-cove-plum">
              <MapPin size={13} />
              <span className="text-[10px] font-mono uppercase text-cove-mauve">LOCATION &amp; OPD ROOM</span>
            </div>
            <p className="font-medium text-cove-noir text-xs">{appointment.room}</p>
            <p className="text-[11px] font-mono text-cove-mauve">
              Current Queue: <strong className="text-cove-noir">{appointment.currentQueueLength} patients</strong>
            </p>
          </div>

          <div className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 space-y-1">
            <div className="flex items-center gap-1.5 text-cove-plum">
              <Clock size={13} />
              <span className="text-[10px] font-mono uppercase text-cove-mauve">SCHEDULED TIME</span>
            </div>
            <p className="font-serif font-semibold text-cove-noir text-sm">{appointment.dateTime}</p>
            <p className="text-[11px] text-cove-success font-medium">Synced with Hospital EHR</p>
          </div>
        </div>

        {appointment.prepRequired && (
          <div className="p-3 rounded-xl bg-cove-sand/20 border border-cove-sand text-xs text-cove-noir">
            <strong className="text-cove-plum font-semibold">Pre-Visit Guidance: </strong>
            {appointment.prepRequired}
          </div>
        )}
      </div>

      {/* 3. Grounded Hospital Policy / Prep References Card */}
      <div className="cove-card p-5 space-y-3">
        <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/20">
          <div className="flex items-center gap-2">
            <BookOpen size={16} className="text-cove-plum" />
            <span className="cove-kicker">Grounded Hospital Policies &amp; RAG Citations</span>
          </div>

          <span className="text-[10px] font-mono text-cove-mauve">
            ZERO HALLUCINATION PROTOCOL
          </span>
        </div>

        <div className="space-y-2.5">
          {groundedKnowledge.map((item, idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl bg-cove-ivory/80 border border-cove-mauve/20 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-serif font-semibold text-cove-plum text-xs">
                  {item.sourceDocument}
                </span>
                <span className="badge-cove-success text-[10px]">
                  {Math.round(item.similarityScore * 100)}% SIMILARITY
                </span>
              </div>

              <p className="text-xs text-cove-noir/90 leading-relaxed font-sans pl-2 border-l-2 border-cove-plum">
                &ldquo;{item.citedText}&rdquo;
              </p>

              <div className="flex items-center gap-1 text-[10px] font-mono text-cove-mauve pt-0.5">
                <span>Queried intent: {item.query}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Real-Time Tool Actions & Audit Log */}
      <div className="cove-card p-5 space-y-3">
        <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/20">
          <div className="flex items-center gap-2">
            <Terminal size={16} className="text-cove-plum" />
            <span className="cove-kicker">Real-Time Tool Execution Audit</span>
          </div>

          <span className="text-[10px] font-mono text-cove-mauve">
            {toolAudits.length} ACTIONS LOGGED
          </span>
        </div>

        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {toolAudits.map((ta) => (
            <div
              key={ta.id}
              className="p-2.5 rounded-xl bg-cove-ivory/50 border border-cove-mauve/15 flex items-start justify-between gap-3 text-xs"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-cove-noir text-xs">
                    {ta.toolName}
                  </span>
                  <span
                    className={`text-[9px] font-mono px-1.5 py-0.2 rounded uppercase ${
                      ta.type === 'deterministic'
                        ? 'bg-cove-plum/10 text-cove-plum font-semibold'
                        : 'bg-cove-sand/40 text-cove-noir'
                    }`}
                  >
                    {ta.type === 'deterministic' ? 'Deterministic Gate' : 'AI-Assisted'}
                  </span>
                </div>
                <p className="text-[11px] text-cove-plum/80 leading-snug truncate">
                  {ta.payloadSummary}
                </p>
              </div>

              <div className="text-right font-mono text-[10px] flex-shrink-0 text-cove-mauve">
                <span className="font-semibold text-cove-noir block">{ta.latencyMs}ms</span>
                <span>{ta.timestamp}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
