"""Persistent patient-journey finite state machine with audited transitions."""

from __future__ import annotations

from enum import Enum
from backend.db import db_session, utc_now_iso
from backend.tools import log_audit


class JourneyState(str, Enum):
    CALL_STARTED = "CALL_STARTED"
    INTENT_CLASSIFIED = "INTENT_CLASSIFIED"
    VERIFICATION_OR_REGISTRATION = "VERIFICATION_OR_REGISTRATION"
    PRE_VISIT_INTAKE = "PRE_VISIT_INTAKE"
    APPOINTMENT_ORCHESTRATION = "APPOINTMENT_ORCHESTRATION"
    CONFIRMATION_AND_PREP = "CONFIRMATION_AND_PREP"
    IN_HOSPITAL_COORDINATION = "IN_HOSPITAL_COORDINATION"
    POST_VISIT_FOLLOWUP = "POST_VISIT_FOLLOWUP"
    ESCALATED_TO_HUMAN = "ESCALATED_TO_HUMAN"
    COMPLETED = "COMPLETED"


# Ordered workflow stages shown in the Supervisor State Machine tracker
WORKFLOW_STAGES: list[JourneyState] = [
    JourneyState.CALL_STARTED,
    JourneyState.INTENT_CLASSIFIED,
    JourneyState.VERIFICATION_OR_REGISTRATION,
    JourneyState.PRE_VISIT_INTAKE,
    JourneyState.APPOINTMENT_ORCHESTRATION,
    JourneyState.CONFIRMATION_AND_PREP,
    JourneyState.IN_HOSPITAL_COORDINATION,
    JourneyState.POST_VISIT_FOLLOWUP,
    JourneyState.COMPLETED,
]

ALLOWED_TRANSITIONS: dict[JourneyState, set[JourneyState]] = {
    JourneyState.CALL_STARTED: {
        JourneyState.INTENT_CLASSIFIED,
        JourneyState.VERIFICATION_OR_REGISTRATION,
        JourneyState.IN_HOSPITAL_COORDINATION,
        JourneyState.POST_VISIT_FOLLOWUP,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.INTENT_CLASSIFIED: {
        JourneyState.VERIFICATION_OR_REGISTRATION,
        JourneyState.PRE_VISIT_INTAKE,
        JourneyState.APPOINTMENT_ORCHESTRATION,
        JourneyState.CONFIRMATION_AND_PREP,
        JourneyState.IN_HOSPITAL_COORDINATION,
        JourneyState.POST_VISIT_FOLLOWUP,
        JourneyState.COMPLETED,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.VERIFICATION_OR_REGISTRATION: {
        JourneyState.PRE_VISIT_INTAKE,
        JourneyState.APPOINTMENT_ORCHESTRATION,
        JourneyState.CONFIRMATION_AND_PREP,
        JourneyState.IN_HOSPITAL_COORDINATION,
        JourneyState.POST_VISIT_FOLLOWUP,
        JourneyState.COMPLETED,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.PRE_VISIT_INTAKE: {
        JourneyState.APPOINTMENT_ORCHESTRATION,
        JourneyState.CONFIRMATION_AND_PREP,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.APPOINTMENT_ORCHESTRATION: {
        JourneyState.CONFIRMATION_AND_PREP,
        JourneyState.VERIFICATION_OR_REGISTRATION,
        JourneyState.PRE_VISIT_INTAKE,
        JourneyState.COMPLETED,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.CONFIRMATION_AND_PREP: {
        JourneyState.IN_HOSPITAL_COORDINATION,
        JourneyState.APPOINTMENT_ORCHESTRATION,
        JourneyState.POST_VISIT_FOLLOWUP,
        JourneyState.COMPLETED,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.IN_HOSPITAL_COORDINATION: {
        JourneyState.POST_VISIT_FOLLOWUP,
        JourneyState.CONFIRMATION_AND_PREP,
        JourneyState.COMPLETED,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.POST_VISIT_FOLLOWUP: {
        JourneyState.APPOINTMENT_ORCHESTRATION,
        JourneyState.CONFIRMATION_AND_PREP,
        JourneyState.COMPLETED,
        JourneyState.ESCALATED_TO_HUMAN,
    },
    JourneyState.ESCALATED_TO_HUMAN: {
        JourneyState.INTENT_CLASSIFIED,
        JourneyState.COMPLETED,
    },
    JourneyState.COMPLETED: {
        JourneyState.INTENT_CLASSIFIED,
        JourneyState.APPOINTMENT_ORCHESTRATION,
        JourneyState.CONFIRMATION_AND_PREP,
        JourneyState.IN_HOSPITAL_COORDINATION,
        JourneyState.POST_VISIT_FOLLOWUP,
        JourneyState.ESCALATED_TO_HUMAN,
    },
}


def transition_state(
    journey_id: str,
    from_state: str,
    to_state: JourneyState,
    reason: str = "",
) -> JourneyState:
    """Validate and persist a state transition, recording it in the audit trail."""
    current = JourneyState(from_state)
    if current == to_state:
        return current

    # Safety override: ESCALATED_TO_HUMAN is always permitted from any state
    if to_state != JourneyState.ESCALATED_TO_HUMAN and to_state not in ALLOWED_TRANSITIONS.get(current, set()):
        # Allow safe return to INTENT_CLASSIFIED on topic switch if needed, else keep valid path
        if to_state != JourneyState.INTENT_CLASSIFIED:
            return current

    with db_session() as conn:
        new_status = "ESCALATED" if to_state == JourneyState.ESCALATED_TO_HUMAN else "ACTIVE"
        if to_state == JourneyState.COMPLETED:
            new_status = "COMPLETED"
        conn.execute(
            "UPDATE journeys SET current_state = ?, status = ?, updated_at = ? WHERE journey_id = ?",
            (to_state.value, new_status, utc_now_iso(), journey_id),
        )

    log_audit(
        journey_id=journey_id,
        event_type="STATE_TRANSITION",
        actor="state_machine",
        severity="WARNING" if to_state == JourneyState.ESCALATED_TO_HUMAN else "INFO",
        details={"from": current.value, "to": to_state.value, "reason": reason},
    )
    return to_state
