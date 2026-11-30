import { CalendarClock, History } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Timeline as TimelineData, TimelineSegment } from '../api';
import { formatDuration, formatTime } from '../format';
import { AppIcon, Card, CardHeader, EmptyState, StatePill } from './ui';

const HOUR = 3600_000;
const PAGE = 30;

function blockClass(s: TimelineSegment): string {
  if (s.locked) return 'bg-locked-texture';
  return s.state === 'ACTIVE' ? 'bg-[var(--color-series)]' : 'bg-[var(--color-idle)]';
}

function DayStrip({ segments }: { segments: TimelineSegment[] }) {
  const { start, end, ticks } = useMemo(() => {
    const first = Date.parse(segments[0].startTime);
    const last = Date.parse(segments[segments.length - 1].endTime);
    const s = new Date(first);
    s.setMinutes(0, 0, 0);
    let e = Math.ceil(last / HOUR) * HOUR;
    if (e - s.getTime() < 4 * HOUR) e = s.getTime() + 4 * HOUR;
    const span = (e - s.getTime()) / HOUR;
    const step = span > 12 ? 2 : 1;
    const t: number[] = [];
    for (let x = s.getTime(); x <= e; x += step * HOUR) t.push(x);
    return { start: s.getTime(), end: e, ticks: t };
  }, [segments]);
  const span = end - start;
  const [hover, setHover] = useState<TimelineSegment | null>(null);

  return (
    <div className="px-5 pt-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[var(--color-series)]" aria-hidden /> Active
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[var(--color-idle)]" aria-hidden /> Idle
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="bg-locked-texture h-2.5 w-2.5 rounded-sm" aria-hidden /> Locked
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-slate-300 bg-white" aria-hidden /> Not tracked
          </span>
        </div>
        <span className="tabular min-h-4 text-slate-600">
          {hover
            ? `${hover.locked ? 'Screen locked' : hover.appName} · ${formatTime(hover.startTime)}–${formatTime(hover.endTime)} · ${formatDuration(hover.durationSeconds)}`
            : 'Hover the strip for details'}
        </span>
      </div>
      <div
        className="relative h-9 overflow-hidden rounded-lg border border-dashed border-slate-200 bg-white"
        onMouseLeave={() => setHover(null)}
      >
        {segments.map((s) => {
          const left = ((Date.parse(s.startTime) - start) / span) * 100;
          const width = ((Date.parse(s.endTime) - Date.parse(s.startTime)) / span) * 100;
          return (
            <div
              key={s.id}
              className={`absolute inset-y-1 rounded-[3px] border-r-2 border-white transition-opacity ${blockClass(s)} ${
                hover && hover.id !== s.id ? 'opacity-60' : ''
              }`}
              style={{ left: `${left}%`, width: `max(${width}%, 2px)` }}
              onMouseEnter={() => setHover(s)}
              aria-label={`${s.appName} ${formatTime(s.startTime)} to ${formatTime(s.endTime)}`}
            />
          );
        })}
      </div>
      <div className="relative mt-1 h-4 text-[10px] text-slate-400">
        {ticks.map((t, i) => (
          <span
            key={t}
            className="tabular absolute whitespace-nowrap"
            style={{
              left: `${((t - start) / span) * 100}%`,
              transform: i === 0 ? 'none' : i === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)',
            }}
          >
            {formatTime(t)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Timeline({ data }: { data: TimelineData | null }) {
  const [hideShort, setHideShort] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const segments = data?.segments ?? [];
  const visible = useMemo(
    () => (hideShort ? segments.filter((s) => s.durationSeconds >= 60 || s.open) : segments),
    [segments, hideShort],
  );
  const hidden = segments.length - visible.length;

  return (
    <Card>
      <CardHeader
        icon={History}
        title="Activity timeline"
        subtitle={`${segments.length} block${segments.length === 1 ? '' : 's'} in chronological order`}
        action={
          segments.length > 0 && (
            <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={hideShort}
                onChange={(e) => {
                  setHideShort(e.target.checked);
                  setLimit(PAGE);
                }}
                className="h-3.5 w-3.5 accent-blue-600"
              />
              Hide blocks under 1 min{hideShort && hidden > 0 ? ` (${hidden})` : ''}
            </label>
          )
        }
      />
      {segments.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No sessions for this day"
          body="Blocks appear as soon as the tracker records activity. Sleep, shutdown and paused periods are left blank."
        />
      ) : (
        <>
          <DayStrip segments={segments} />
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-[11px] font-medium uppercase tracking-wide text-slate-500">
                <tr className="border-y border-slate-100 bg-slate-50/60">
                  <th className="px-5 py-2.5 font-medium">Start</th>
                  <th className="px-3 py-2.5 font-medium">End</th>
                  <th className="px-3 py-2.5 font-medium">Application</th>
                  <th className="px-3 py-2.5 text-right font-medium">Duration</th>
                  <th className="px-5 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(0, limit).map((s) => (
                  <tr key={s.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/70">
                    <td className="tabular px-5 py-2.5 text-slate-700">{formatTime(s.startTime)}</td>
                    <td className="tabular px-3 py-2.5 text-slate-500">
                      {s.open ? <span className="font-medium text-blue-700">Now</span> : formatTime(s.endTime)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <AppIcon category={s.category} locked={s.locked} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-800">{s.appName}</p>
                          {s.contexts.length > 0 && (
                            <p className="truncate text-xs text-slate-500">{s.contexts.join(', ')}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="tabular px-3 py-2.5 text-right font-medium text-slate-800">
                      {formatDuration(s.durationSeconds)}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <StatePill state={s.state} locked={s.locked} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visible.length > limit && (
            <div className="border-t border-slate-100 px-5 py-3 text-center">
              <button
                type="button"
                onClick={() => setLimit((l) => l + PAGE * 2)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Show more ({visible.length - limit} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
