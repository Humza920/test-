import type { Summary, Timeline as TimelineData } from '../api';
import { formatLongDate } from '../format';
import { AppChart } from './AppChart';
import { AppTable } from './AppTable';
import { KpiCards } from './KpiCards';
import { Timeline } from './Timeline';

/** KPIs, per-app chart + table and the day timeline. Shared by the employee and admin views. */
export function ActivityReport({
  date,
  summary,
  timeline,
  loading,
}: {
  date: string;
  summary: Summary | null;
  timeline: TimelineData | null;
  loading: boolean;
}) {
  const apps = summary?.topApps ?? [];
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-slate-600">{formatLongDate(date)}</h2>
        {summary && <span className="text-xs text-slate-400">Times shown in {summary.timezone}</span>}
      </div>
      <KpiCards summary={summary} loading={loading} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <AppChart apps={apps} />
        <AppTable apps={apps} />
      </div>
      <Timeline key={date} data={timeline} />
    </>
  );
}
