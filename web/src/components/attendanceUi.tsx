import type { DayStatus } from '../api';

const LABELS: Record<DayStatus, { label: string; className: string }> = {
  COMPLETE: { label: 'Complete', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  CHECKED_IN: { label: 'Checked in', className: 'border-blue-200 bg-blue-50 text-blue-700' },
  IN_PROGRESS: { label: 'In progress', className: 'border-blue-200 bg-blue-50 text-blue-700' },
  NOT_STARTED: { label: 'Not started', className: 'border-slate-200 bg-slate-50 text-slate-600' },
  SHORT: { label: 'Short hours', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  MISSING: { label: 'Missing punch', className: 'border-orange-200 bg-orange-50 text-orange-800' },
  ABSENT: { label: 'Absent', className: 'border-rose-200 bg-rose-50 text-rose-700' },
  OFF_DAY: { label: 'Off day', className: 'border-slate-200 bg-slate-50 text-slate-500' },
  NO_SHIFT: { label: 'No shift', className: 'border-slate-200 bg-slate-50 text-slate-500' },
};

export function DayStatusPill({ status }: { status: DayStatus }) {
  const s = LABELS[status] ?? LABELS.NO_SHIFT;
  return <span className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${s.className}`}>{s.label}</span>;
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatWorkDays(days: number[]): string {
  const set = [...new Set(days)].sort();
  if (set.length === 7) return 'Every day';
  if (set.join() === '1,2,3,4,5') return 'Mon–Fri';
  if (set.join() === '1,2,3,4,5,6') return 'Mon–Sat';
  return set.map((d) => WEEKDAYS[d]).join(', ');
}

/** "09:00" -> localized short time ("9:00 AM" or "09:00"). */
export function formatHHMM(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, h, m));
}
