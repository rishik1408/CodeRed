const PING_MS = 25_000;
const RETRY_MS = [1000, 2000, 5000, 10_000];

export interface ServerEvent {
  type: string;
  payload?: Record<string, unknown>;
}

/** A listening socket that keeps itself connected until it is closed. */
export class EventSocket {
  private ws: WebSocket | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly onEvent: (event: ServerEvent) => void,
    /** `again` is true after a dropped connection, when events may have been missed. */
    private readonly onStatus: (online: boolean, again: boolean) => void = () => undefined
  ) {
    this.open(false);
  }

  private open(again: boolean) {
    if (this.closed) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      this.ping = setInterval(() => ws.send('{"type":"ping"}'), PING_MS);
      this.onStatus(true, again);
    };
    ws.onmessage = (ev: { data: unknown }) => {
      let event: ServerEvent;
      try {
        event = JSON.parse(String(ev.data)) as ServerEvent;
      } catch {
        return;
      }
      this.onEvent(event);
    };
    ws.onclose = () => {
      if (this.ping) clearInterval(this.ping);
      this.ping = null;
      if (this.closed || this.ws !== ws) return;
      this.onStatus(false, again);
      const delay = RETRY_MS[Math.min(this.attempts, RETRY_MS.length - 1)];
      this.attempts += 1;
      this.retry = setTimeout(() => this.open(true), delay);
    };
  }

  /** Reconnects at once, for example when the app comes back to the screen. */
  wake() {
    if (this.closed || !this.retry || this.ws?.readyState === WebSocket.OPEN) return;
    if (this.ws?.readyState === WebSocket.CONNECTING) return;
    clearTimeout(this.retry);
    this.attempts = 0;
    this.open(true);
  }

  close() {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    if (this.ping) clearInterval(this.ping);
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onmessage = null;
    ws.onclose = null;
    ws.close();
  }
}
