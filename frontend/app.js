/* ArogyaCare Front-Desk AI — Client Voice Streaming, WhatsApp Companion, and Supervisor Dashboard */

const state = {
  journeyId: null,
  selectedSupJourneyId: null,
  voiceWs: null,
  supWs: null,
  isMicActive: false,
  isSpeaking: false,
  interruptedPending: false,
  recognition: null,
  audioCtx: null,
  analyser: null,
  micStream: null,
  animFrame: null,
  ttsQueue: [],
  workflowStages: [],
  config: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wsUrl(path) {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}${path}`;
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

/* ---------------- Tabs & Initialization ---------------- */

function setupTabs() {
  $$(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      $$(".nav-tab").forEach((b) => b.classList.remove("active"));
      $$(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`#tab-${btn.dataset.tab}`).classList.add("active");

      if (btn.dataset.tab === "supervisor") refreshSupervisor();
      if (btn.dataset.tab === "analytics") refreshAnalytics();
    });
  });
}

async function initApp() {
  setupTabs();
  state.config = await api("/api/config");
  state.workflowStages = state.config.workflow_stages || [];
  renderArchitectureTab();
  await loadDemos();
  connectSupervisorWs();
  await startNewVoiceJourney();
  await refreshSupervisor();
  await refreshAnalytics();
  bindControls();
  drawIdleWaveform();
}

function bindControls() {
  $("#newCallBtn").addEventListener("click", () => startNewVoiceJourney());
  $("#micToggleBtn").addEventListener("click", toggleMic);
  $("#bargeInBtn").addEventListener("click", () => triggerBargeIn(true));

  $("#voiceTextForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = $("#voiceTextInput");
    const txt = inp.value.trim();
    if (!txt) return;
    inp.value = "";
    if (state.isSpeaking) triggerBargeIn(true);
    await sendTurn(txt, "voice");
  });

  $("#waTextForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = $("#waTextInput");
    const txt = inp.value.trim();
    if (!txt) return;
    inp.value = "";
    await sendTurn(txt, "whatsapp");
  });

  $("#outreachBtn").addEventListener("click", triggerProactiveOutreach);
  $("#refreshSupBtn").addEventListener("click", refreshSupervisor);

  $$(".fault-chk").forEach((chk) => {
    chk.addEventListener("change", async () => {
      await api("/api/system/fault-injection", {
        method: "POST",
        body: JSON.stringify({ tool_name: chk.dataset.tool, enabled: chk.checked }),
      });
    });
  });
}

/* ---------------- Voice Journey & WebSocket Streaming ---------------- */

async function startNewVoiceJourney(patientId = null) {
  stopSpeaking();
  const lang = $("#langSelect").value;
  const j = await api("/api/journeys", {
    method: "POST",
    body: JSON.stringify({ channel: "voice", language: lang, patient_id: patientId }),
  });
  state.journeyId = j.journey_id;
  state.selectedSupJourneyId = j.journey_id;
  $("#activeJourneyId").textContent = j.journey_id;
  $("#activeStateBadge").textContent = j.current_state;
  $("#voiceTranscript").innerHTML = "";
  $("#whatsappFeed").innerHTML =
    `<div class="wa-bubble assistant"><strong>WhatsApp Companion Ready</strong><br/>Synced with Voice Journey <span class="mono">${j.journey_id}</span>. Booking confirmations and prep instructions will appear here.</div>`;

  appendTranscript(
    "assistant",
    "Namaste! I'm Asha at the ArogyaCare front desk. Speak using your mic or type below — in English, Hindi, or Hinglish.",
    { state: j.current_state, channel: "voice" }
  );

  connectVoiceWs(j.journey_id);
  refreshSupervisor();
}

function connectVoiceWs(journeyId) {
  if (state.voiceWs) {
    try { state.voiceWs.close(); } catch {}
  }
  const ws = new WebSocket(wsUrl(`/ws/voice/${journeyId}`));
  state.voiceWs = ws;

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "turn_status") {
      setTurnBadge(msg.payload.status);
    } else if (msg.type === "tts_chunk") {
      if ($("#ttsEnabledChk").checked) {
        enqueueTts(msg.payload.chunk, msg.payload.language);
      }
    } else if (msg.type === "turn_complete") {
      handleTurnResponse(msg.payload);
    }
  };
}

function setTurnBadge(mode) {
  const el = $("#turnStateBadge");
  el.className = `turn-pill ${mode}`;
  el.textContent = mode.toUpperCase();
}

async function sendTurn(text, channel = "voice") {
  if (!state.journeyId) await startNewVoiceJourney();
  const wasInterrupted = state.interruptedPending;
  state.interruptedPending = false;

  if (channel === "whatsapp") {
    appendWhatsApp("patient", text);
  } else {
    appendTranscript("patient", text, { channel, interrupted: wasInterrupted });
  }

  setTurnBadge("thinking");
  const lang = $("#langSelect").value;

  if (channel === "voice" && state.voiceWs && state.voiceWs.readyState === WebSocket.OPEN) {
    state.voiceWs.send(
      JSON.stringify({
        type: "turn",
        text,
        channel,
        language: lang,
        interrupted_previous: wasInterrupted,
      })
    );
  } else {
    const res = await api(`/api/journeys/${state.journeyId}/turn`, {
      method: "POST",
      body: JSON.stringify({
        text,
        channel,
        language: lang,
        interrupted_previous: wasInterrupted,
      }),
    });
    handleTurnResponse(res);
    if (channel === "voice" && $("#ttsEnabledChk").checked) {
      enqueueTts(res.reply, res.language);
    }
  }
}

function handleTurnResponse(res) {
  $("#activeStateBadge").textContent = res.state;
  const ms = res.latency?.orchestration_ms ?? 0;
  $("#latencyBadge").textContent = `${ms} ms / 800 ms`;

  const isEsc = Boolean(res.escalation);
  if (res.channel === "whatsapp") {
    appendWhatsApp("assistant", res.reply);
  } else {
    appendTranscript(isEsc ? "escalation" : "assistant", res.reply, {
      state: res.state,
      language: res.language,
      tools: (res.tool_calls || []).map((t) => t.tool),
      citations: (res.citations || []).map((c) => c.kb_id),
      ms,
    });
  }

  // Sync any WhatsApp notifications generated during voice tools into the companion phone!
  for (const tc of res.tool_calls || []) {
    if (tc.tool === "send_patient_notification" && tc.result?.ok) {
      appendWhatsApp("assistant", tc.result.body);
    }
  }

  if (!state.isSpeaking) {
    setTurnBadge(state.isMicActive ? "listening" : "idle");
  }
}

function appendTranscript(role, text, meta = {}) {
  const box = $("#voiceTranscript");
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  const metaBits = [];
  if (meta.channel) metaBits.push(meta.channel.toUpperCase());
  if (meta.language) metaBits.push(`lang:${meta.language}`);
  if (meta.state) metaBits.push(meta.state);
  if (meta.tools?.length) metaBits.push(`tools: ${meta.tools.join(", ")}`);
  if (meta.citations?.length) metaBits.push(`grounded: ${meta.citations.join(", ")}`);
  if (meta.ms !== undefined) metaBits.push(`${meta.ms}ms`);
  if (meta.interrupted) metaBits.push("BARGE-IN");

  div.innerHTML = `<div>${escHtml(text)}</div>` +
    (metaBits.length ? `<div class="msg-meta">${escHtml(metaBits.join(" • "))}</div>` : "");
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function appendWhatsApp(role, text) {
  const feed = $("#whatsappFeed");
  const div = document.createElement("div");
  div.className = `wa-bubble ${role}`;
  div.textContent = text;
  feed.appendChild(div);
  feed.scrollTop = feed.scrollHeight;
}

/* ---------------- Streaming TTS + Barge-In ---------------- */

function enqueueTts(text, lang = "en") {
  if (!("speechSynthesis" in window) || !text) return;
  state.ttsQueue.push({ text, lang });
  if (!state.isSpeaking) pumpTts();
}

function pumpTts() {
  if (!state.ttsQueue.length) {
    state.isSpeaking = false;
    $("#bargeInBtn").disabled = true;
    setTurnBadge(state.isMicActive ? "listening" : "idle");
    return;
  }
  const next = state.ttsQueue.shift();
  const utter = new SpeechSynthesisUtterance(next.text);
  utter.lang = next.lang === "hi" || next.lang === "hinglish" ? "hi-IN" : "en-IN";
  utter.rate = 1.03;

  state.isSpeaking = true;
  $("#bargeInBtn").disabled = false;
  setTurnBadge("speaking");

  utter.onend = () => pumpTts();
  utter.onerror = () => pumpTts();
  window.speechSynthesis.speak(utter);
}

function stopSpeaking() {
  state.ttsQueue = [];
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  state.isSpeaking = false;
  $("#bargeInBtn").disabled = true;
}

function triggerBargeIn(manual = false) {
  if (!state.isSpeaking && !manual) return;
  stopSpeaking();
  state.interruptedPending = true;
  setTurnBadge("interrupted");
  if (state.voiceWs && state.voiceWs.readyState === WebSocket.OPEN) {
    state.voiceWs.send(JSON.stringify({ type: "barge_in" }));
  } else if (state.journeyId) {
    api(`/api/journeys/${state.journeyId}/barge-in`, { method: "POST" }).catch(() => {});
  }
  setTimeout(() => {
    if (!state.isSpeaking) setTurnBadge(state.isMicActive ? "listening" : "idle");
  }, 800);
}

/* ---------------- Web Audio Waveform + Web Speech Streaming ASR ---------------- */

async function toggleMic() {
  if (state.isMicActive) {
    stopMic();
  } else {
    await startMic();
  }
}

async function startMic() {
  const btn = $("#micToggleBtn");
  try {
    state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = state.audioCtx.createMediaStreamSource(state.micStream);
    state.analyser = state.audioCtx.createAnalyser();
    state.analyser.fftSize = 256;
    src.connect(state.analyser);
    drawLiveWaveform();
  } catch {
    appendTranscript("assistant", "Microphone permission unavailable — you can still use voice demos or type turns below.");
    return;
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec) {
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    const selLang = $("#langSelect").value;
    rec.lang = selLang === "hi" ? "hi-IN" : "en-IN";

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          $("#interimPreview").textContent = "";
          if (state.isSpeaking) triggerBargeIn(false);
          sendTurn(transcript.trim(), "voice");
        } else {
          interim += transcript;
          if (state.isSpeaking && interim.trim().length > 2) {
            triggerBargeIn(false);
          }
          $("#interimPreview").textContent = `Listening: "${interim}"`;
          if (state.voiceWs && state.voiceWs.readyState === WebSocket.OPEN) {
            state.voiceWs.send(JSON.stringify({ type: "interim", text: interim }));
          }
        }
      }
    };
    rec.onerror = () => {};
    rec.onend = () => {
      if (state.isMicActive) {
        try { rec.start(); } catch {}
      }
    };
    rec.start();
    state.recognition = rec;
  }

  state.isMicActive = true;
  btn.classList.add("recording");
  btn.innerHTML = `<span class="mic-dot"></span> Stop Mic`;
  setTurnBadge("listening");
}

function stopMic() {
  state.isMicActive = false;
  if (state.recognition) {
    try { state.recognition.stop(); } catch {}
    state.recognition = null;
  }
  if (state.micStream) {
    state.micStream.getTracks().forEach((t) => t.stop());
    state.micStream = null;
  }
  if (state.audioCtx) {
    state.audioCtx.close().catch(() => {});
    state.audioCtx = null;
  }
  if (state.animFrame) cancelAnimationFrame(state.animFrame);
  $("#micToggleBtn").classList.remove("recording");
  $("#micToggleBtn").innerHTML = `<span class="mic-dot"></span> Start Live Mic`;
  $("#interimPreview").textContent = "";
  setTurnBadge("idle");
  drawIdleWaveform();
}

function drawIdleWaveform() {
  const canvas = $("#waveformCanvas");
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#020617";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, canvas.height / 2);
  ctx.lineTo(canvas.width, canvas.height / 2);
  ctx.stroke();
}

function drawLiveWaveform() {
  const canvas = $("#waveformCanvas");
  const ctx = canvas.getContext("2d");
  const buf = new Uint8Array(state.analyser.frequencyBinCount);

  const render = () => {
    if (!state.isMicActive || !state.analyser) return;
    state.analyser.getByteTimeDomainData(buf);
    ctx.fillStyle = "#020617";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = state.isSpeaking ? "#60a5fa" : "#2dd4bf";
    ctx.beginPath();
    const slice = canvas.width / buf.length;
    let x = 0;
    let energy = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i] / 128.0;
      energy += Math.abs(v - 1.0);
      const y = (v * canvas.height) / 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      x += slice;
    }
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();

    // Auto VAD barge-in if strong mic energy while assistant is speaking
    if (state.isSpeaking && energy / buf.length > 0.14) {
      triggerBargeIn(false);
    }
    state.animFrame = requestAnimationFrame(render);
  };
  render();
}

/* ---------------- Flagship Journey Demos & Proactive Outreach ---------------- */

async function loadDemos() {
  const data = await api("/api/demo/scenarios");
  const list = $("#demoScenarioList");
  list.innerHTML = "";
  for (const sc of data.scenarios) {
    const el = document.createElement("div");
    el.className = "demo-item";
    el.innerHTML = `
      <div>
        <div class="demo-item-title">${escHtml(sc.title)}</div>
        <div class="muted">${escHtml(sc.subtitle)}</div>
      </div>
      <button class="btn btn-primary btn-sm">Run Demo</button>
    `;
    el.querySelector("button").addEventListener("click", () => runDemoScenario(sc));
    list.appendChild(el);
  }
}

async function runDemoScenario(sc) {
  $("#langSelect").value = sc.language || "auto";
  await startNewVoiceJourney();
  for (const turn of sc.turns) {
    await sendTurn(turn, sc.channel || "voice");
    await new Promise((r) => setTimeout(r, 650));
  }
}

async function triggerProactiveOutreach() {
  const res = await api("/api/outreach/trigger", {
    method: "POST",
    body: JSON.stringify({ patient_id: "PAT-1003", reason: "no_show_recovery" }),
  });
  const j = res.journey;
  state.journeyId = j.journey_id;
  state.selectedSupJourneyId = j.journey_id;
  $("#activeJourneyId").textContent = j.journey_id;
  $("#activeStateBadge").textContent = j.current_state;
  $("#voiceTranscript").innerHTML = "";
  appendTranscript("assistant", res.initial_message, {
    channel: "outreach",
    state: j.current_state,
    language: j.language,
  });
  appendWhatsApp("assistant", res.initial_message);
  connectVoiceWs(j.journey_id);
  refreshSupervisor();
}

/* ---------------- Supervisor Command Center ---------------- */

function connectSupervisorWs() {
  const ws = new WebSocket(wsUrl("/ws/supervisor"));
  state.supWs = ws;
  const pill = $("#wsStatusPill");

  ws.onopen = () => {
    pill.className = "status-pill ok";
    pill.textContent = "LIVE WS";
  };
  ws.onclose = () => {
    pill.className = "status-pill err";
    pill.textContent = "WS Reconnecting...";
    setTimeout(connectSupervisorWs, 2500);
  };
  ws.onmessage = () => {
    refreshSupervisor();
    if ($("#tab-analytics").classList.contains("active")) {
      refreshAnalytics();
    }
  };
}

async function refreshSupervisor() {
  const [jData, eData, aData] = await Promise.all([
    api("/api/journeys?limit=20"),
    api("/api/escalations"),
    api("/api/audit-logs?limit=35"),
  ]);

  renderEscalations(eData.escalations || []);
  renderJourneys(jData.journeys || []);
  renderAuditLogs(aData.audit_logs || []);

  const targetId = state.selectedSupJourneyId || (jData.journeys[0] && jData.journeys[0].journey_id);
  if (targetId) {
    state.selectedSupJourneyId = targetId;
    await inspectJourney(targetId);
  }
}

function renderEscalations(escalations) {
  const openCount = escalations.filter((e) => e.status === "OPEN").length;
  const badge = $("#escBadge");
  badge.textContent = String(openCount);
  badge.classList.toggle("hidden", openCount === 0);

  const box = $("#escalationList");
  if (!escalations.length) {
    box.innerHTML = `<div class="muted">No escalations yet. Trigger Journey 3 to test real-time triage handoff.</div>`;
    return;
  }
  box.innerHTML = "";
  for (const esc of escalations) {
    const card = document.createElement("div");
    card.className = `esc-card ${esc.urgency} ${esc.status}`;
    const triggers = JSON.parse(esc.matched_triggers_json || "[]");
    const extracted = JSON.parse(esc.extracted_data_json || "{}");
    const extractedPreview = Object.keys(extracted).length ? JSON.stringify(extracted) : "None collected yet";
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
        <strong>${escHtml(esc.escalation_id)} &bull; ${escHtml(esc.urgency)}</strong>
        <span class="badge-pill">${escHtml(esc.status)}</span>
      </div>
      <div style="font-size:12px;margin-bottom:4px;"><strong>Summary:</strong> ${escHtml(esc.summary)}</div>
      <div style="font-size:11.5px;margin-bottom:4px;"><strong>Reason:</strong> ${escHtml(esc.reason)}</div>
      <div class="muted mono" style="margin-bottom:4px;"><strong>Collected Data (Masked):</strong> ${escHtml(extractedPreview)}</div>
      <div class="muted" style="margin-bottom:6px;">Triggers: ${escHtml(triggers.join(", "))} &bull; Journey: ${escHtml(esc.journey_id)}</div>
      <div class="row-actions">
        ${esc.status === "OPEN" ? `<button class="btn btn-accent btn-sm claim-btn">Claim Handoff</button>` : ""}
        ${esc.status !== "RESOLVED" ? `<button class="btn btn-primary btn-sm resolve-btn">Mark Resolved</button>` : ""}
      </div>
    `;
    const claimBtn = card.querySelector(".claim-btn");
    if (claimBtn) {
      claimBtn.addEventListener("click", async () => {
        await api(`/api/escalations/${esc.escalation_id}/action`, {
          method: "POST",
          body: JSON.stringify({ action: "claim", staff_name: "Triage Nurse Kavya" }),
        });
        refreshSupervisor();
      });
    }
    const resolveBtn = card.querySelector(".resolve-btn");
    if (resolveBtn) {
      resolveBtn.addEventListener("click", async () => {
        await api(`/api/escalations/${esc.escalation_id}/action`, {
          method: "POST",
          body: JSON.stringify({ action: "resolve", staff_name: "Triage Nurse Kavya", notes: "Callback completed" }),
        });
        refreshSupervisor();
      });
    }
    box.appendChild(card);
  }
}

function renderJourneys(journeys) {
  const box = $("#journeyList");
  if (!journeys.length) {
    box.innerHTML = `<div class="muted">No journeys recorded yet.</div>`;
    return;
  }
  box.innerHTML = "";
  for (const j of journeys) {
    const row = document.createElement("div");
    row.className = `journey-row ${j.journey_id === state.selectedSupJourneyId ? "selected" : ""}`;
    row.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong class="mono">${escHtml(j.journey_id)}</strong>
        <span class="badge-pill">${escHtml(j.current_state)}</span>
      </div>
      <div class="muted" style="margin-top:3px;">
        Channel: ${escHtml(j.active_channel)} &bull; Lang: ${escHtml(j.language)} &bull; Turns: ${j.turn_count}
        ${j.patient_id ? ` &bull; ${escHtml(j.patient_id)}` : ""}
      </div>
    `;
    row.addEventListener("click", () => {
      state.selectedSupJourneyId = j.journey_id;
      inspectJourney(j.journey_id);
      renderJourneys(journeys);
    });
    box.appendChild(row);
  }
}

async function inspectJourney(journeyId) {
  const detail = await api(`/api/journeys/${journeyId}`);
  const j = detail.journey;
  $("#supSelectedTitle").textContent = `${j.journey_id} — Intent: ${j.intent || "pending"} | Verified: ${j.verified ? "Yes" : "No"}`;
  $("#supChannelBadge").textContent = `${j.active_channel.toUpperCase()} • ${j.language}`;

  const track = $("#stateMachineTrack");
  track.innerHTML = "";
  for (const stage of state.workflowStages) {
    const node = document.createElement("div");
    let cls = "fsm-node";
    if (stage === j.current_state) {
      cls += stage === "ESCALATED_TO_HUMAN" ? " escalated" : " active";
    }
    node.className = cls;
    node.textContent = stage;
    track.appendChild(node);
  }

  $("#supSlotsPre").textContent = JSON.stringify({ slots: j.slots, intake: j.intake }, null, 2);

  const toolsBox = $("#supToolCalls");
  if (!detail.tool_calls.length) {
    toolsBox.innerHTML = `<div class="muted">No tool calls executed yet in this journey.</div>`;
  } else {
    toolsBox.innerHTML = "";
    for (const tc of detail.tool_calls) {
      const el = document.createElement("div");
      el.className = "tool-item";
      el.innerHTML = `
        <div style="display:flex;justify-content:space-between;">
          <strong>${escHtml(tc.tool_name)}</strong>
          <span class="badge-pill">${escHtml(tc.status)} (${tc.latency_ms}ms)</span>
        </div>
        <div class="muted mono" style="margin-top:4px;">args: ${escHtml(tc.masked_args_json)}</div>
      `;
      toolsBox.appendChild(el);
    }
  }

  const trBox = $("#supTranscript");
  trBox.innerHTML = "";
  for (const t of detail.turns) {
    const el = document.createElement("div");
    el.className = "tool-item";
    el.innerHTML = `<strong>${escHtml(t.speaker.toUpperCase())}</strong> <span class="muted">(${escHtml(t.channel)} • ${escHtml(t.language)}${t.interrupted ? " • INTERRUPTED" : ""})</span><div>${escHtml(t.masked_text)}</div>`;
    trBox.appendChild(el);
  }
}

function renderAuditLogs(logs) {
  const box = $("#auditLogList");
  box.innerHTML = "";
  for (const log of logs.slice(0, 20)) {
    const el = document.createElement("div");
    el.className = `audit-item ${log.severity}`;
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;">
        <strong>${escHtml(log.event_type)}</strong>
        <span class="muted">${escHtml(log.severity)}</span>
      </div>
      <div class="muted mono">${escHtml(log.details_json)}</div>
    `;
    box.appendChild(el);
  }
}

/* ---------------- Workflow Analytics & Evals Tab ---------------- */

async function refreshAnalytics() {
  const [an, ov, ev] = await Promise.all([
    api("/api/analytics"),
    api("/api/hospital/overview"),
    api("/api/evals/latest"),
  ]);

  $("#analyticsKpis").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Total Patient Journeys</div><div class="kpi-val">${an.total_journeys}</div></div>
    <div class="kpi-card"><div class="kpi-label">Journey Completion Rate</div><div class="kpi-val">${an.journey_completion_rate}%</div></div>
    <div class="kpi-card"><div class="kpi-label">Open Human Escalations</div><div class="kpi-val">${an.open_escalations} / ${an.total_escalations}</div></div>
    <div class="kpi-card"><div class="kpi-label">Orchestration Latency (Mean / P95)</div><div class="kpi-val">${an.mean_orchestration_ms} / ${an.p95_orchestration_ms} ms</div></div>
  `;

  $("#queueTableBox").innerHTML = `
    <table>
      <thead><tr><th>Department</th><th>Current Token</th><th>Waiting</th><th>Est. Wait</th></tr></thead>
      <tbody>
        ${an.queue_bottlenecks.map((q) => `<tr><td>${escHtml(q.department)}</td><td class="mono">${escHtml(q.current_token)}</td><td>${q.waiting_count}</td><td>${q.avg_wait_min} min</td></tr>`).join("")}
      </tbody>
    </table>
  `;

  $("#noShowTableBox").innerHTML = an.no_show_risk_watch.length
    ? `<table>
        <thead><tr><th>Patient</th><th>Department</th><th>Status</th><th>Risk</th></tr></thead>
        <tbody>
          ${an.no_show_risk_watch.map((r) => `<tr><td>${escHtml(r.patient_name)}</td><td>${escHtml(r.department)}</td><td>${escHtml(r.status)}</td><td>${Math.round(r.no_show_risk * 100)}%</td></tr>`).join("")}
        </tbody>
      </table>`
    : `<div class="muted">No high-risk no-show appointments flagged.</div>`;

  // Sync fault checkboxes
  const failing = new Set(ov.failing_tools || []);
  $$(".fault-chk").forEach((c) => { c.checked = failing.has(c.dataset.tool); });

  if (ev.available && ev.results) {
    const r = ev.results;
    $("#evalStatusTag").textContent = `${r.passed}/${r.total} Passed (${r.pass_rate}%)`;
    $("#evalSummaryBox").innerHTML = `
      <p style="margin-bottom:8px;"><strong>Escalation Recall:</strong> ${r.escalation_recall_pct}% &bull; <strong>PII Leak Rate:</strong> ${r.pii_leak_rate_pct}% &bull; <strong>P95 Backend Latency:</strong> ${r.p95_latency_ms} ms</p>
      <table>
        <thead><tr><th>Category</th><th>Passed</th><th>Total</th></tr></thead>
        <tbody>
          ${Object.entries(r.by_category || {}).map(([cat, stats]) => `<tr><td>${escHtml(cat)}</td><td>${stats.passed}</td><td>${stats.total}</td></tr>`).join("")}
        </tbody>
      </table>
    `;
  } else {
    $("#evalStatusTag").textContent = "Run evals/run_evals.py";
    $("#evalSummaryBox").textContent = "Evaluation suite has not been run yet. Execute python3 -m evals.run_evals to populate.";
  }
}

/* ---------------- Architecture Tab ---------------- */

function renderArchitectureTab() {
  if (!state.config) return;
  $("#aiBoundaryTable").innerHTML = `
    <table>
      <thead><tr><th>Component</th><th>Mechanism</th><th>Human Oversight</th></tr></thead>
      <tbody>
        ${state.config.ai_boundary.map((row) => `
          <tr>
            <td><strong>${escHtml(row.component)}</strong></td>
            <td>${escHtml(row.mode)}</td>
            <td>${escHtml(row.human_oversight)}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;

  const b = state.config.latency_budget_ms;
  $("#latencyBudgetBox").innerHTML = `
    <table>
      <thead><tr><th>Pipeline Stage</th><th>Target Budget</th></tr></thead>
      <tbody>
        <tr><td>Streaming ASR (Interim/Final)</td><td class="mono">&le; ${b.asr_streaming_ms} ms</td></tr>
        <tr><td>Deterministic Safety &amp; Privacy Gate</td><td class="mono">&le; ${b.safety_gate_ms} ms</td></tr>
        <tr><td>Multilingual NLU &amp; Grounded RAG</td><td class="mono">&le; ${b.nlu_and_rag_ms} ms</td></tr>
        <tr><td>Hospital Tool Execution (SQLite/API)</td><td class="mono">&le; ${b.tool_execution_ms} ms</td></tr>
        <tr><td>TTS First-Byte (Sentence Chunking)</td><td class="mono">&le; ${b.tts_first_byte_ms} ms</td></tr>
        <tr><td><strong>Total End-to-End Turn Budget</strong></td><td class="mono"><strong>&le; ${b.total_turn_budget_ms} ms</strong></td></tr>
      </tbody>
    </table>
  `;
}

document.addEventListener("DOMContentLoaded", initApp);
