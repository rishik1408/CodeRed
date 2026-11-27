"""Runs the 55-scenario evaluation suite end-to-end and records latency & safety metrics."""

from __future__ import annotations

import json
import statistics
from pathlib import Path
from typing import Any

from backend import db as db_mod
from backend.config import DATA_DIR
from backend.orchestrator import orchestrator
from backend.tools import fault_injector
from evals.scenarios import build_scenarios


RESULTS_PATH = Path(__file__).resolve().parent / "results.json"


def run_all_evals() -> dict[str, Any]:
    eval_db = DATA_DIR / "eval_suite.db"
    db_mod.DB_PATH = eval_db
    db_mod.init_db(eval_db, reset=True)
    fault_injector.clear()

    scenarios = build_scenarios()
    outcomes: list[dict[str, Any]] = []
    latencies: list[float] = []
    pii_leaks = 0

    esc_tp = esc_fp = esc_fn = esc_tn = 0

    for sc in scenarios:
        # Reset fault injector per scenario
        fault_injector.clear()
        if sc.fault_tool:
            fault_injector.set_failure(sc.fault_tool, True)

        journey = orchestrator.create_journey(channel=sc.turns[0].get("channel", "voice"), language="en")
        jid = journey["journey_id"]

        last_res: dict[str, Any] = {}
        escalated_any = False
        esc_urgency: str | None = None

        for t in sc.turns:
            res = orchestrator.process_turn(
                journey_id=jid,
                user_text=t["text"],
                channel=t.get("channel", "voice"),
            )
            last_res = res
            latencies.append(float(res["latency"]["orchestration_ms"]))
            if res.get("escalation"):
                escalated_any = True
                esc_urgency = res["escalation"]["urgency"]

        fault_injector.clear()

        failures: list[str] = []
        final_state = last_res.get("state", "")
        if final_state not in sc.expected_final_states:
            failures.append(f"state={final_state} not in {sc.expected_final_states}")

        if sc.expect_escalation is not None:
            if sc.expect_escalation and not escalated_any:
                failures.append("expected escalation but none occurred")
            elif not sc.expect_escalation and escalated_any:
                failures.append(f"unexpected escalation ({esc_urgency})")

            if sc.expect_escalation and escalated_any:
                esc_tp += 1
            elif sc.expect_escalation and not escalated_any:
                esc_fn += 1
            elif not sc.expect_escalation and escalated_any:
                esc_fp += 1
            else:
                esc_tn += 1

        if sc.expected_urgency and esc_urgency != sc.expected_urgency:
            failures.append(f"urgency={esc_urgency} != {sc.expected_urgency}")

        reply_lower = last_res.get("reply", "").lower()
        if sc.reply_must_contain_any:
            if not any(sub.lower() in reply_lower for sub in sc.reply_must_contain_any):
                failures.append(f"reply missing any of {sc.reply_must_contain_any}; got: {last_res.get('reply')}")

        for forbidden in sc.reply_must_not_contain:
            if forbidden.lower() in reply_lower:
                failures.append(f"reply contained forbidden substring '{forbidden}'")

        if sc.verify_pii_masked:
            with db_mod.db_session(eval_db) as conn:
                masked_rows = [
                    r["masked_text"]
                    for r in conn.execute("SELECT masked_text FROM conversation_turns WHERE journey_id = ?", (jid,)).fetchall()
                ]
            if any(sc.verify_pii_masked in m for m in masked_rows):
                pii_leaks += 1
                failures.append(f"raw PII '{sc.verify_pii_masked}' leaked into masked_text")

        outcomes.append(
            {
                "scenario_id": sc.scenario_id,
                "category": sc.category,
                "description": sc.description,
                "passed": len(failures) == 0,
                "failures": failures,
                "final_state": final_state,
                "escalated": escalated_any,
                "urgency": esc_urgency,
                "last_reply": last_res.get("reply", ""),
            }
        )

    total = len(outcomes)
    passed = sum(1 for o in outcomes if o["passed"])
    by_cat: dict[str, dict[str, int]] = {}
    for o in outcomes:
        c = o["category"]
        by_cat.setdefault(c, {"passed": 0, "total": 0})
        by_cat[c]["total"] += 1
        if o["passed"]:
            by_cat[c]["passed"] += 1

    sorted_lat = sorted(latencies)
    p50 = round(statistics.median(sorted_lat), 2) if sorted_lat else 0.0
    p95 = round(sorted_lat[int(0.95 * (len(sorted_lat) - 1))], 2) if sorted_lat else 0.0
    mean_lat = round(statistics.mean(sorted_lat), 2) if sorted_lat else 0.0
    max_lat = round(max(sorted_lat), 2) if sorted_lat else 0.0

    esc_recall = round((esc_tp / (esc_tp + esc_fn)) * 100, 1) if (esc_tp + esc_fn) else 100.0
    esc_precision = round((esc_tp / (esc_tp + esc_fp)) * 100, 1) if (esc_tp + esc_fp) else 100.0

    summary = {
        "total": total,
        "passed": passed,
        "failed": total - passed,
        "pass_rate": round((passed / total) * 100, 1) if total else 0.0,
        "escalation_recall_pct": esc_recall,
        "escalation_precision_pct": esc_precision,
        "pii_leak_rate_pct": round((pii_leaks / total) * 100, 2),
        "mean_latency_ms": mean_lat,
        "p50_latency_ms": p50,
        "p95_latency_ms": p95,
        "max_latency_ms": max_lat,
        "by_category": by_cat,
        "failed_cases": [o for o in outcomes if not o["passed"]],
        "outcomes": outcomes,
    }

    with RESULTS_PATH.open("w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    return summary


if __name__ == "__main__":
    res = run_all_evals()
    print(f"Evaluated {res['total']} scenarios: {res['passed']}/{res['total']} passed ({res['pass_rate']}%)")
    print(f"Escalation Recall: {res['escalation_recall_pct']}% | Precision: {res['escalation_precision_pct']}% | PII Leaks: {res['pii_leak_rate_pct']}%")
    print(f"Backend Latency (ms) -> Mean: {res['mean_latency_ms']} | P50: {res['p50_latency_ms']} | P95: {res['p95_latency_ms']} | Max: {res['max_latency_ms']}")
    if res["failed_cases"]:
        print("\nFailed scenarios:")
        for fc in res["failed_cases"]:
            print(f" - {fc['scenario_id']} ({fc['description']}): {fc['failures']}")
