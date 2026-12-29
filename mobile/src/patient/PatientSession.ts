import { create } from 'zustand';

import { ApiError, coveApi } from '@/api/client';
import { EventSocket, type ServerEvent } from '@/api/EventSocket';
import { getVoiceWsUrl } from '@/api/urls';
import { voiceAudio } from '@/audio/voiceSession';
import { GeminiLiveClient, type LiveState } from '@/live/GeminiLiveClient';
import { speak, stopSpeaking } from '@/live/speech';
import { TurnVoice, type TurnVoiceState } from '@/live/TurnVoice';
import { RtcCall, declineCall, type CallState } from '@/rtc/RtcCall';
import { useAuthStore, type LanguagePref } from '@/store/useAuthStore';
import type { AuthUser, TurnResponse, VoiceConfig } from '@/types/api';

export interface ChatMessage {
  id: string;
  from: 'asha' | 'you' | 'system';
  text: string;
  at: number;
  telegram?: boolean;
  urgent?: boolean;
  /** Set on a message of yours that did not reach the server. */
  failed?: boolean;
}

export interface TelegramMessage {
  id: string;
  from: 'hospital' | 'you';
  text: string;
  at: number;
}

export interface LocalUpdate {
  id: string;
  title: string;
  detail: string;
  badge: string;
}

export interface IncomingCall {
  journeyId: string;
  staffName: string;
}

export interface PatientState {
  journeyId: string | null;
  starting: boolean;
  startError: string | null;
  config: VoiceConfig | null;
  liveVoice: string;
  messages: ChatMessage[];
  telegram: TelegramMessage[];
  /** A typed message is waiting for its reply. */
  thinking: boolean;
  /** A typed reply is being read aloud. */
  readingAloud: boolean;
  stage: string;
  escalated: boolean;
  live: LiveState;
  turnVoice: TurnVoiceState;
  call: CallState;
  incoming: IncomingCall | null;
  updates: LocalUpdate[];
  dismissed: string[];
  /** Changes whenever Asha did something that may have changed the patient's records. */
  recordsVersion: number;
}

const CLOSING =
  /\b(goodbye|bye for now|have a great day|have a wonderful day|take care,?\s*bye|ending (?:the|this) call)\b|अलविदा|ವಿದಾಯ/i;
const POLL_MS = 8000;

let seq = 0;
const uid = (prefix: string) => `${prefix}-${Date.now()}-${++seq}`;

const initial = (): PatientState => ({
  journeyId: null,
  starting: false,
  startError: null,
  config: null,
  liveVoice: 'Aoede',
  messages: [],
  telegram: [],
  thinking: false,
  readingAloud: false,
  stage: 'CALL_STARTED',
  escalated: false,
  live: new GeminiLiveClient().getState(),
  turnVoice: { phase: 'off', micEnergy: 0, error: null },
  call: new RtcCall('patient', () => undefined).getState(),
  incoming: null,
  updates: [],
  dismissed: [],
  recordsVersion: 0,
});

export const usePatientStore = create<PatientState>(initial);
const get = usePatientStore.getState;
const set = usePatientStore.setState;

/**
 * Everything that must outlive a single screen while a patient is signed in: the journey, the
 * conversation with Asha, calls from staff, and the feed of updates.
 */
export class PatientSession {
  private live: GeminiLiveClient;
  private turnVoice: TurnVoice;
  private call: RtcCall;
  private events: EventSocket | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private journeyRun = 0;
  private starting: Promise<string | null> | null = null;
  private ignoredCall: string | null = null;
  private seenEscalationEvents = new Set<string>();

  // The bubbles that the current live turn is writing into.
  private userBubble: string | null = null;
  private ashaBubble: string | null = null;
  private cutBubble: string | null = null;
  private inputShown = '';
  private inputBase = '';

  constructor(private readonly user: AuthUser) {
    set(initial());
    this.live = new GeminiLiveClient({
      onState: (live) => set({ live }),
      onInputTranscript: (text) => this.onLiveInput(text),
      onOutputTranscript: (text) => this.onLiveOutput(text),
      onTurnComplete: (payload) => this.onLiveTurn(payload),
      onInterrupted: () => {
        this.cutBubble = this.ashaBubble;
        this.ashaBubble = null;
        this.inputBase = this.inputShown;
        this.userBubble = null;
      },
      onToolEvent: (payload) => this.onTool(payload),
      onEscalation: (payload) => this.escalate(String(payload.reason ?? '')),
      onEscalationUpdated: (payload) => this.onEscalationUpdated(payload),
      onJourneyUpdate: (journey) => {
        if (typeof journey.current_state === 'string') set({ stage: journey.current_state });
        this.touchRecords();
      },
      onRtcIncomingCall: (payload) => this.ring(payload),
      onRtcCallEnded: () => set({ incoming: null }),
    });
    this.live.setTtsEnabled(useAuthStore.getState().voiceRepliesEnabled);
    this.turnVoice = new TurnVoice(
      (turnVoice) => set({ turnVoice }),
      async (text) => {
        const res = await this.sendTurn(text, 'voice', false);
        if (!res || !useAuthStore.getState().voiceRepliesEnabled) return null;
        return { reply: res.reply, language: res.language };
      }
    );
    this.call = new RtcCall('patient', (call) => {
      const before = get().call.phase;
      set({ call });
      if (call.phase === 'idle' && before !== 'idle') this.afterCall();
    });
  }

  start() {
    void this.loadConfig();
    void this.newJourney();
    this.poll = setInterval(() => void this.checkIncoming(), POLL_MS);
  }

  dispose() {
    this.disposed = true;
    this.journeyRun += 1;
    if (this.poll) clearInterval(this.poll);
    this.events?.close();
    this.live.dispose();
    this.turnVoice.stop();
    this.call.dispose();
    stopSpeaking();
    set(initial());
  }

  // ---------------------------------------------------------------- journey

  private async loadConfig() {
    for (let attempt = 0; attempt < 4 && !this.disposed; attempt++) {
      try {
        const config = await coveApi.voiceConfig();
        if (this.disposed) return;
        set({ config, liveVoice: config.gemini_live_voice || 'Aoede' });
        this.prewarm();
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  }

  /** Starts a new voice journey. The backend links it to the signed-in patient. */
  newJourney(): Promise<string | null> {
    const run = ++this.journeyRun;
    const begin = async (): Promise<string | null> => {
      this.live.stop();
      this.turnVoice.stop();
      stopSpeaking();
      this.events?.close();
      this.events = null;
      this.resetBubbles();
      set({
        journeyId: null,
        starting: true,
        startError: null,
        messages: [],
        thinking: false,
        readingAloud: false,
        escalated: false,
        stage: 'CALL_STARTED',
      });
      const lang = useAuthStore.getState().preferredLanguage;
      try {
        const journey = await coveApi.createJourney({
          channel: 'voice',
          language: lang === 'auto' ? 'en' : lang,
          patient_id: this.user.patient_id,
        });
        if (this.disposed || run !== this.journeyRun) return null;
        set({ journeyId: journey.journey_id, starting: false, stage: journey.current_state });
        this.add({ from: 'asha', text: this.welcome() });
        this.events = new EventSocket(getVoiceWsUrl(journey.journey_id), (e) => this.onEvent(e));
        void this.checkIncoming();
        this.prewarm();
        return journey.journey_id;
      } catch (err) {
        if (this.disposed || run !== this.journeyRun) return null;
        set({
          starting: false,
          startError:
            err instanceof ApiError && err.status > 0
              ? err.message
              : 'Could not reach the hospital. Check your connection and try again.',
        });
        return null;
      }
    };
    const promise = begin();
    this.starting = promise;
    return promise;
  }

  private welcome(): string {
    const first = this.user.full_name.split(' ')[0];
    const phone = this.user.phone ? ` (+91 ••••••${this.user.phone.slice(-4)})` : '';
    return `Namaste ${first}! Your profile is already verified${phone}, so you don't need to repeat your name or phone number. Tap Speak and tell me how I can help today.`;
  }

  private async ensureJourney(): Promise<string | null> {
    return get().journeyId ?? (get().starting && this.starting ? this.starting : this.newJourney());
  }

  private target(journeyId: string) {
    return {
      journeyId,
      language: useAuthStore.getState().preferredLanguage,
      voice: get().liveVoice,
    };
  }

  private get liveAvailable(): boolean {
    return Boolean(get().config?.gemini_live_configured) && voiceAudio.supported;
  }

  private prewarm() {
    const { journeyId, escalated } = get();
    if (journeyId && this.liveAvailable && !escalated && !this.call.busy) {
      void this.live.prewarm(this.target(journeyId));
    }
  }

  // ---------------------------------------------------------------- voice

  async toggleMic() {
    if (this.live.isMicOn) {
      this.live.pauseMic();
      return;
    }
    if (this.turnVoice.on) {
      this.turnVoice.stop();
      return;
    }
    if (this.call.busy) return;
    this.stopReading();
    this.dismissVoiceError();
    if (!get().config) await this.loadConfig();
    const journeyId = await this.ensureJourney();
    if (!journeyId || this.disposed) return;
    if (this.liveAvailable) await this.live.start(this.target(journeyId));
    else await this.turnVoice.start(useAuthStore.getState().preferredLanguage);
  }

  toggleMute() {
    this.live.setMuted(!get().live.muted);
  }

  sendSpeechNow() {
    this.turnVoice.sendNow();
  }

  interrupt() {
    if (this.live.isMicOn) this.live.interrupt();
    else {
      this.turnVoice.interrupt();
      this.stopReading();
    }
    const { journeyId } = get();
    if (journeyId) void coveApi.reportBargeIn(journeyId).catch(() => undefined);
  }

  dismissVoiceError() {
    this.live.clearError();
    if (get().turnVoice.error) this.turnVoice.stop();
  }

  setSpeaker(on: boolean) {
    this.live.setSpeaker(on);
  }

  async setLanguage(language: LanguagePref) {
    await useAuthStore.getState().setPreferredLanguage(language);
    this.turnVoice.setLanguage(language);
    this.retarget();
  }

  async setLiveVoice(voice: string) {
    set({ liveVoice: voice });
    this.retarget();
    await coveApi.updateVoiceConfig({ live_voice: voice }).catch(() => undefined);
  }

  setVoiceReplies(on: boolean) {
    void useAuthStore.getState().setVoiceRepliesEnabled(on);
    this.live.setTtsEnabled(on);
    if (!on) {
      this.stopReading();
      this.turnVoice.interrupt();
    }
  }

  private retarget() {
    const { journeyId } = get();
    if (journeyId && this.liveAvailable && !this.call.busy) {
      void this.live.retarget(this.target(journeyId));
    }
  }

  private stopReading() {
    stopSpeaking();
    set({ readingAloud: false });
  }

  onForeground() {
    this.events?.wake();
    void this.checkIncoming();
    const { journeyId, escalated } = get();
    if (journeyId && this.liveAvailable && !escalated && !this.call.busy) {
      this.live.resume(this.target(journeyId));
    }
  }

  onBackground() {
    if (voiceAudio.runsInBackground) return;
    this.live.pauseMic();
    this.turnVoice.stop();
    this.stopReading();
  }

  // ---------------------------------------------------------------- live transcript

  private onLiveInput(text: string) {
    this.inputShown = text;
    const fresh = this.inputBase && text.startsWith(this.inputBase)
      ? text.slice(this.inputBase.length).trim()
      : text;
    if (!fresh) return;
    if (this.userBubble) {
      this.edit(this.userBubble, fresh);
      return;
    }
    const bubble: ChatMessage = { id: uid('you'), from: 'you', text: fresh, at: Date.now() };
    this.userBubble = bubble.id;
    set((s) => {
      // The transcript of the question can arrive after the answer has started.
      const at = this.ashaBubble ? s.messages.findIndex((m) => m.id === this.ashaBubble) : -1;
      const messages = [...s.messages];
      messages.splice(at < 0 ? messages.length : at, 0, bubble);
      return { messages };
    });
  }

  private onLiveOutput(text: string) {
    if (!text.trim()) return;
    if (this.ashaBubble) this.edit(this.ashaBubble, text);
    else this.ashaBubble = this.add({ from: 'asha', text });
  }

  private onLiveTurn(payload: Record<string, unknown>) {
    const said = String(payload.input_text ?? '').trim();
    const reply = String(payload.output_text ?? '').trim();
    if (said) this.onLiveInput(said);
    // An answer the patient cut short is still reported in full; it already has its bubble.
    const cut = get().messages.find((m) => m.id === this.cutBubble)?.text;
    if (reply && (this.ashaBubble || !cut || !reply.startsWith(cut))) this.onLiveOutput(reply);
    this.resetBubbles();
    const state = (payload.journey as { current_state?: string } | undefined)?.current_state;
    if (state) set({ stage: state });
    // Only a new escalation ends the conversation; a waiting patient may keep talking to Asha.
    if (state === 'ESCALATED_TO_HUMAN') {
      if (!get().escalated) this.escalate('');
    } else if (state === 'COMPLETED' || CLOSING.test(reply)) this.live.pauseMic(true);
    this.touchRecords();
  }

  private resetBubbles() {
    this.cutBubble = null;
    this.userBubble = null;
    this.ashaBubble = null;
    this.inputShown = '';
    this.inputBase = '';
  }

  // ---------------------------------------------------------------- typed chat

  async sendText(text: string, channel: 'voice' | 'whatsapp' = 'voice') {
    this.stopReading();
    const res = await this.sendTurn(text, channel, channel === 'whatsapp');
    // Typed chat is silent when Gemini Live does the talking, exactly as on the web.
    if (!res || channel === 'whatsapp' || get().config?.gemini_live_configured) return;
    if (!useAuthStore.getState().voiceRepliesEnabled || this.turnVoice.on) return;
    set({ readingAloud: true });
    await speak(res.reply, res.language);
    set({ readingAloud: false });
  }

  async retry(id: string) {
    const failed = get().messages.find((m) => m.id === id);
    if (!failed) return;
    set((s) => ({ messages: s.messages.filter((m) => m.id !== id) }));
    await this.sendText(failed.text, failed.telegram ? 'whatsapp' : 'voice');
  }

  private async sendTurn(
    text: string,
    channel: 'voice' | 'whatsapp',
    telegram: boolean
  ): Promise<TurnResponse | null> {
    const clean = text.trim();
    if (!clean) return null;
    const mine = this.add({ from: 'you', text: clean, telegram });
    if (telegram) this.addTelegram('you', clean);
    set({ thinking: true });
    const journeyId = await this.ensureJourney();
    const run = this.journeyRun;
    // Starting a journey clears the chat, so the message may have to be put back.
    if (!get().messages.some((m) => m.id === mine)) {
      set((s) => ({
        thinking: true,
        messages: [
          ...s.messages,
          { id: mine, from: 'you', text: clean, telegram, at: Date.now() },
        ],
      }));
    }
    try {
      if (!journeyId) throw new Error(get().startError ?? 'Could not reach the hospital.');
      const res = await coveApi.postTurn(journeyId, {
        text: clean,
        channel,
        language: useAuthStore.getState().preferredLanguage,
      });
      if (this.disposed || run !== this.journeyRun) return null;
      set({ thinking: false, stage: res.state });
      this.add({ from: 'asha', text: res.reply, telegram, urgent: Boolean(res.escalation) });
      if (telegram) this.addTelegram('hospital', res.reply);
      for (const call of res.tool_calls ?? []) this.onTool(call as Record<string, unknown>);
      if (res.escalation || res.state === 'ESCALATED_TO_HUMAN') this.escalate('');
      else if (this.live.isMicOn) {
        this.live.syncContext(`Caller asked (${channel}): "${clean}" -> Asha replied: "${res.reply}"`);
        if (res.state === 'COMPLETED') this.live.pauseMic(true);
      } else if (this.live.isWarm) void this.live.refreshStandby(this.target(journeyId));
      this.touchRecords();
      return res;
    } catch {
      if (this.disposed || run !== this.journeyRun) return null;
      set((s) => ({
        thinking: false,
        messages: s.messages.map((m) => (m.id === mine ? { ...m, failed: true } : m)),
      }));
      return null;
    }
  }

  // ---------------------------------------------------------------- events

  private onEvent({ type, payload = {} }: ServerEvent) {
    if (type === 'rtc_incoming_call') this.ring(payload);
    else if (type === 'rtc_call_ended') set({ incoming: null });
    else if (type === 'escalation_updated') this.onEscalationUpdated(payload);
  }

  private onTool(payload: Record<string, unknown>) {
    const tool = String(payload.tool ?? payload.tool_name ?? '');
    const result = (payload.result ?? {}) as Record<string, unknown>;
    if (/^send_(patient|whatsapp|telegram)_notification$/.test(tool) && result.body) {
      this.addTelegram('hospital', String(result.body));
    }
    this.touchRecords();
  }

  private escalate(reason: string) {
    // Let Asha finish the safety instruction she is speaking.
    this.live.pauseMic(true);
    this.turnVoice.stop();
    if (!get().escalated && reason) {
      this.add({ from: 'system', text: `Triage nurse alerted: ${reason}`, urgent: true });
    }
    set({ escalated: true, stage: 'ESCALATED_TO_HUMAN' });
  }

  private onEscalationUpdated(payload: Record<string, unknown>) {
    const action = String(payload.action ?? '');
    const resolved = action === 'resolve';
    if (!resolved && action !== 'deescalate' && action !== 'de-escalate') return;
    // The same event arrives on both the event socket and the live socket.
    const escalation = payload.escalation as { escalation_id?: string; updated_at?: string } | undefined;
    const key = `${escalation?.escalation_id}:${action}:${escalation?.updated_at}`;
    if (this.seenEscalationEvents.has(key)) return;
    this.seenEscalationEvents.add(key);

    const journey = payload.journey as { current_state?: string } | undefined;
    set({ escalated: false, stage: journey?.current_state ?? 'INTENT_CLASSIFIED' });
    this.add({
      from: 'system',
      text: resolved
        ? 'The care team marked your request as resolved.'
        : 'The care team has cleared your case. Asha is ready to help you again.',
    });
    this.live.syncContext(
      `Supervisor ${resolved ? 'resolved' : 'de-escalated'} the escalation; resume normal concierge support.`
    );
    this.prewarm();
  }

  // ---------------------------------------------------------------- calls from staff

  private ring(payload: Record<string, unknown>) {
    const journeyId = String(payload.journey_id ?? get().journeyId ?? '');
    if (!journeyId || this.call.busy || journeyId === this.ignoredCall) return;
    set({ incoming: { journeyId, staffName: String(payload.staff_name || 'Hospital Staff') } });
  }

  private async checkIncoming() {
    if (this.call.busy || this.disposed) return;
    const { journeyId } = get();
    if (!this.user.patient_id && !journeyId) return;
    try {
      const { incoming } = await coveApi.incomingRtcCall(this.user.patient_id ?? '', journeyId);
      if (this.disposed || this.call.busy) return;
      if (incoming?.journey_id) this.ring({ ...incoming });
      else {
        this.ignoredCall = null;
        if (get().incoming) set({ incoming: null });
      }
    } catch {
      // The next poll tries again.
    }
  }

  async answerCall() {
    const { incoming } = get();
    if (!incoming) return;
    this.live.stop();
    this.turnVoice.stop();
    this.stopReading();
    set({ incoming: null });
    await this.call.answer(incoming.journeyId, incoming.staffName);
  }

  declineCall() {
    const { incoming } = get();
    if (!incoming) return;
    this.ignoredCall = incoming.journeyId;
    set({ incoming: null });
    declineCall(incoming.journeyId);
  }

  endCall() {
    this.ignoredCall = get().call.journeyId;
    this.call.end();
  }

  toggleCallMute() {
    this.call.toggleMute();
  }

  setCallSpeaker(on: boolean) {
    this.call.setSpeaker(on);
  }

  dismissCall() {
    this.call.clearNotice();
  }

  private afterCall() {
    // The hospital's record of the call clears a moment after we hang up.
    setTimeout(() => {
      this.ignoredCall = null;
    }, 3000);
    this.prewarm();
  }

  // ---------------------------------------------------------------- feed

  addUpdate(update: Omit<LocalUpdate, 'id'>) {
    set((s) => ({ updates: [{ id: uid('update'), ...update }, ...s.updates] }));
  }

  dismissUpdates(ids: string[]) {
    set((s) => ({ dismissed: [...s.dismissed, ...ids] }));
  }

  private touchRecords() {
    set((s) => ({ recordsVersion: s.recordsVersion + 1 }));
  }

  private add(message: Omit<ChatMessage, 'id' | 'at'>): string {
    const id = uid(message.from);
    set((s) => ({ messages: [...s.messages, { id, at: Date.now(), ...message }] }));
    return id;
  }

  private edit(id: string, text: string) {
    set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, text } : m)) }));
  }

  private addTelegram(from: TelegramMessage['from'], text: string) {
    set((s) => ({
      telegram: [...s.telegram, { id: uid('tg'), from, text, at: Date.now() }],
    }));
  }
}
