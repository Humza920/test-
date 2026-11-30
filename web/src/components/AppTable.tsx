import { LayoutList, MonitorOff } from 'lucide-react';
import type { AppBreakdown } from '../api';
import { formatDuration, formatPercent } from '../format';
import { AppIcon, Card, CardHeader, EmptyState } from './ui';

export function AppTable({ apps }: { apps: AppBreakdown[] }) {
  return (
    <Card className="flex flex-col">
      <CardHeader
        icon={LayoutList}
        title="Application breakdown"
        subtitle={`${apps.length} application${apps.length === 1 ? '' : 's'} · sorted by active time`}
      />
      {apps.length === 0 ? (
        <EmptyState icon={MonitorOff} title="Nothing to break down yet" body="Applications you use will be listed here." />
      ) : (
        <div className="max-h-[440px] overflow-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="sticky top-0 z-10 bg-white/95 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 backdrop-blur">
              <tr className="border-b border-slate-100">
                <th className="px-5 py-2.5 font-medium">Application</th>
                <th className="px-3 py-2.5 font-medium">Process</th>
                <th className="px-3 py-2.5 text-right font-medium">Active</th>
                <th className="px-3 py-2.5 text-right font-medium">Sessions</th>
                <th className="px-5 py-2.5 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.appName} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/70">
                  <td className="px-5 py-2.5">
                    <div className="flex items-center gap-3">
                      <AppIcon category={a.category} size="sm" />
                      <span className="truncate font-medium text-slate-800">{a.appName}</span>
                    </div>
                  </td>
                  <td className="max-w-[160px] truncate px-3 py-2.5 font-mono text-xs text-slate-500" title={a.processName}>
                    {a.processName}
                  </td>
                  <td className="tabular whitespace-nowrap px-3 py-2.5 text-right font-medium text-slate-800">
                    {formatDuration(a.activeSeconds)}
                  </td>
                  <td className="tabular px-3 py-2.5 text-right text-slate-600">{a.sessions}</td>
                  <td className="px-5 py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:block" aria-hidden>
                        <div className="h-full rounded-full bg-[var(--color-series)]" style={{ width: `${Math.min(100, a.share * 100)}%` }} />
                      </div>
                      <span className="tabular w-10 text-right text-slate-700">{formatPercent(a.share)}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
