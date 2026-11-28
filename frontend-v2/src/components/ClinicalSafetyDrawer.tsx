import React, { useState } from 'react'
import {
  ShieldAlert,
  AlertTriangle,
  PhoneCall,
  UserCheck,
  CheckCircle2,
  X,
  Clock,
  FileText,
  Ambulance,
  HeartPulse,
} from 'lucide-react'
import type { EscalationPacket, PatientRecord } from '../data/coveJourneys'

interface ClinicalSafetyDrawerProps {
  isOpen: boolean
  onClose: () => void
  escalation: EscalationPacket
  patient: PatientRecord
  callerPhoneMasked: string
  onCompleteTransfer: (notes: string) => void
}

export default function ClinicalSafetyDrawer({
  isOpen,
  onClose,
  escalation,
  patient,
  callerPhoneMasked,
  onCompleteTransfer,
}: ClinicalSafetyDrawerProps) {
  const [nurseNotes, setNurseNotes] = useState('')
  const [isTransferring, setIsTransferring] = useState(false)
  const [transferSuccess, setTransferSuccess] = useState(false)

  if (!isOpen) return null

  const handleTransfer = () => {
    setIsTransferring(true)
    setTimeout(() => {
      setIsTransferring(false)
      setTransferSuccess(true)
      onCompleteTransfer(nurseNotes || 'Emergency clinical triage handoff executed with ER on-call team.')
    }, 800)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-cove-noir/80 backdrop-blur-md p-4 animate-fade-in">
      <div className="cove-card w-full max-w-2xl border-2 border-cove-alert/60 shadow-alert-glow overflow-hidden">
        {/* Urgent Header Banner */}
        <div className="bg-cove-alert text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center animate-pulse">
              <HeartPulse size={22} className="text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono tracking-wider uppercase font-bold bg-white text-cove-alert px-2 py-0.5 rounded">
                  {escalation.urgency} PRIORITY
                </span>
                <span className="text-xs font-mono opacity-90">
                  SUB-1S SAFETY GATE TRIGGERED ({escalation.detectionLatencyMs}ms)
                </span>
              </div>
              <h2 className="text-lg font-serif font-semibold mt-0.5">
                Clinical Safety Interrupt &bull; Urgent Staff Handoff
              </h2>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 bg-white">
          {/* Safety Notice (Zero Medical Diagnosis) */}
          <div className="p-3.5 rounded-xl bg-cove-alert-bg border border-cove-alert/30 text-xs text-cove-noir space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-cove-alert">
              <ShieldAlert size={14} />
              <span>ZERO DIAGNOSIS BOUNDARY POLICY: AI SPEECH HALTED</span>
            </div>
            <p className="text-[11px] leading-relaxed text-cove-plum">
              The AI receptionist has immediately frozen standard intake and speech synthesis. A priority
              two-way clinical voice bridge has been reserved. All red-flag triggers require immediate licensed
              nurse or emergency doctor handoff.
            </p>
          </div>

          {/* Trigger Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {/* Left: Matched Symptom Phrase */}
            <div className="p-3.5 rounded-xl bg-cove-ivory border border-cove-mauve/20 space-y-1.5">
              <span className="cove-kicker block">DETECTED RED-FLAG PHRASE</span>
              <p className="font-serif italic font-medium text-cove-alert text-xs leading-relaxed">
                &ldquo;{escalation.triggerPhrase}&rdquo;
              </p>
              <div className="pt-1 flex items-center gap-2 text-[10px] font-mono text-cove-mauve">
                <span>Category: {escalation.triggerCategory}</span>
              </div>
            </div>

            {/* Right: Patient & Triage Assignment */}
            <div className="p-3.5 rounded-xl bg-cove-ivory border border-cove-mauve/20 space-y-1.5">
              <span className="cove-kicker block">PATIENT &amp; TRIAGE ASSIGNMENT</span>
              <p className="font-medium text-cove-noir">
                {patient.fullName}{' '}
                <span className="font-mono text-cove-mauve">({patient.uhid})</span>
              </p>
              <p className="text-[11px] text-cove-plum font-mono">
                Caller Phone: {callerPhoneMasked}
              </p>
              <p className="text-[11px] text-cove-success font-medium">
                Target Desk: {escalation.assignedTo}
              </p>
            </div>
          </div>

          {/* Clinical Staff Handover Packet Notes */}
          <div className="space-y-2">
            <label className="cove-kicker block">
              Clinical Disposition Notes &amp; Transfer Audit
            </label>
            <textarea
              value={nurseNotes}
              onChange={(e) => setNurseNotes(e.target.value)}
              placeholder="e.g., Triage Nurse Kavya taking over call; patient seated, emergency response protocol 108 initiated..."
              rows={3}
              className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl p-3 text-xs text-cove-noir placeholder-cove-mauve/60 focus:outline-none focus:border-cove-plum resize-none leading-relaxed"
            />
          </div>

          {/* Action Footer */}
          <div className="pt-3 border-t border-cove-mauve/20 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-mono text-cove-mauve">
              <Clock size={13} />
              <span>Safety Gate Latency: <strong>{escalation.detectionLatencyMs}ms</strong></span>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                onClick={onClose}
                className="btn-cove-ghost flex-1 sm:flex-none justify-center"
              >
                Dismiss Alert
              </button>

              <button
                disabled={isTransferring || transferSuccess}
                onClick={handleTransfer}
                className="btn-cove-danger flex-1 sm:flex-none justify-center py-2.5 px-5 font-semibold text-xs"
              >
                {isTransferring ? (
                  <span className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin" />
                    Executing Voice Transfer...
                  </span>
                ) : transferSuccess ? (
                  <span className="flex items-center gap-2">
                    <CheckCircle2 size={14} />
                    Transfer Complete
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Ambulance size={14} />
                    Complete Warm Transfer to Triage Nurse
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
