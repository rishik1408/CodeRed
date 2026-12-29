from __future__ import annotations

from backend import gemini_live
from backend.db import init_db
from backend.orchestrator import JourneyState, orchestrator
from backend.safety import evaluate_safety


def test_safety_detects_natural_urgent_and_human_phrases() -> None:
    s1 = evaluate_safety("I am feeling very dizzy and can't keep water down since morning")
    assert s1.action == "ESCALATE_URGENT"
    assert s1.should_escalate is True

    s2 = evaluate_safety("Please escalate this and get me a nurse right away")
    assert s2.action == "ESCALATE_HUMAN_REQUEST"
    assert s2.should_escalate is True


def test_live_tool_honors_ai_severity_when_utterance_is_paraphrased() -> None:
    init_db()
    j = orchestrator.create_journey(channel="voice", language="en")
    jid = j["journey_id"]

    # Paraphrased summary that does not match regexes directly, but AI flagged URGENT
    out = gemini_live._execute_live_tool_sync(
        jid,
        "check_safety_and_escalate",
        {
            "utterance": "Caller says something feels off after their procedure yesterday",
            "severity": "URGENT",
            "reason": "Potential post-procedure complication reported by caller.",
        },
    )
    assert out["tool_result"]["ok"] is True
    assert out["tool_result"]["action"] == "ESCALATE_URGENT"
    assert out["escalation"] is not None
    assert out["escalation"]["urgency"] == "URGENT"
    updated = orchestrator.get_journey(jid)
    assert updated["current_state"] == JourneyState.ESCALATED_TO_HUMAN.value
