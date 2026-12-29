import type { AudioDriver, DriverEvents } from './types';

/** WebAudio driver for `expo start --web`, used to develop and test without a phone. */
let events: DriverEvents | null = null;
let stream: MediaStream | null = null;
let captureCtx: AudioContext | null = null;
let playerCtx: AudioContext | null = null;
let nextPlayAt = 0;
let sources: AudioBufferSourceNode[] = [];
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let playing = false;

const CAPTURE_WORKLET = `
registerProcessor('cove-capture', class extends AudioWorkletProcessor {
  constructor(o) { super(); this.buf = new Int16Array(o.processorOptions.n); this.i = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let k = 0; k < ch.length; k++) {
      const s = Math.max(-1, Math.min(1, ch[k]));
      this.buf[this.i++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.i === this.buf.length) { this.port.postMessage(this.buf.slice()); this.i = 0; }
    }
    return true;
  }
});`;

function setPlaying(next: boolean) {
  if (playing === next) return;
  playing = next;
  events?.onPlaying(next);
}

async function stopCapture() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  const ctx = captureCtx;
  captureCtx = null;
  await ctx?.close().catch(() => undefined);
}

function flush() {
  for (const src of sources) {
    try {
      src.stop();
    } catch {
      // already finished
    }
  }
  sources = [];
  nextPlayAt = 0;
  if (idleTimer) clearTimeout(idleTimer);
  setPlaying(false);
}

export const audioDriver: AudioDriver = {
  supported: typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia),
  runsInBackground: true,
  async requestPermission() {
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
      probe.getTracks().forEach((t) => t.stop());
      return 'granted';
    } catch {
      return 'denied';
    }
  },
  setEvents: (next) => {
    events = next;
  },
  startSession: async () => {},
  async stopSession() {
    flush();
    await stopCapture();
    const ctx = playerCtx;
    playerCtx = null;
    await ctx?.close().catch(() => undefined);
  },
  setSpeaker: (on) => events?.onRoute(on ? 'speaker' : 'earpiece'),
  async startCapture(sampleRate, frameSamples) {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    const ctx = new AudioContext({ sampleRate });
    captureCtx = ctx;
    const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    if (captureCtx !== ctx) return;
    const node = new AudioWorkletNode(ctx, 'cove-capture', {
      processorOptions: { n: frameSamples },
    });
    node.port.onmessage = (ev) => events?.onFrame(ev.data as Int16Array);
    const silent = ctx.createGain();
    silent.gain.value = 0;
    ctx.createMediaStreamSource(stream).connect(node).connect(silent).connect(ctx.destination);
    await ctx.resume();
  },
  stopCapture,
  async startPlayer(sampleRate) {
    flush();
    await playerCtx?.close().catch(() => undefined);
    playerCtx = new AudioContext({ sampleRate });
    await playerCtx.resume();
  },
  enqueue(pcm) {
    const ctx = playerCtx;
    if (!ctx || pcm.byteLength < 2) return;
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const count = pcm.byteLength >> 1;
    const buffer = ctx.createBuffer(1, count, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < count; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const at = Math.max(ctx.currentTime, nextPlayAt);
    src.start(at);
    nextPlayAt = at + buffer.duration;
    sources.push(src);
    src.onended = () => {
      sources = sources.filter((s) => s !== src);
    };
    setPlaying(true);
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => setPlaying(false), (nextPlayAt - ctx.currentTime) * 1000 + 140);
  },
  flush,
};
