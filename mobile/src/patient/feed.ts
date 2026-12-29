import { useMemo } from 'react';

import { dayAndTime, rupees, slotDate, words } from '@/lib';

import { usePatientStore } from './PatientSession';
import { useSummary } from './context';

export type FeedCategory = 'lab' | 'billing' | 'appointment' | 'general';

export interface FeedItem {
  id: string;
  category: FeedCategory;
  title: string;
  detail: string;
  badge: string;
  time: string;
}

function categorise(text: string): FeedCategory {
  const lower = text.toLowerCase();
  if (/bill|invoice|payment/.test(lower)) return 'billing';
  if (/lab|report|test/.test(lower)) return 'lab';
  if (/appoint|resched|cancel|book/.test(lower)) return 'appointment';
  return 'general';
}

/** The web portal's notification bar: hospital messages, reports, bills and visits in one list. */
export function useFeed(): FeedItem[] {
  const { data } = useSummary();
  const updates = usePatientStore((s) => s.updates);
  const dismissed = usePatientStore((s) => s.dismissed);

  return useMemo(() => {
    const items: FeedItem[] = updates.map((u) => ({ ...u, category: 'appointment', time: 'Just now' }));
    for (const n of data?.notifications ?? []) {
      const type = n.message_type || n.channel || 'Update';
      items.push({
        id: n.notification_id,
        category: categorise(`${type} ${n.body}`),
        title: words(type),
        detail: n.body,
        badge: n.status || 'Sent',
        time: dayAndTime(n.created_at),
      });
    }
    for (const r of data?.reports_and_billing ?? []) {
      const bill = r.record_type === 'BILLING';
      items.push({
        id: `rec-${r.record_id}`,
        category: bill ? 'billing' : 'lab',
        title: `${bill ? 'Billing' : 'Lab Report'}: ${r.title}`,
        detail: `${r.summary}${r.amount_inr > 0 ? ` • ${rupees(r.amount_inr)}` : ''}`,
        badge: r.status || (bill ? 'Updated' : 'Ready'),
        time: dayAndTime(r.updated_at),
      });
    }
    for (const a of data?.appointments ?? []) {
      const verb =
        a.status === 'RESCHEDULED' ? 'Rescheduled' : a.status === 'CANCELLED' ? 'Cancelled' : 'Confirmed';
      items.push({
        id: `apt-${a.appointment_id}-${a.status}-${a.slot_date}`,
        category: 'appointment',
        title: `${verb}: ${a.doctor_name ?? a.department}`,
        detail: `${a.department} • ${slotDate(a.slot_date)} at ${a.slot_time}${
          a.token_number ? ` • Token ${a.token_number}` : ''
        }`,
        badge: words(a.status),
        time: '',
      });
    }
    return items.filter((i) => !dismissed.includes(i.id));
  }, [data, updates, dismissed]);
}
