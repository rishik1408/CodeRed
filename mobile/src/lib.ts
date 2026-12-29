import { Linking } from 'react-native';

/** Backend timestamps without a zone are UTC. */
export function parseTime(value: string | number | null | undefined): Date | null {
  if (value == null || value === '') return null;
  const text = String(value);
  const date =
    typeof value === 'number'
      ? new Date(value)
      : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function clock(value: string | number | null | undefined): string {
  const d = parseTime(value);
  return d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
}

export function dayAndTime(value: string | number | null | undefined): string {
  const d = parseTime(value);
  if (!d) return '';
  const today = new Date().toDateString() === d.toDateString();
  return today ? clock(value) : `${d.getDate()} ${MONTHS[d.getMonth()]}, ${clock(value)}`;
}

/** "2026-07-24" as "Fri, 24 Jul". Anything else is shown as the backend sent it. */
export function slotDate(value: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(value);
  if (!m) return value;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function isoDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function rupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function words(value: string): string {
  const text = value.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function dial(phone: string) {
  void Linking.openURL(`tel:${phone.replace(/[^0-9+]/g, '')}`).catch(() => undefined);
}

export function errorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Something went wrong. Please try again.';
}
