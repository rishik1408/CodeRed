import { coveApi } from '@/api/client';
import { getRtcWsUrl } from '@/api/urls';
import { CAPTURE_RATE, FRAME_SAMPLES, base64ToBytes, bytesToBase64 } from '@/audio/pcm';
import type { AudioRoute } from '@/audio/types';
import { ensureMicPermission, openVoiceSession, type VoiceSession } from '@/audio/voiceSession';

import type { IceServer, PeerLike, SdpInit, StreamLike } from './types';
import { webrtc } from './webrtc';

export type CallPhase = 'idle' | 'calling' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface CallState {
  phase: CallPhase;
  journeyId: string | null;
  peerName: string;
  muted: boolean;
  route: AudioRoute;
  /** Audio goes through the hospital server because a direct connection was not possible. */
  relayed: boolean;
  connectedAt: number | null;
  error: string | null;
  /** Why the last call ended, shown briefly after returning to idle. */
  notice: string | null;
}

const IDLE: CallState = {
  phase: 'idle',
  journeyId: null,
  peerName: '',
  muted: false,
  route: 'earpiece',
  relayed: false,
  connectedAt: null,
  error: null,
  notice: null,
};

const DEFAULT_ICE: IceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
];
const PING_MS = 20_000;
const SIGNAL_TIMEOUT_MS = 12_000;
const RING_TIMEOUT_MS = 60_000;
/** Time for a direct connection before falling back to the server relay. */
const ICE_TIMEOUT_MS = 12_000;
const DISCONNECT_GRACE_MS = 6000;
const RELAY_FRAMES_PER_PACKET = 3;

interface SignalMessage {
  type: string;
  role?: string;
  payload?: {
    sdp?: SdpInit;
    candidate?: unknown;
    b64?: string;
  };
}

/**
 * A two-way voice call between a patient and hospital staff. It speaks the same signalling protocol
 * as the web app, so either side can be on the web or on the phone.
 */
export class RtcCall {
  private state: CallState = IDLE;
  private epoch = 0;
  private ws: WebSocket | null = null;
  private peer: PeerLike | null = null;
  private stream: StreamLike | null = null;
  private audio: VoiceSession | null = null;
  private pendingIce: unknown[] = [];
  private makingOffer = false;
  private lastOfferAt = 0;
  private relayActive = false;
  private relayBatch: Int16Array[] = [];
  private held = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly role: 'staff' | 'patient',
    private readonly onState: (state: CallState) => void
  ) {}

  getState(): CallState {
    return this.state;
  }

  get busy(): boolean {
    return this.state.phase !== 'idle' && this.state.phase !== 'error';
  }

  /** Staff side: rings the patient. */
  start(journeyId: string, staffName: string, patientName: string): Promise<void> {
    return this.open(journeyId, 'calling', patientName, staffName);
  }

  /** Patient side: joins a call that staff started. */
  answer(journeyId: string, staffName: string): Promise<void> {
    return this.open(journeyId, 'connecting', staffName, '');
  }

  end() {
    this.send('hangup');
    this.finish(null);
  }

  toggleMute() {
    if (!this.busy) return;
    const muted = !this.state.muted;
    this.patch({ muted });
    this.applyMicState();
  }

  setSpeaker(on: boolean) {
    this.audio?.setSpeaker(on);
  }

  clearNotice() {
    if (this.state.phase === 'error') this.finish(null);
    else this.patch({ notice: null });
  }

  dispose() {
    if (this.busy) this.send('hangup');
    this.finish(null);
  }

  // ---------------------------------------------------------------- setup

  private async open(
    journeyId: string,
    phase: 'calling' | 'connecting',
    peerName: string,
    staffName: string
  ) {
    if (this.busy) return;
    this.finish(null);
    const epoch = this.epoch;
    const stale = () => epoch !== this.epoch;
    this.patch({ ...IDLE, phase, journeyId, peerName });

    try {
      const rtc = webrtc;
      if (!rtc) throw new Error('Voice calls need the installed Cove app, not Expo Go.');
      await ensureMicPermission();
      if (stale()) return;
      const [audio, iceServers] = await Promise.all([this.openAudio(epoch), fetchIceServers()]);
      if (stale()) {
        void audio.close();
        return;
      }
      this.audio = audio;
      const stream = await rtc.getMicrophone();
      if (stale()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.applyMicState();
      const peer = rtc.createPeer(iceServers);
      this.peer = peer;
      rtc.addStream(peer, stream);
      this.bindPeer(peer, epoch);
      this.openSignalling(journeyId, staffName, epoch);
    } catch (err) {
      if (!stale()) this.fail(err instanceof Error ? err.message : 'The call could not start.');
    }
  }

  private openAudio(epoch: number): Promise<VoiceSession> {
    return openVoiceSession(
      {
        title: this.role === 'staff' ? 'Call with a patient' : 'Call with hospital staff',
        body: 'Cove is using the microphone',
        speaker: true,
      },
      {
        onFrame: (samples) => this.sendRelayFrame(samples),
        onRoute: (route) => this.patch({ route }),
        onFocus: (focus) => {
          if (epoch !== this.epoch) return;
          if (focus === 'lost') {
            this.send('hangup');
            this.finish('The call ended because another app took over the audio.');
          } else {
            this.held = focus === 'interrupted';
            this.applyMicState();
          }
        },
        onError: (message) => {
          if (epoch === this.epoch && this.relayActive) this.fail(message);
        },
        onEndRequested: () => this.end(),
        onReplaced: () => {
          if (epoch !== this.epoch) return;
          this.audio = null;
          this.end();
        },
      }
    );
  }

  private openSignalling(journeyId: string, staffName: string, epoch: number) {
    const stale = () => epoch !== this.epoch;
    const ws = new WebSocket(getRtcWsUrl(journeyId, this.role));
    this.ws = ws;
    this.after('signal', SIGNAL_TIMEOUT_MS, () =>
      this.fail('The call server did not answer. Check your connection and try again.')
    );

    ws.onopen = () => {
      if (stale()) return;
      this.clear('signal');
      if (this.role === 'staff') {
        this.send('call_request', { staff_name: staffName });
        this.after('ring', RING_TIMEOUT_MS, () => {
          this.send('hangup');
          this.finish(`${this.state.peerName || 'The patient'} did not answer.`);
        });
      } else {
        this.send('patient_ready');
        // If staff hung up just before we joined, no offer will ever come.
        this.after('ring', 20_000, () => this.finish('The caller is no longer on the line.'));
      }
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}');
      }, PING_MS);
    };

    // Messages are handled one at a time: an ICE candidate must not overtake its offer.
    let chain: Promise<void> = Promise.resolve();
    ws.onmessage = (ev: { data: unknown }) => {
      if (stale()) return;
      let msg: SignalMessage;
      try {
        msg = JSON.parse(String(ev.data)) as SignalMessage;
      } catch {
        return;
      }
      if (msg.type === 'hangup' || msg.type === 'peer_left') {
        this.finish('The call ended.');
        return;
      }
      if (msg.type === 'pcm_audio' && msg.payload?.b64) {
        this.playRelay(msg.payload.b64);
        return;
      }
      chain = chain.then(async () => {
        if (stale()) return;
        try {
          await this.handleSignal(msg, staffName);
        } catch (err) {
          if (!stale()) console.warn('Call signalling step failed', msg.type, err);
        }
      });
    };

    ws.onerror = () => {
      if (!stale() && this.ws === ws && ws.readyState !== WebSocket.OPEN) {
        this.fail('Could not reach the call server. Check your connection and try again.');
      }
    };
    ws.onclose = () => {
      if (stale() || this.ws !== ws) return;
      this.finish('The call dropped because the connection was lost.');
    };
  }

  private async handleSignal(msg: SignalMessage, staffName: string) {
    const peer = this.peer;
    const rtc = webrtc;
    if (!peer || !rtc || this.relayActive) return;

    if (this.role === 'staff') {
      const joined = msg.type === 'peer_joined' && msg.role === 'patient';
      if (joined || msg.type === 'patient_ready') {
        this.clear('ring');
        if (this.state.phase === 'calling') this.patch({ phase: 'connecting' });
        // Joining produces both messages. A second offer would make the answer to the first stale.
        if (this.makingOffer || Date.now() - this.lastOfferAt < 2000) return;
        await this.sendOffer(peer, staffName, Boolean(peer.localDescription));
        return;
      }
      if (msg.type === 'answer' && msg.payload?.sdp) {
        if (peer.signalingState !== 'have-local-offer') return;
        await peer.setRemoteDescription(rtc.description(msg.payload.sdp));
        await this.flushIce(peer);
        return;
      }
    } else if (msg.type === 'offer' && msg.payload?.sdp) {
      this.clear('ring');
      await peer.setRemoteDescription(rtc.description(msg.payload.sdp));
      await this.flushIce(peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      this.send('answer', { sdp: { type: answer.type, sdp: answer.sdp } });
      this.watchIce();
      return;
    }

    if (msg.type === 'ice' && msg.payload?.candidate) {
      if (peer.remoteDescription) {
        await peer.addIceCandidate(rtc.candidate(msg.payload.candidate));
      } else {
        this.pendingIce.push(msg.payload.candidate);
      }
    }
  }

  private async sendOffer(peer: PeerLike, staffName: string, restart: boolean) {
    this.makingOffer = true;
    try {
      const offer = await peer.createOffer(restart ? { iceRestart: true } : {});
      await peer.setLocalDescription(offer);
      this.lastOfferAt = Date.now();
      this.send('offer', { sdp: { type: offer.type, sdp: offer.sdp }, staff_name: staffName });
      this.watchIce();
    } finally {
      this.makingOffer = false;
    }
  }

  private async flushIce(peer: PeerLike) {
    const waiting = this.pendingIce;
    this.pendingIce = [];
    for (const candidate of waiting) {
      await peer.addIceCandidate(webrtc!.candidate(candidate)).catch(() => undefined);
    }
  }

  private bindPeer(peer: PeerLike, epoch: number) {
    const stale = () => epoch !== this.epoch || this.peer !== peer;
    peer.onicecandidate = (ev) => {
      if (!stale() && ev.candidate) this.send('ice', { candidate: ev.candidate.toJSON() });
    };
    peer.ontrack = (ev) => {
      if (!stale()) webrtc!.attachRemote(ev);
    };
    const onChange = () => {
      if (stale()) return;
      if (peer.connectionState === 'connected') {
        this.clear('ice');
        this.clear('grace');
        this.markConnected(false);
      } else if (peer.connectionState === 'failed' || peer.iceConnectionState === 'failed') {
        this.startRelay();
      } else if (peer.connectionState === 'disconnected' && !this.timers.has('grace')) {
        this.patch({ phase: 'reconnecting' });
        this.after('grace', DISCONNECT_GRACE_MS, () => this.startRelay());
      }
    };
    peer.onconnectionstatechange = onChange;
    peer.oniceconnectionstatechange = onChange;
  }

  private watchIce() {
    if (this.state.phase !== 'connected') {
      this.after('ice', ICE_TIMEOUT_MS, () => this.startRelay());
    }
  }

  private markConnected(relayed: boolean) {
    this.patch({
      phase: 'connected',
      relayed,
      connectedAt: this.state.connectedAt ?? Date.now(),
      error: null,
    });
  }

  // ---------------------------------------------------------------- server relay

  /** Networks that block direct audio get 16 kHz PCM through the signalling socket instead. */
  private startRelay() {
    if (this.relayActive || !this.audio || this.ws?.readyState !== WebSocket.OPEN) return;
    this.relayActive = true;
    this.clear('ice');
    this.clear('grace');
    this.clear('ring');
    this.closePeer();
    const audio = this.audio;
    const epoch = this.epoch;
    void (async () => {
      try {
        await audio.startPlayer(CAPTURE_RATE);
        await audio.startCapture(CAPTURE_RATE, FRAME_SAMPLES);
        if (epoch === this.epoch) this.markConnected(true);
      } catch (err) {
        if (epoch === this.epoch) {
          this.fail(err instanceof Error ? err.message : 'The call audio could not start.');
        }
      }
    })();
  }

  private playRelay(b64: string) {
    if (!this.relayActive) this.startRelay();
    this.audio?.enqueue(base64ToBytes(b64));
  }

  private sendRelayFrame(samples: Int16Array) {
    if (!this.relayActive || this.state.muted || this.held) {
      this.relayBatch = [];
      return;
    }
    this.relayBatch.push(samples);
    if (this.relayBatch.length < RELAY_FRAMES_PER_PACKET) return;
    const packet = new Uint8Array(samples.byteLength * RELAY_FRAMES_PER_PACKET);
    this.relayBatch.forEach((frame, i) => {
      packet.set(
        new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength),
        i * samples.byteLength
      );
    });
    this.relayBatch = [];
    this.send('pcm_audio', { b64: bytesToBase64(packet) });
  }

  // ---------------------------------------------------------------- teardown

  private applyMicState() {
    const on = !this.state.muted && !this.held;
    this.stream?.getTracks().forEach((t) => {
      t.enabled = on;
    });
  }

  private send(type: string, payload: Record<string, unknown> = {}) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, payload }));
    }
  }

  private closePeer() {
    const peer = this.peer;
    this.peer = null;
    if (peer) {
      peer.onicecandidate = null;
      peer.ontrack = null;
      peer.onconnectionstatechange = null;
      peer.oniceconnectionstatechange = null;
      peer.close();
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    webrtc?.detachRemote();
    this.pendingIce = [];
  }

  private release() {
    this.epoch += 1;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.closePeer();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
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
    const audio = this.audio;
    this.audio = null;
    void audio?.close().catch(() => undefined);
    this.relayActive = false;
    this.relayBatch = [];
    this.makingOffer = false;
    this.lastOfferAt = 0;
    this.held = false;
  }

  private finish(notice: string | null) {
    this.release();
    this.patch({ ...IDLE, notice });
  }

  private fail(message: string) {
    this.send('hangup');
    const { journeyId, peerName } = this.state;
    this.release();
    this.patch({ ...IDLE, phase: 'error', journeyId, peerName, error: message });
  }

  private after(name: string, ms: number, task: () => void) {
    this.clear(name);
    this.timers.set(
      name,
      setTimeout(() => {
        this.timers.delete(name);
        task();
      }, ms)
    );
  }

  private clear(name: string) {
    const timer = this.timers.get(name);
    if (timer) clearTimeout(timer);
    this.timers.delete(name);
  }

  private patch(next: Partial<CallState>) {
    const keys = Object.keys(next) as (keyof CallState)[];
    if (keys.every((k) => this.state[k] === next[k])) return;
    this.state = { ...this.state, ...next };
    this.onState(this.state);
  }
}

async function fetchIceServers(): Promise<IceServer[]> {
  try {
    const res = await coveApi.iceServers();
    return res.iceServers?.length ? res.iceServers : DEFAULT_ICE;
  } catch {
    return DEFAULT_ICE;
  }
}

/** Tells the caller that the patient said no, so their phone stops ringing. */
export function declineCall(journeyId: string) {
  const ws = new WebSocket(getRtcWsUrl(journeyId, 'patient'));
  const timer = setTimeout(() => ws.close(), 8000);
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'hangup', payload: {} }));
    // Give the message time to leave before closing.
    setTimeout(() => ws.close(), 500);
  };
  ws.onclose = () => clearTimeout(timer);
}
