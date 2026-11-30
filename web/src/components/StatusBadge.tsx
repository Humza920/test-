import { Activity, AlertTriangle, Coffee, FlaskConical, Loader2, Lock, Pause, PlugZap, WifiOff, type LucideIcon } from 'lucide-react';

interface BadgeSpec {
  label: string;
  icon: LucideIcon;
  className: string;
  pulse?: boolean;
  spin?: boolean;
}

/** Live state shared by the agent status (employee) and a device's last heartbeat (admin). */
export function badgeFor(state: string | null | undefined, opts: { offline?: boolean; demo?: boolean } = {}): BadgeSpec {
  if (opts.offline) return { label: 'Agent offline', icon: PlugZap, className: 'border-rose-200 bg-rose-50 text-rose-700' };
  if (opts.demo) return { label: 'Demo data', icon: FlaskConical, className: 'border-violet-200 bg-violet-50 text-violet-700' };
  switch (state) {
    case 'ACTIVE':
      return { label: 'Active', icon: Activity, className: 'border-emerald-200 bg-emerald-50 text-emerald-700', pulse: true };
    case 'IDLE':
      return { label: 'Idle', icon: Coffee, className: 'border-amber-200 bg-amber-50 text-amber-800' };
    case 'LOCKED':
      return { label: 'Locked', icon: Lock, className: 'border-slate-300 bg-slate-100 text-slate-700' };
    case 'PAUSED':
      return { label: 'Paused', icon: Pause, className: 'border-slate-300 bg-white text-slate-700' };
    case 'STARTING':
      return { label: 'Starting', icon: Loader2, className: 'border-blue-200 bg-blue-50 text-blue-700', spin: true };
    case 'UNSUPPORTED':
      return { label: 'Not tracking', icon: AlertTriangle, className: 'border-amber-200 bg-amber-50 text-amber-800' };
    case 'OFFLINE':
      return { label: 'Offline', icon: WifiOff, className: 'border-slate-200 bg-slate-50 text-slate-600' };
    case 'DISABLED':
      return { label: 'Disabled', icon: AlertTriangle, className: 'border-rose-200 bg-rose-50 text-rose-700' };
    case 'RELEASED':
      return { label: 'Released', icon: AlertTriangle, className: 'border-amber-200 bg-amber-50 text-amber-800' };
    default:
      return { label: 'Tracker error', icon: AlertTriangle, className: 'border-rose-200 bg-rose-50 text-rose-700' };
  }
}

export function StatusBadge({
  state,
  offline,
  demo,
  title,
  size = 'md',
}: {
  state: string | null | undefined;
  offline?: boolean;
  demo?: boolean;
  title?: string;
  size?: 'sm' | 'md';
}) {
  const b = badgeFor(state, { offline, demo });
  const Icon = b.icon;
  const box = size === 'sm' ? 'h-6 gap-1.5 rounded-lg px-2 text-xs' : 'h-9 gap-2 rounded-xl px-3 text-sm';
  return (
    <span className={`inline-flex shrink-0 items-center border font-medium ${box} ${b.className}`} role="status" title={title}>
      <span className="relative inline-flex">
        <Icon className={`${size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} ${b.spin ? 'animate-spin' : ''}`} aria-hidden />
        {b.pulse && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 animate-ping rounded-full bg-emerald-500/70" aria-hidden />}
      </span>
      {b.label}
    </span>
  );
}
