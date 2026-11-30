import { Ban, Hourglass } from 'lucide-react';
import { useEffect, useState } from 'react';
import { agentApi, type LocalLimit } from '../api';
import { formatDuration } from '../format';
import { Card, CardHeader } from './ui';

/** Employee view: limits the admin set for this laptop and how much is left today. */
export function MyLimits() {
  const [limits, setLimits] = useState<LocalLimit[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const r = await agentApi.limits();
        if (!cancelled) setLimits(r.limits);
      } catch {
        /* agent offline: the page already shows a banner */
      }
    };
    void load();
    const id = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  if (limits.length === 0) return null;

  return (
    <Card>
      <CardHeader icon={Hourglass} title="App limits on this laptop" subtitle="Set by your administrator · resets at midnight" />
      <ul className="grid grid-cols-1 gap-px bg-slate-100 sm:grid-cols-2 xl:grid-cols-3">
        {limits.map((l) => {
          const pct = l.limitSeconds > 0 ? Math.min(100, (l.usedSeconds / l.limitSeconds) * 100) : 100;
          return (
            <li key={l.id} className="flex flex-col gap-2 bg-white px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-slate-900">{l.name}</p>
                {l.blocked ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
                    <Ban className="h-3 w-3" aria-hidden /> Blocked
                  </span>
                ) : l.activeNow ? (
                  <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">In use</span>
                ) : null}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${l.name} usage`}>
                <div className={`h-full rounded-full ${l.blocked ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-[var(--color-series)]'}`} style={{ width: `${pct}%` }} />
              </div>
              <p className="tabular text-xs text-slate-500">
                {l.dailyLimitMinutes === 0
                  ? 'Not allowed on this laptop'
                  : l.blocked
                    ? `Daily limit of ${formatDuration(l.limitSeconds)} used up`
                    : `${formatDuration(l.remainingSeconds)} left of ${formatDuration(l.limitSeconds)}`}
              </p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
