import { BarChart3, MonitorOff } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AppBreakdown } from '../api';
import { formatDuration, formatPercent } from '../format';
import { Card, CardHeader, EmptyState } from './ui';

const MAX_BARS = 8;

interface Row {
  name: string;
  seconds: number;
  share: number;
  sessions: number;
}

function toRows(apps: AppBreakdown[]): Row[] {
  const rows: Row[] = apps.slice(0, MAX_BARS).map((a) => ({
    name: a.appName,
    seconds: a.activeSeconds,
    share: a.share,
    sessions: a.sessions,
  }));
  const rest = apps.slice(MAX_BARS);
  if (rest.length > 0) {
    rows.push({
      name: `Other (${rest.length})`,
      seconds: rest.reduce((n, a) => n + a.activeSeconds, 0),
      share: rest.reduce((n, a) => n + a.share, 0),
      sessions: rest.reduce((n, a) => n + a.sessions, 0),
    });
  }
  return rows;
}

/** Round time ticks (15m, 30m, 1h, 2h...) so the axis never shows values like "1.4h". */
function niceTicks(max: number): number[] {
  const steps = [300, 900, 1800, 3600, 7200, 10800, 14400];
  const step = steps.find((s) => max / s <= 5) ?? 14400;
  const ticks: number[] = [];
  for (let t = 0; t <= max + step - 1; t += step) ticks.push(t);
  return ticks;
}

function hourTick(seconds: number): string {
  if (seconds === 0) return '0';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-slate-900">{row.name}</p>
      <p className="tabular mt-1 text-slate-600">
        {formatDuration(row.seconds)} · {formatPercent(row.share)} of active time
      </p>
      <p className="tabular text-slate-500">
        {row.sessions} session{row.sessions === 1 ? '' : 's'}
      </p>
    </div>
  );
}

function EndLabel(props: { x?: number; y?: number; width?: number; height?: number; index?: number; rows: Row[] }) {
  const { x = 0, y = 0, width = 0, height = 0, index = 0, rows } = props;
  const row = rows[index];
  if (!row) return null;
  return (
    <text x={x + width + 8} y={y + height / 2} dominantBaseline="central" className="tabular" fontSize={11}>
      <tspan fill="#0f172a" fontWeight={600}>
        {formatDuration(row.seconds)}
      </tspan>
      <tspan fill="#64748b"> · {formatPercent(row.share)}</tspan>
    </text>
  );
}

export function AppChart({ apps }: { apps: AppBreakdown[] }) {
  const rows = toRows(apps);
  const height = Math.max(220, rows.length * 40 + 40);
  const ticks = niceTicks(Math.max(60, rows.reduce((m, r) => Math.max(m, r.seconds), 0)));

  return (
    <Card className="flex flex-col">
      <CardHeader icon={BarChart3} title="Time per application" subtitle="Active time only · hover a bar for details" />
      <div className="px-3 pb-4 pt-3 sm:px-5">
        {rows.length === 0 ? (
          <EmptyState
            icon={MonitorOff}
            title="No application activity"
            body="Active time per application will appear here once the tracker records something for this day."
          />
        ) : (
          <div style={{ height }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 96, bottom: 4, left: 4 }} barCategoryGap={10}>
                <CartesianGrid horizontal={false} stroke="#eef2f7" />
                <XAxis
                  type="number"
                  dataKey="seconds"
                  domain={[0, ticks[ticks.length - 1]]}
                  ticks={ticks}
                  tickFormatter={hourTick}
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={150}
                  tick={{ fontSize: 12, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(37, 125, 224, 0.06)' }} />
                <Bar
                  dataKey="seconds"
                  fill="var(--color-series)"
                  radius={[0, 4, 4, 0]}
                  barSize={16}
                  isAnimationActive={false}
                  activeBar={{ fill: 'var(--color-series-strong)' }}
                >
                  <LabelList dataKey="seconds" content={(p) => <EndLabel {...(p as object)} rows={rows} />} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </Card>
  );
}
