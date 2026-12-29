import { getGeminiLiveWsUrl } from '@/api/urls';
import {
  CAPTURE_RATE,
  FRAME_SAMPLES,
  LIVE_PLAYBACK_RATE,
  VoiceGate,
  int16ToBytes,
} from '@/audio/pcm';
import type { AudioRoute } from '@/audio/types';
import {
  ensureMicPermission,
  openVoiceSession,
  type VoiceSession,
} from '@/audio/voiceSession';

export type LivePhase =
  | 'disconnected'
  /** Socket open and waiting, microphone off. */
  | 'ready'
  | 'connecting'
  /** Microphone streaming. */
  | 'live'
  /** The connection dropped mid-conversation and is being restored. */
  | 'reconnecting'
  /** Another call has the audio; the conversation resumes when it ends. */
  | 'held'
  | 'error';

export interface LiveTarget {
  journeyId: string;
  language: string;
  voice: string;
}

export interface LiveState {
  phase: LivePhase;
  aiSpeaking: boolean;
  micEnergy: number;
  muted: boolean;
  route: AudioRoute;
  activeVoice: string | null;
  error: string | null;
}

export interface LiveHandlers {
  onState?: (state: LiveState) => void;
  onInputTranscript?: (text: string, finished: boolean) => void;
  onOutputTranscript?: (text: string, finished: boolean) => void;
  onTurnComplete?: (payload: Record<string, unknown>) => void;
  onInterrupted?: () => void;
  onToolEvent?: (payload: Record<string, unknown>) => void;
  onEscalation?: (payload: Record<string, unknown>) => void;
  onEscalationUpdated?: (payload: Record<string, unknown>) => void;
  onJourneyUpdate?: (payload: Record<string, unknown>) => void;
  onRtcIncomingCall?: (payload: Record<string, unknown>) => void;
  onRtcCallEnded?: () => void;
  /** The conversation stopped without the person tapping the orb. */
  onStopped?: (reason: 'notification' | 'replaced' | 'focus' | 'error') => void;
}

/** 240 ms of speech over an answer that is already complete. */
const TALK_OVER_FRAMES = 6;
const CONNECT_TIMEOUT_MS = 12_000;
const PING_MS = 20_000;
const RETRY_DELAYS_MS = [400, 1000, 2000, 4000, 8000, 8000];
const STANDBY_RETRY_DELAYS_MS = [3000, 10_000, 30_000];
/** Speech that gets no reply of any kind for this long means the connection is dead. */
const SILENT_SERVER_MS = 15_000;
const DRAIN_TIMEOUT_MS = 12_000;
/** How long to wait for a closing sentence to begin, and for the next chunk of it. */
const DRAIN_START_MS = 2500;
const DRAIN_GAP_MS = 700;

const sameTarget = (a: LiveTarget | null, b: LiveTarget) =>
  a != null && a.journeyId === b.journeyId && a.language === b.language && a.voice === b.voice;

function detach(ws: WebSocket) {
  ws.onopen = null;
  ws.onmessage = null;
  ws.onerror = null;
  ws.onclose = null;
  try {
    ws.close();
  } catch {
    // already closed
  }
}

/**
 * One Gemini Live conversation: the socket to the hospital backend, the microphone stream going up
 * and Asha's voice coming down. It holds no React state, so it can be tested on its own.
 */
export class GeminiLiveClient {
  private state: LiveState = {
    phase: 'disconnected',
    aiSpeaking: false,
    micEnergy: 0,
    muted: false,
    route: 'speaker',
    activeVoice: null,
    error: null,
  };

  private target: LiveTarget | null = null;
  private ws: WebSocket | null = null;
  private wsReady = false;
  private connecting: { target: LiveTarget; promise: Promise<void> } | null = null;
  private cancelConnect: ((err: Error) => void) | null = null;
  private epoch = 0;

  private audio: VoiceSession | null = null;
  private gate = new VoiceGate();
  private gateOpen = false;
  /** True from tapping the orb until the conversation is stopped. */
  private wantMic = false;
  private startId = 0;
  private speakerOn = true;
  private ttsEnabled = true;
  private lastEnergyAt = 0;

  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private draining = false;
  private drainDeadline = 0;
  private renewTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private connectedAt = 0;
  private quickKicks = 0;
  private renewPending = false;
  private voicedFrames = 0;
  private unansweredSince = 0;
  /** Gemini is still producing an answer; false once it is complete, even while it plays. */
  private answering = false;
  /** The patient silenced this answer: ignore what is left of it. */
  private skipping = false;
  /** The server echoes our own interrupt request; that echo is not a new interruption. */
  private expectEcho = false;
  private talkOverFrames = 0;
  private disposed = false;

  constructor(private handlers: LiveHandlers = {}) {}

  setHandlers(handlers: LiveHandlers) {
    this.handlers = handlers;
  }

  getState(): LiveState {
    return this.state;
  }

  get isMicOn(): boolean {
    return this.wantMic;
  }

  get isWarm(): boolean {
    return this.wsReady;
  }

  // ---------------------------------------------------------------- public controls

  /** Opens the socket ahead of time so the first tap answers at once. */
  async prewarm(target: LiveTarget): Promise<boolean> {
    if (this.disposed || this.wantMic) return false;
    try {
      await this.connect(target);
      if (!this.wantMic) this.patch({ phase: 'ready' });
      return true;
    } catch {
      return false;
    }
  }

  /** Turns the microphone on. Resolves false (with `state.error` set) if it could not start. */
  async start(target: LiveTarget): Promise<boolean> {
    if (this.disposed) return false;
    const id = ++this.startId;
    const superseded = () => id !== this.startId;
    this.clearDrain();
    this.clearRetry();
    this.retries = 0;
    this.quickKicks = 0;
    this.wantMic = true;
    this.patch({ phase: 'connecting', error: null, muted: false, micEnergy: 0 });

    try {
      await ensureMicPermission();
      if (superseded()) return false;
      const [audio] = await Promise.all([this.openAudio(), this.connect(target)]);
      if (superseded()) return false;
      await audio.startPlayer(LIVE_PLAYBACK_RATE);
      await audio.startCapture(CAPTURE_RATE, FRAME_SAMPLES);
      if (superseded()) return false;
      this.patch({ phase: this.wsReady ? 'live' : 'reconnecting' });
      return true;
    } catch (err) {
      if (superseded()) return false;
      this.fail(err instanceof Error ? err.message : 'Asha Live could not start.', false);
      return false;
    }
  }

  /**
   * Turns the microphone off and keeps the socket warm. With `drain`, Asha finishes the sentence
   * she is speaking first.
   */
  pauseMic(drain = false) {
    this.startId += 1;
    this.wantMic = false;
    this.clearRetry();
    this.clearRenew();
    this.unansweredSince = 0;
    const audio = this.audio;
    this.patch({ phase: this.wsReady ? 'ready' : 'disconnected', micEnergy: 0, muted: false });
    if (!audio) return;
    if (drain) {
      void audio.stopCapture().catch(() => undefined);
      this.draining = true;
      this.drainDeadline = Date.now() + DRAIN_TIMEOUT_MS;
      this.scheduleDrain(audio.playing ? DRAIN_TIMEOUT_MS : DRAIN_START_MS);
    } else {
      this.closeAudio();
    }
  }

  /** Ends the conversation and closes the socket. */
  stop() {
    this.pauseMic();
    this.closeSocket();
    this.target = null;
    this.patch({ phase: 'disconnected', error: null });
  }

  dispose() {
    this.handlers = {};
    this.stop();
    this.disposed = true;
  }

  /** Stops Asha mid-sentence. */
  interrupt() {
    this.audio?.flush();
    this.patch({ aiSpeaking: false });
    this.expectEcho = this.send({ type: 'interrupt' });
    this.skipping = this.expectEcho && this.answering;
  }

  setMuted(muted: boolean) {
    if (!this.wantMic) return;
    this.patch({ muted, micEnergy: 0 });
    if (muted) this.send({ type: 'audio_end' });
  }

  setTtsEnabled(enabled: boolean) {
    this.ttsEnabled = enabled;
    if (!enabled) this.audio?.flush();
  }

  setSpeaker(on: boolean) {
    this.speakerOn = on;
    this.audio?.setSpeaker(on);
  }

  /** Tells Asha about something that happened in the text chat, without making her reply. */
  syncContext(text: string) {
    const cleaned = text.trim();
    if (cleaned) this.send({ type: 'sync_context', text: cleaned });
  }

  /** Reopens a waiting socket so its prompt includes the latest chat turns. */
  async refreshStandby(target: LiveTarget) {
    if (this.wantMic || this.connecting) return;
    this.closeSocket();
    await this.prewarm(target);
  }

  /** Switches language or voice, keeping the microphone on if it was on. */
  async retarget(target: LiveTarget) {
    if (sameTarget(this.target, target) && this.wsReady) return;
    if (!this.wantMic) {
      await this.prewarm(target);
      return;
    }
    this.audio?.flush();
    this.closeSocket();
    this.target = target;
    this.retries = 0;
    this.patch({ phase: 'reconnecting' });
    await this.reconnect();
  }

  clearError() {
    if (!this.state.error) return;
    this.patch({
      error: null,
      phase: this.state.phase === 'error' ? 'disconnected' : this.state.phase,
    });
  }

  /** Call when the app returns to the screen: revives a standby socket the system closed. */
  resume(target: LiveTarget) {
    if (this.wantMic) {
      if (this.state.phase === 'reconnecting' && !this.connecting) {
        this.clearRetry();
        void this.reconnect();
      }
      return;
    }
    if (!this.wsReady) void this.prewarm(target);
  }

  // ---------------------------------------------------------------- socket

  private connect(target: LiveTarget): Promise<void> {
    if (this.wsReady && this.ws?.readyState === WebSocket.OPEN && sameTarget(this.target, target)) {
      return Promise.resolve();
    }
    if (this.connecting && sameTarget(this.connecting.target, target)) {
      return this.connecting.promise;
    }
    this.closeSocket();
    this.target = target;
    const epoch = ++this.epoch;

    const ws = new WebSocket(getGeminiLiveWsUrl(target.journeyId, target.language, target.voice));
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    const promise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const settle = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.epoch === epoch) {
          this.connecting = null;
          this.cancelConnect = null;
        }
        if (err) reject(err);
        else resolve();
      };
      const drop = (err: Error) => {
        settle(err);
        if (this.ws === ws) this.closeSocket();
      };
      this.cancelConnect = settle;
      const timer = setTimeout(
        () => drop(new Error('Asha took too long to answer. Check your connection and try again.')),
        CONNECT_TIMEOUT_MS
      );

      ws.onmessage = (ev: { data: unknown }) => {
        if (this.ws !== ws) return;
        this.unansweredSince = 0;
        if (typeof ev.data !== 'string') {
          this.playChunk(ev.data);
          return;
        }
        let msg: LiveMessage;
        try {
          msg = JSON.parse(ev.data) as LiveMessage;
        } catch {
          return;
        }
        if (msg.type === 'live_ready') {
          this.onReady(ws, msg);
          settle();
        } else if (msg.type === 'live_error') {
          // Before live_ready this is a refusal. Later on, the close that follows starts a retry.
          drop(new Error(msg.error || 'Asha Live is unavailable right now.'));
        } else {
          this.dispatch(msg);
        }
      };
      ws.onerror = () => {
        settle(new Error('Could not reach Asha. Check your connection and try again.'));
      };
      ws.onclose = (ev: { code?: number }) => {
        const wasReady = this.wsReady && this.ws === ws;
        settle(new Error('The connection to Asha closed.'));
        if (this.ws !== ws) return;
        this.closeSocket();
        if (wasReady) this.onDropped(ev?.code);
      };
    });

    this.connecting = { target, promise };
    return promise;
  }

  private onReady(ws: WebSocket, msg: LiveMessage) {
    this.wsReady = true;
    this.connectedAt = Date.now();
    const voice = msg.payload?.voice_name;
    this.patch({
      activeVoice: typeof voice === 'string' ? voice : this.state.activeVoice,
      phase: this.wantMic ? this.state.phase : 'ready',
    });
    this.pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}');
    }, PING_MS);
  }

  private closeSocket() {
    this.epoch += 1;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.wsReady = false;
    this.unansweredSince = 0;
    this.expectEcho = false;
    this.endAnswer();
    const ws = this.ws;
    this.ws = null;
    if (ws) detach(ws);
    const cancel = this.cancelConnect;
    this.cancelConnect = null;
    this.connecting = null;
    cancel?.(new Error('Connection cancelled.'));
  }

  private onDropped(code?: number) {
    const lifetime = Date.now() - this.connectedAt;
    if (lifetime > 10_000) this.retries = 0;
    if (!this.wantMic) {
      this.patch({ phase: 'disconnected' });
      this.scheduleStandby();
      return;
    }
    // The server allows one Asha socket per journey and closes the older one. Two devices would
    // otherwise keep taking the conversation from each other.
    this.quickKicks = code === 1000 && lifetime < 5000 ? this.quickKicks + 1 : 0;
    if (this.quickKicks >= 3) {
      this.fail('Asha is already talking to you on another device or tab.', true);
      return;
    }
    this.audio?.flush();
    this.patch({
      phase: this.state.phase === 'held' ? 'held' : 'reconnecting',
      aiSpeaking: false,
    });
    this.scheduleRetry();
  }

  private scheduleRetry() {
    this.clearRetry();
    const delay = RETRY_DELAYS_MS[this.retries];
    if (delay === undefined) {
      this.fail('The connection to Asha was lost. Tap to try again.', true);
      return;
    }
    this.retries += 1;
    this.retryTimer = setTimeout(() => void this.reconnect(), delay);
  }

  private scheduleStandby() {
    const target = this.target;
    const delay = STANDBY_RETRY_DELAYS_MS[this.retries];
    if (!target || delay === undefined) return;
    this.clearRetry();
    this.retries += 1;
    const attempt = this.retries;
    this.retryTimer = setTimeout(async () => {
      if (this.wantMic || this.target !== target) return;
      const ok = await this.prewarm(target);
      if (!ok && !this.wantMic && this.target === target) {
        this.retries = attempt;
        this.scheduleStandby();
      }
    }, delay);
  }

  private async reconnect() {
    const target = this.target;
    const id = this.startId;
    if (!target || !this.wantMic) return;
    try {
      await this.connect(target);
      if (id !== this.startId || !this.wantMic) return;
      if (this.state.phase === 'reconnecting') this.patch({ phase: 'live' });
    } catch {
      if (id === this.startId && this.wantMic && !this.connecting && !this.wsReady) {
        this.scheduleRetry();
      }
    }
  }

  private send(msg: Record<string, unknown>): boolean {
    if (!this.wsReady || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private dispatch(msg: LiveMessage) {
    const payload = msg.payload ?? {};
    const h = this.handlers;
    switch (msg.type) {
      case 'interrupted':
        if (this.expectEcho) {
          this.expectEcho = false;
        } else {
          this.endAnswer();
        }
        this.audio?.flush();
        this.patch({ aiSpeaking: false });
        h.onInterrupted?.();
        break;
      case 'input_transcript':
        if (this.skipping) this.endAnswer();
        h.onInputTranscript?.(msg.text ?? '', Boolean(msg.finished));
        break;
      case 'output_transcript':
        if (this.skipping) break;
        this.answering = true;
        h.onOutputTranscript?.(msg.text ?? '', Boolean(msg.finished));
        break;
      case 'turn_complete':
        this.endAnswer();
        h.onTurnComplete?.(payload);
        break;
      case 'tool_event':
        h.onToolEvent?.(payload);
        break;
      case 'escalation_alert':
        h.onEscalation?.(payload);
        break;
      case 'escalation_updated':
        h.onEscalationUpdated?.(payload);
        break;
      case 'journey_update':
        h.onJourneyUpdate?.(payload);
        break;
      case 'rtc_incoming_call':
        h.onRtcIncomingCall?.(payload);
        break;
      case 'rtc_call_ended':
        h.onRtcCallEnded?.();
        break;
      case 'live_closing':
        this.planRenewal();
        break;
    }
  }

  private endAnswer() {
    this.answering = false;
    this.skipping = false;
  }

  /** Gemini is about to end this socket: move to a new one, between sentences if possible. */
  private planRenewal() {
    if (this.renewPending) return;
    this.renewPending = true;
    const deadline = Date.now() + 5000;
    const attempt = () => {
      this.renewTimer = null;
      const busy = this.state.aiSpeaking || this.gateOpen;
      if (busy && Date.now() < deadline) {
        this.renewTimer = setTimeout(attempt, 200);
        return;
      }
      this.renewPending = false;
      const target = this.target;
      if (!target) return;
      this.closeSocket();
      if (this.wantMic) {
        this.patch({ phase: 'reconnecting' });
        void this.reconnect();
      } else {
        this.patch({ phase: 'disconnected' });
        void this.prewarm(target);
      }
    };
    attempt();
  }

  // ---------------------------------------------------------------- audio

  private async openAudio(): Promise<VoiceSession> {
    this.gate = new VoiceGate();
    this.gateOpen = false;
    this.voicedFrames = 0;
    const session: VoiceSession = await openVoiceSession(
      { title: 'Talking to Asha', body: 'Cove is using the microphone', speaker: this.speakerOn },
      {
        onFrame: (samples) => this.onFrame(samples),
        onPlaying: (playing) => {
          this.patch({ aiSpeaking: playing });
          if (this.draining) {
            this.scheduleDrain(playing ? this.drainDeadline - Date.now() : DRAIN_GAP_MS);
          }
        },
        onRoute: (route) => this.patch({ route }),
        onFocus: (focus) => {
          if (focus === 'interrupted') this.hold();
          else if (focus === 'gained') void this.unhold();
          else this.stopFrom('focus');
        },
        onError: (message) => {
          if (this.wantMic) this.fail(message, true);
        },
        onEndRequested: () => this.stopFrom('notification'),
        onReplaced: () => {
          if (this.audio !== session) return;
          this.audio = null;
          this.clearDrain();
          if (this.wantMic) this.stopFrom('replaced');
        },
      }
    );
    if (!session.active) throw new Error('Another call is using the microphone.');
    this.audio = session;
    if (!this.wantMic) this.closeAudio();
    return session;
  }

  private onFrame(samples: Int16Array) {
    if (!this.wantMic || this.state.phase === 'held') return;
    const { frames, rms, open } = this.gate.push(samples, this.state.aiSpeaking);
    const now = Date.now();

    if (now - this.lastEnergyAt >= 120) {
      this.lastEnergyAt = now;
      const energy = this.state.muted || rms < 0.02 ? 0 : Math.round(rms * 40) / 40;
      if (energy !== this.state.micEnergy) this.patch({ micEnergy: energy });
    }
    if (this.state.muted) return;

    if (open) this.voicedFrames += 1;
    if (this.gateOpen && !open) {
      if (this.voicedFrames >= 14 && !this.unansweredSince) this.unansweredSince = now;
      this.voicedFrames = 0;
    }
    this.gateOpen = open;

    // While Gemini is answering it reports talk-over itself. Once the answer is complete only this
    // phone knows it is still playing, so speech has to silence it here.
    this.talkOverFrames =
      open && this.state.aiSpeaking && !this.answering ? this.talkOverFrames + 1 : 0;
    if (this.talkOverFrames >= TALK_OVER_FRAMES) {
      this.talkOverFrames = 0;
      this.audio?.flush();
      this.patch({ aiSpeaking: false });
    }

    const ws = this.ws;
    if (!this.wsReady || ws?.readyState !== WebSocket.OPEN) return;
    for (const frame of frames) ws.send(int16ToBytes(frame));

    if (this.unansweredSince && !open && now - this.unansweredSince > SILENT_SERVER_MS) {
      this.closeSocket();
      this.onDropped();
    }
  }

  private playChunk(data: unknown) {
    if (this.skipping) return;
    this.answering = true;
    if (!this.ttsEnabled || !this.audio || !(data instanceof ArrayBuffer)) return;
    // PCM16 must start on a sample boundary; ignore a stray odd byte.
    this.audio.enqueue(new Uint8Array(data, 0, data.byteLength & ~1));
  }

  private hold() {
    if (!this.wantMic || !this.audio) return;
    this.audio.flush();
    void this.audio.stopCapture().catch(() => undefined);
    this.patch({ phase: 'held', aiSpeaking: false, micEnergy: 0 });
  }

  private async unhold() {
    if (this.state.phase !== 'held' || !this.audio) return;
    try {
      await this.audio.startCapture(CAPTURE_RATE, FRAME_SAMPLES);
      if (this.state.phase !== 'held') return;
      if (this.wsReady) {
        this.patch({ phase: 'live' });
      } else {
        this.patch({ phase: 'reconnecting' });
        if (!this.connecting) await this.reconnect();
      }
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'The microphone could not be reopened.', true);
    }
  }

  private closeAudio() {
    this.clearDrain();
    const audio = this.audio;
    this.audio = null;
    this.gateOpen = false;
    this.patch({ aiSpeaking: false });
    void audio?.close().catch(() => undefined);
  }

  private stopFrom(reason: 'notification' | 'replaced' | 'focus') {
    this.pauseMic();
    this.handlers.onStopped?.(reason);
  }

  private fail(message: string, notify: boolean) {
    this.pauseMic();
    this.patch({ phase: 'error', error: message });
    if (notify) this.handlers.onStopped?.('error');
  }

  // ---------------------------------------------------------------- helpers

  private clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private clearDrain() {
    if (this.drainTimer) clearTimeout(this.drainTimer);
    this.drainTimer = null;
    this.draining = false;
  }

  private scheduleDrain(ms: number) {
    if (this.drainTimer) clearTimeout(this.drainTimer);
    this.drainTimer = setTimeout(() => this.closeAudio(), Math.max(0, ms));
  }

  private clearRenew() {
    if (this.renewTimer) clearTimeout(this.renewTimer);
    this.renewTimer = null;
    this.renewPending = false;
  }

  private patch(next: Partial<LiveState>) {
    const keys = Object.keys(next) as (keyof LiveState)[];
    if (keys.every((k) => this.state[k] === next[k])) return;
    this.state = { ...this.state, ...next };
    this.handlers.onState?.(this.state);
  }
}

interface LiveMessage {
  type: string;
  text?: string;
  finished?: boolean;
  error?: string;
  payload?: Record<string, unknown>;
}
