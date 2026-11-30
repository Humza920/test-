import { Clock3, Coffee, Target, Trophy, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Summary } from '../api';
import { formatDuration, formatHoursMinutes, formatPercent, formatTime } from '../format';
import { Card } from './ui';

function Kpi({
  icon: Icon,
  label,
  value,
  footer,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <div className="tabular min-w-0 text-2xl font-semibold tracking-tight text-slate-900">{value}</div>
      {children}
      {footer && <p className="text-xs text-slate-500">{footer}</p>}
    </Card>
  );
}

export function KpiCards({ summary, loading }: { summary: Summary | null; loading: boolean }) {
  if (!summary) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Card key={i} className="h-[148px] animate-pulse p-5">
            <div className="h-3 w-24 rounded bg-slate-100" />
            <div className="mt-6 h-7 w-28 rounded bg-slate-100" />
            <div className="mt-4 h-3 w-36 rounded bg-slate-100" />
          </Card>
        ))}
        {!loading && <span className="sr-only">No summary available</span>}
      </div>
    );
  }

  const top = summary.topApps[0];
  const progress = Math.min(1, summary.targetProgress);
  const reached = summary.targetProgress >= 1;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi
        icon={Clock3}
        label="Total active time"
        value={formatDuration(summary.activeSeconds)}
        footer={
          summary.firstActivityAt && summary.lastActivityAt
            ? `${formatTime(summary.firstActivityAt)} – ${formatTime(summary.lastActivityAt)} · ${summary.sessionCount} sessions`
            : 'No active time recorded yet'
        }
      />

      <Kpi
        icon={Target}
        label="Daily target"
        value={
          <span>
            {formatHoursMinutes(summary.activeSeconds)}
            <span className="text-base font-medium text-slate-400"> / {formatHoursMinutes(summary.targetSeconds)}</span>
          </span>
        }
        footer={
          reached
            ? `Target reached · ${formatPercent(summary.targetProgress)}`
            : `${formatDuration(summary.remainingSeconds)} remaining · ${formatPercent(summary.targetProgress)}`
        }
      >
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-label="Daily target progress"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-700 ${reached ? 'bg-emerald-500' : 'bg-[var(--color-series)]'}`}
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </Kpi>

      <Kpi
        icon={Trophy}
        label="Most used app"
        value={<span className="block truncate">{top ? top.appName : '—'}</span>}
        footer={top ? `${formatDuration(top.activeSeconds)} · ${formatPercent(top.share)} of active time` : 'No applications yet'}
      />

      <Kpi
        icon={Coffee}
        label="Idle / away time"
        value={formatDuration(summary.idleSeconds)}
        footer={
          summary.lockedSeconds > 0
            ? `Includes ${formatDuration(summary.lockedSeconds)} with the screen locked`
            : 'No input for the idle threshold, or screen locked'
        }
      />
    </div>
  );
}
