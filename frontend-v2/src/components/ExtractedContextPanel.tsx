import React, { useState } from 'react'
import {
  UserCheck,
  CalendarCheck,
  BookOpen,
  Terminal,
  Clock,
  MapPin,
  Stethoscope,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import type { CoveJourneyData } from '../data/coveJourneys'

interface ExtractedContextPanelProps {
  journey: CoveJourneyData
}

export default function ExtractedContextPanel({ journey }: ExtractedContextPanelProps) {
  const { patient, appointment, groundedKnowledge, toolAudits } = journey
  const [showAudit, setShowAudit] = useState(false)

  return (
    <div className="space-y-3.5 lg:h-full lg:min-h-0 lg:overflow-y-auto pr-0.5">
      {/* 1. Patient Profile Card */}
      <div className="cove-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <UserCheck size={18} className="text-cove-plum" />
            <h3 className="font-display font-semibold text-base text-cove-noir">Patient Record</h3>
          </div>

          <div className="flex items-center gap-2">
            <span className="badge-cove-neutral font-mono text-[11px]">
              {patient.uhid}
            </span>
            {patient.isNewPatient ? (
              <span className="badge-cove-warning text-[11px]">New Patient</span>
            ) : (
              <span className="badge-cove-success text-[11px]">Verified</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15">
            <span className="text-[11px] font-mono text-cove-mauve block mb-0.5">Name</span>
            <span className="font-display font-semibold text-cove-noir text-sm">{patient.fullName}</span>
          </div>

          <div className="p-3 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15">
            <span className="text-[11px] font-mono text-cove-mauve block mb-0.5">Phone</span>
            <span className="font-mono text-cove-noir text-[13px]">{patient.phoneMasked}</span>
          </div>

          <div className="p-3 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15">
            <span className="text-[11px] font-mono text-cove-mauve block mb-0.5">DOB</span>
            <span className="font-mono text-cove-noir text-[13px]">{patient.dob}</span>
          </div>

          <div className="p-3 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15">
            <span className="text-[11px] font-mono text-cove-mauve block mb-0.5">Coverage</span>
            <span className="font-medium text-[13px] text-cove-noir">
              {patient.insuranceVerified ? 'TPA Verified' : 'Self-Pay'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Appointment & Slot Card */}
      <div className="cove-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CalendarCheck size={18} className="text-cove-plum" />
            <h3 className="font-display font-semibold text-base text-cove-noir">Appointment &amp; Queue</h3>
          </div>

          <span
            className={`text-xs font-medium px-3 py-0.5 rounded-full ${
              appointment.slotStatus === 'ESCALATED'
                ? 'badge-cove-urgent'
                : appointment.slotStatus === 'RESCHEDULED'
                ? 'badge-cove-warning'
                : 'badge-cove-success'
            }`}
          >
            {appointment.slotStatus}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15 space-y-1">
            <div className="flex items-center gap-1.5 text-cove-mauve text-[11px] font-mono">
              <Stethoscope size={13} className="text-cove-plum" />
              <span>Specialist</span>
            </div>
            <p className="font-display font-semibold text-cove-noir text-sm">{appointment.doctorName}</p>
            <p className="text-xs text-cove-mauve">{appointment.department}</p>
          </div>

          <div className="p-3.5 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15 space-y-1">
            <div className="flex items-center gap-1.5 text-cove-mauve text-[11px] font-mono">
              <MapPin size={13} className="text-cove-plum" />
              <span>Location</span>
            </div>
            <p className="font-medium text-cove-noir text-[13px]">{appointment.room}</p>
            <p className="text-xs text-cove-mauve">
              Queue: <strong className="text-cove-noir">{appointment.currentQueueLength} waiting</strong>
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15 space-y-1">
            <div className="flex items-center gap-1.5 text-cove-mauve text-[11px] font-mono">
              <Clock size={13} className="text-cove-plum" />
              <span>Time</span>
            </div>
            <p className="font-display font-semibold text-cove-noir text-sm">{appointment.dateTime}</p>
            <p className="text-xs text-cove-success font-medium">Synced with EHR</p>
          </div>
        </div>

        {appointment.prepRequired && (
          <div className="p-3.5 rounded-xl bg-cove-sand/25 border border-cove-sand/70 text-[13px] text-cove-noir leading-relaxed">
            <strong className="text-cove-plum font-semibold">Prep Note: </strong>
            {appointment.prepRequired}
          </div>
        )}
      </div>

      {/* 3. Grounded Hospital Guidance */}
      {groundedKnowledge.length > 0 && (
        <div className="cove-card p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <BookOpen size={18} className="text-cove-plum" />
            <h3 className="font-display font-semibold text-base text-cove-noir">Hospital Policies &amp; Guidance</h3>
          </div>

          <div className="space-y-2.5">
            {groundedKnowledge.map((item, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-semibold text-cove-plum text-[13px]">
                    {item.sourceDocument}
                  </span>
                  <span className="badge-cove-success text-[11px]">
                    {Math.round(item.similarityScore * 100)}% Match
                  </span>
                </div>

                <p className="text-[13px] text-cove-noir/85 leading-relaxed pl-3 border-l-2 border-cove-plum/50">
                  {item.citedText}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Collapsible System Actions Log (tucked cleanly out of the way by default) */}
      <div className="cove-card px-5 py-3.5">
        <button
          onClick={() => setShowAudit(!showAudit)}
          className="w-full flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <Terminal size={14} className="text-cove-plum" />
            <span className="font-display font-semibold text-xs text-cove-noir">
              System Activity
            </span>
            <span className="text-[11px] font-mono text-cove-mauve">
              ({toolAudits.length})
            </span>
          </div>
          {showAudit ? (
            <ChevronUp size={14} className="text-cove-mauve" />
          ) : (
            <ChevronDown size={14} className="text-cove-mauve" />
          )}
        </button>

        {showAudit && (
          <div className="mt-3 pt-3 border-t border-cove-mauve/15 space-y-2 max-h-44 overflow-y-auto pr-1">
            {toolAudits.map((ta) => (
              <div
                key={ta.id}
                className="p-2.5 rounded-xl bg-cove-ivory/65 border border-cove-mauve/15 flex items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <span className="font-mono font-semibold text-cove-noir text-[11px] block">
                    {ta.toolName}
                  </span>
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
        )}
      </div>
    </div>
  )
}
