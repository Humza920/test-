import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  Clock4,
  Coffee,
  Crosshair,
  Hourglass,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  MapPin,
  MonitorSmartphone,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Unplug,
  Users,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  adminApi,
  ApiError,
  type AdminApi,
  type AttendanceHistory,
  type AttendanceReport,
  type DayStatus,
  type AttendanceRow,
  type DeviceDetail,
  type DeviceList,
  type Incident,
  type LocationInput,
  type Shift,
  type ShiftInput,
  type WorkLocation,
} from '../api';
import { ActivityReport } from '../components/ActivityReport';
import { DayStatusPill, formatHHMM, formatWorkDays, WEEKDAYS } from '../components/attendanceUi';
import { Brand } from '../components/Brand';
import { DatePicker } from '../components/DatePicker';
import { LimitsManager } from '../components/LimitsManager';
import { StatusBadge } from '../components/StatusBadge';
import { Card, CardHeader, EmptyState } from '../components/ui';
import { formatDateTime, formatDuration, formatRelative, formatTime, localDateString } from '../format';
import { href, navigate, type Route } from '../router';
import { useDayData } from '../useDayData';

const KEY_STORAGE = 'worklens.adminKey';

function readKey(): string | null {
  try {
    return sessionStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

function useAdminKey() {
  const [key, setKeyState] = useState<string | null>(readKey);
  const setKey = useCallback((k: string | null) => {
    try {
      if (k) sessionStorage.setItem(KEY_STORAGE, k);
      else sessionStorage.removeItem(KEY_STORAGE);
    } catch {
      /* storage unavailable: keep in memory only */
    }
    setKeyState(k);
  }, []);
  return { key, setKey };
}

function todayInZone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return localDateString();
  }
}

function deviceState(d: { status: string; online: boolean; live: { state: string } | null }): string {
  if (d.status === 'disabled') return 'DISABLED';
  if (d.status === 'released') return 'RELEASED';
  return d.online ? (d.live?.state ?? 'ACTIVE') : 'OFFLINE';
}

const inputClass =
  'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-100';
const labelClass = 'text-xs font-medium text-slate-700';

function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </section>
  );
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {children}
    </p>
  );
}

function StatCard({ icon: Icon, label, value, footer }: { icon: LucideIcon; label: string; value: ReactNode; footer: string }) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <div className="tabular text-2xl font-semibold tracking-tight text-slate-900">{value}</div>
      <p className="text-xs text-slate-500">{footer}</p>
    </Card>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className={`min-w-0 break-words text-right text-slate-800 ${mono ? 'font-mono text-xs' : ''}`}>{value || '—'}</dd>
    </div>
  );
}

// ============================================================================
// Login
// ============================================================================

function AdminLogin({ onLogin }: { onLogin: (key: string) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminApi(value.trim()).session();
      onLogin(value.trim());
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'That admin key is not correct.' : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const features: [LucideIcon, string][] = [
    [Search, 'Look up any laptop by its serial number'],
    [CalendarCheck, 'Shifts, check-ins and hours completed'],
    [Hourglass, 'Daily limits for YouTube, WhatsApp and more'],
  ];

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-white lg:flex">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_400px_at_20%_10%,rgba(37,99,235,0.35),transparent_60%),radial-gradient(500px_400px_at_90%_90%,rgba(99,102,241,0.25),transparent_60%)]" />
        <div className="relative">
          <Brand subtitle="Admin console" inverted />
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">Every laptop, every shift, one place.</h2>
          <ul className="mt-8 flex flex-col gap-4 text-sm text-slate-300">
            {features.map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">Restricted area. Administrators only.</p>
      </aside>

      <main className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Brand subtitle="Admin console" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Admin sign in</h1>
          <p className="mt-1.5 text-sm text-slate-500">Use the admin key configured on the server.</p>
          <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className={labelClass}>Admin key</span>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  type="password"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  required
                  autoFocus
                  autoComplete="current-password"
                  className={`${inputClass} h-11 pl-10`}
                />
              </div>
            </label>
            {error && <ErrorNote>{error}</ErrorNote>}
            <button
              type="submit"
              disabled={busy || !value.trim()}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Sign in
            </button>
            <p className="text-xs text-slate-500">You stay signed in until you close this tab.</p>
          </form>
        </div>
      </main>
    </div>
  );
}

// ============================================================================
// Shell
// ============================================================================

function AdminShell({ route, onSignOut, children }: { route: Route; onSignOut: () => void; children: ReactNode }) {
  const items: { label: string; icon: LucideIcon; to: Route; active: boolean }[] = [
    { label: 'Devices', icon: MonitorSmartphone, to: { name: 'admin' }, active: route.name === 'admin' || route.name === 'admin-device' },
    { label: 'Attendance', icon: CalendarCheck, to: { name: 'admin-attendance' }, active: route.name === 'admin-attendance' },
    { label: 'Shifts', icon: Clock4, to: { name: 'admin-shifts' }, active: route.name === 'admin-shifts' },
    { label: 'Locations', icon: MapPin, to: { name: 'admin-locations' }, active: route.name === 'admin-locations' },
    { label: 'App limits', icon: Hourglass, to: { name: 'admin-limits' }, active: route.name === 'admin-limits' },
  ];
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-0 z-20 flex flex-col gap-3 bg-slate-950 px-4 py-3 text-slate-300 lg:h-screen lg:px-4 lg:py-6">
        <div className="flex items-center justify-between lg:block lg:px-2">
          <Brand subtitle="Admin console" inverted />
          <button type="button" onClick={onSignOut} className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-slate-300 hover:bg-white/10 lg:hidden">
            <LogOut className="h-4 w-4" aria-hidden /> Sign out
          </button>
        </div>
        <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 lg:mt-6 lg:flex-col">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <a
                key={it.label}
                href={href(it.to)}
                aria-current={it.active ? 'page' : undefined}
                className={`inline-flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  it.active ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden /> {it.label}
              </a>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-auto hidden items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-400 hover:bg-white/5 hover:text-white lg:inline-flex"
        >
          <LogOut className="h-4 w-4" aria-hidden /> Sign out
        </button>
      </aside>
      <main className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}

// ============================================================================
// Devices
// ============================================================================

function DeviceListView({ api, onUnauthorized }: { api: AdminApi; onUnauthorized: () => void }) {
  const [data, setData] = useState<DeviceList | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      setData(await api.devices(query));
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      setError((err as Error).message);
    }
  }, [api, query, onUnauthorized]);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      void load();
      setNow(Date.now());
    }, 15_000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(id);
  }, [search]);

  const lookup = async (e: FormEvent) => {
    e.preventDefault();
    const serial = search.trim();
    if (!serial) return;
    setLookupError(null);
    try {
      const r = await api.device(serial);
      navigate({ name: 'admin-device', serial: r.device.serialNumber });
    } catch (err) {
      setLookupError((err as Error).message);
    }
  };

  const devices = data?.devices ?? [];

  return (
    <>
      <PageTitle
        title="Devices"
        subtitle="Look up a laptop by serial number to see its owner, attendance and activity."
        action={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden /> Refresh
          </button>
        }
      />

      <form onSubmit={lookup} className="flex flex-col gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLookupError(null);
            }}
            placeholder="Serial number (press Enter), or filter by name, email, department, computer"
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white pl-12 pr-28 text-sm shadow-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
            spellCheck={false}
          />
          <button type="submit" className="absolute right-2 top-1/2 inline-flex h-8 -translate-y-1/2 items-center rounded-xl bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800">
            Look up
          </button>
        </div>
        {lookupError && <ErrorNote>{lookupError}</ErrorNote>}
      </form>

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Registered laptops" value={data?.totals.registered ?? '—'} footer={query ? 'Matching the filter' : 'All registered laptops'} />
        <StatCard icon={Wifi} label="Online now" value={data?.totals.online ?? '—'} footer="Synced in the last 2 minutes" />
        <StatCard icon={Clock3} label="Active today" value={data ? formatDuration(data.totals.activeSeconds) : '—'} footer="Sum across listed laptops" />
        <StatCard icon={Coffee} label="Idle today" value={data ? formatDuration(data.totals.idleSeconds) : '—'} footer="Includes locked-screen time" />
      </div>

      <Card>
        <CardHeader icon={MonitorSmartphone} title="Registered laptops" subtitle={`${devices.length} laptop${devices.length === 1 ? '' : 's'} · click a row for details`} />
        {!data ? (
          <div className="flex items-center justify-center py-12 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading
          </div>
        ) : devices.length === 0 ? (
          <EmptyState
            icon={Laptop}
            title={query ? 'No laptops match' : 'No laptops registered yet'}
            body={query ? 'Try a different serial number, name or department.' : 'Employees register from the employee portal using their laptop serial number.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead className="text-left text-[11px] font-medium uppercase tracking-wide text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="px-5 py-2.5 font-medium">Serial number</th>
                  <th className="px-3 py-2.5 font-medium">Employee</th>
                  <th className="px-3 py-2.5 font-medium">Computer</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Last seen</th>
                  <th className="px-5 py-2.5 text-right font-medium">Active today</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id} onClick={() => navigate({ name: 'admin-device', serial: d.serialNumber })} className="cursor-pointer border-b border-slate-50 last:border-0 hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <a href={href({ name: 'admin-device', serial: d.serialNumber })} className="font-mono text-xs font-medium text-blue-700 hover:underline" onClick={(e) => e.stopPropagation()}>
                        {d.serialNumber}
                      </a>
                      {d.lastClockTamperAt && (
                        <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700" title="The laptop clock was changed">
                          <ShieldAlert className="h-3 w-3" aria-hidden /> Clock changed {formatRelative(d.lastClockTamperAt, now)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-medium text-slate-800">{d.employeeName}</p>
                      <p className="text-xs text-slate-500">{[d.department, d.employeeEmail].filter(Boolean).join(' · ') || '—'}</p>
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-mono text-xs text-slate-700">{d.hostname ?? '—'}</p>
                      <p className="max-w-[220px] truncate text-xs text-slate-500">{[d.manufacturer, d.model].filter(Boolean).join(' ') || '—'}</p>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge state={deviceState(d)} size="sm" />
                        {d.online && d.live?.appName && <span className="max-w-[160px] truncate text-xs text-slate-500">{d.live.appName}</span>}
                      </div>
                    </td>
                    <td className="tabular px-3 py-3 text-slate-600" title={formatDateTime(d.lastSeenAt)}>
                      {formatRelative(d.lastSeenAt, now)}
                    </td>
                    <td className="tabular whitespace-nowrap px-5 py-3 text-right font-medium text-slate-800">{formatDuration(d.today.activeSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

/** Day-by-day record of one laptop (every date, absent days included), with CSV download. */
function AttendanceHistoryPanel({ api, serial }: { api: AdminApi; serial: string }) {
  const todayStr = localDateString(new Date());
  const shiftDate = (d: string, days: number) => {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, dd + days)).toISOString().slice(0, 10);
  };
  const [from, setFrom] = useState(shiftDate(todayStr, -29));
  const [to, setTo] = useState(todayStr);
  const [history, setHistory] = useState<AttendanceHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .deviceAttendanceHistory(serial, from, to)
      .then((h) => !cancelled && (setHistory(h), setError(null)))
      .catch((err) => !cancelled && setError((err as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [api, serial, from, to]);

  const counts = useMemo(() => {
    const c: Partial<Record<DayStatus, number>> = {};
    for (const d of history?.days ?? []) c[d.status] = (c[d.status] ?? 0) + 1;
    return c;
  }, [history]);

  const downloadCsv = () => {
    if (!history) return;
    const esc = (v: unknown) => {
      const t = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const rows = [
      ['Date', 'Status', 'First check-in', 'Last check-out', 'Attended (h)', 'Required (h)', 'Active in shift (h)', 'Missed check-ins', 'Missed check-outs', 'Place', 'Shift'],
      ...history.days.map((d) => [
        d.date,
        d.status,
        d.firstCheckIn ? new Date(d.firstCheckIn).toLocaleTimeString() : '',
        d.lastCheckOut ? new Date(d.lastCheckOut).toLocaleTimeString() : '',
        (d.attendedSeconds / 3600).toFixed(2),
        (d.requiredSeconds / 3600).toFixed(2),
        (d.activeSecondsInWindow / 3600).toFixed(2),
        d.missedCheckIns,
        d.missedCheckOuts,
        d.place ?? '',
        d.shift ?? '',
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `attendance-${history.serialNumber}-${history.from}-to-${history.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Card>
      <CardHeader
        icon={CalendarCheck}
        title="Attendance history"
        subtitle={
          history
            ? `${counts.COMPLETE ?? 0} complete · ${counts.SHORT ?? 0} short · ${counts.MISSING ?? 0} missing punch · ${counts.ABSENT ?? 0} absent`
            : 'Every day is kept: absent days and forgotten punches included.'
        }
        action={
          <button
            type="button"
            onClick={downloadCsv}
            disabled={!history || history.days.length === 0}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Download CSV
          </button>
        }
      />
      <div className="flex flex-wrap items-end gap-3 px-5 pt-4">
        <label className="flex flex-col gap-1.5">
          <span className={labelClass}>From</span>
          <input type="date" className={inputClass} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={labelClass}>To</span>
          <input type="date" className={inputClass} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </label>
        {loading && <Loader2 className="mb-3 h-4 w-4 animate-spin text-slate-400" aria-hidden />}
      </div>
      <div className="p-5">
        {error ? (
          <ErrorNote>{error}</ErrorNote>
        ) : !history ? null : history.days.length === 0 ? (
          <p className="text-sm text-slate-500">No days in this range (the laptop was registered later).</p>
        ) : (
          <div className="max-h-[420px] overflow-auto rounded-xl border border-slate-100">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">In</th>
                  <th className="px-3 py-2 font-medium">Out</th>
                  <th className="px-3 py-2 font-medium">Attended</th>
                </tr>
              </thead>
              <tbody>
                {history.days.map((d) => (
                  <tr key={d.date} className="border-t border-slate-100">
                    <td className="tabular px-3 py-2 text-slate-800">{d.date}</td>
                    <td className="px-3 py-2">
                      <DayStatusPill status={d.status} />
                    </td>
                    <td className="tabular px-3 py-2 text-slate-700">
                      {d.firstCheckIn ? formatTime(d.firstCheckIn) : d.missedCheckIns > 0 ? <span className="text-orange-700">Missed</span> : '—'}
                    </td>
                    <td className="tabular px-3 py-2 text-slate-700">
                      {d.lastCheckOut ? formatTime(d.lastCheckOut) : d.missedCheckOuts > 0 ? <span className="text-orange-700">Missed</span> : '—'}
                    </td>
                    <td className="tabular px-3 py-2 text-slate-700">
                      {formatDuration(d.attendedSeconds)}
                      {d.requiredSeconds > 0 && <span className="text-slate-400"> / {formatDuration(d.requiredSeconds)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}

function DeviceAttendancePanel({ api, serial, date }: { api: AdminApi; serial: string; date: string }) {
  const [report, setReport] = useState<AttendanceReport | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [locations, setLocations] = useState<WorkLocation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, s, l] = await Promise.all([api.deviceAttendance(serial, date), api.shifts(), api.locations()]);
      setReport(r);
      setShifts(s.shifts);
      setLocations(l.locations);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [api, serial, date]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [load]);

  const assign = async (body: { shiftId?: string | null; locationId?: string | null }) => {
    setSaving(true);
    try {
      await api.assign(serial, body);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const defaultShift = shifts.find((s) => s.isDefault);
  const pct = report && report.requiredSeconds > 0 ? Math.min(100, (report.attendedSeconds / report.requiredSeconds) * 100) : 0;

  return (
    <Card>
      <CardHeader
        icon={CalendarCheck}
        title="Attendance & shift"
        subtitle="Check-in and check-out are only accepted inside the assigned work place."
        action={report && <DayStatusPill status={report.status} />}
      />
      <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className={labelClass}>Shift</span>
            <select
              className={inputClass}
              disabled={saving}
              value={report?.assignment?.shiftId ?? ''}
              onChange={(e) => void assign({ shiftId: e.target.value || null })}
            >
              <option value="">{defaultShift ? `Default (${defaultShift.name})` : 'No shift'}</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.windowStart}–{s.windowEnd} · {formatDuration(s.requiredMinutes * 60)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={labelClass}>Work place</span>
            <select
              className={inputClass}
              disabled={saving}
              value={report?.assignment?.locationId ?? ''}
              onChange={(e) => void assign({ locationId: e.target.value || null })}
            >
              <option value="">Any work place</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} · {l.radiusMeters} m
                </option>
              ))}
            </select>
          </label>
          {(shifts.length === 0 || locations.length === 0) && (
            <p className="text-xs text-slate-500">
              {shifts.length === 0 && (
                <>
                  No shifts yet: <a className="font-medium text-blue-700 hover:underline" href={href({ name: 'admin-shifts' })}>create one</a>.{' '}
                </>
              )}
              {locations.length === 0 && (
                <>
                  No work places yet: <a className="font-medium text-blue-700 hover:underline" href={href({ name: 'admin-locations' })}>add one</a>.
                </>
              )}
            </p>
          )}
          {error && <ErrorNote>{error}</ErrorNote>}
        </div>

        <div className="flex flex-col gap-4">
          {report?.shift ? (
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="tabular text-2xl font-semibold tracking-tight text-slate-900">
                  {formatDuration(report.attendedSeconds)}
                  <span className="text-base font-medium text-slate-400"> / {formatDuration(report.requiredSeconds)}</span>
                </span>
                <span className="text-xs text-slate-500">
                  {report.shift.name} · {formatHHMM(report.shift.windowStart)}–{formatHHMM(report.shift.windowEnd)} · {formatWorkDays(report.shift.workDays)}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                <div className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-[var(--color-series)]'}`} style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Checked-in time inside the shift window · active computer time in window {formatDuration(report.activeSecondsInWindow)}
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No shift applies to this laptop. Check-ins are still recorded.</p>
          )}
          {report && report.sessions.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-slate-100">
              <table className="w-full min-w-[480px] text-sm">
                <thead className="bg-slate-50/70 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Check-in</th>
                    <th className="px-3 py-2 font-medium">Check-out</th>
                    <th className="px-3 py-2 font-medium">Place</th>
                  </tr>
                </thead>
                <tbody>
                  {report.sessions.map((s) => (
                    <tr key={s.id} className="border-t border-slate-100">
                      <td className="tabular px-3 py-2 text-slate-800">
                        {s.checkInAt && !s.missedCheckIn ? formatTime(s.checkInAt) : <span className="font-medium text-orange-700">Missed</span>}
                      </td>
                      <td className="tabular px-3 py-2 text-slate-800">
                        {s.missedCheckOut ? (
                          <span className="font-medium text-orange-700">Missed</span>
                        ) : s.checkOutAt ? (
                          formatTime(s.checkOutAt)
                        ) : (
                          <span className="font-medium text-blue-700">checked in</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-500">
                        {s.checkInPlace ?? s.checkOutPlace}
                        {s.checkInDistance !== null ? ` (${s.checkInDistance} m)` : ''}
                        {(s.checkInMethod ?? s.checkOutMethod) === 'wifi' && ' · office Wi-Fi'}
                        {s.checkOutPlace?.startsWith('Auto') && <span className="ml-1 font-medium text-rose-700">· {s.checkOutPlace}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            report && <p className="text-sm text-slate-500">No check-ins on this day.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

function IncidentsPanel({ api, serial }: { api: AdminApi; serial: string }) {
  const [incidents, setIncidents] = useState<Incident[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .incidents(serial)
        .then((r) => !cancelled && setIncidents(r.incidents))
        .catch(() => {});
    void load();
    const id = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [api, serial]);
  if (!incidents || incidents.length === 0) return null;
  return (
    <Card className="border-rose-200">
      <CardHeader icon={ShieldAlert} title="Security alerts" subtitle="The laptop clock was changed or is wrong. Attendance always uses server time." />
      <ul className="divide-y divide-slate-100">
        {incidents.map((i) => (
          <li key={i.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900">{i.type === 'CLOCK_CHANGED' ? 'Date/time changed on the laptop' : 'Laptop date/time is wrong'}</p>
              <p className="text-xs text-slate-500">{i.detail}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2 text-xs">
              {i.autoCheckedOut && <span className="rounded-md bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">Auto checked out</span>}
              <span className="tabular text-slate-500">{formatDateTime(i.at)}</span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function DeviceDetailView({ api, serial, onUnauthorized }: { api: AdminApi; serial: string; onUnauthorized: () => void }) {
  const [detail, setDetail] = useState<DeviceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const timezone = detail?.device.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = useMemo(() => todayInZone(timezone), [timezone]);
  const [date, setDate] = useState(() => todayInZone(Intl.DateTimeFormat().resolvedOptions().timeZone));

  const loadDetail = useCallback(async () => {
    try {
      setDetail(await api.device(serial));
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      setError((err as Error).message);
    }
  }, [api, serial, onUnauthorized]);

  useEffect(() => {
    void loadDetail();
    const id = setInterval(() => void loadDetail(), 15_000);
    return () => clearInterval(id);
  }, [loadDetail]);

  const fetcher = useCallback((d: string) => Promise.all([api.summary(serial, d), api.timeline(serial, d)]), [api, serial]);
  const day = useDayData(detail ? serial : null, date, today, fetcher, 30_000);

  const run = async (label: string, confirmText: string | null, action: () => Promise<unknown>, after?: () => void) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(label);
    try {
      await action();
      if (after) after();
      else await loadDetail();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const back = (
    <a href={href({ name: 'admin' })} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900">
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> All devices
    </a>
  );

  if (error && !detail) {
    return (
      <>
        {back}
        <Card>
          <EmptyState icon={Search} title="Laptop not found" body={error} />
        </Card>
      </>
    );
  }

  const d = detail?.device;
  return (
    <>
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          {back}
          <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900">
            {d?.employeeName ?? 'Loading…'}
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-600">{serial}</span>
            {d && <StatusBadge state={deviceState(d)} size="sm" />}
          </h1>
        </div>
        <DatePicker date={date} today={today} onChange={setDate} />
      </section>

      {error && <ErrorNote>{error}</ErrorNote>}

      {d && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader icon={Users} title="Employee" />
            <dl className="divide-y divide-slate-100 px-5 py-2">
              <InfoRow label="Name" value={d.employeeName} />
              <InfoRow label="Email" value={d.employeeEmail} />
              <InfoRow label="Department" value={d.department} />
              <InfoRow label="Windows user" value={d.windowsUser} />
              <InfoRow label="Registered" value={formatDateTime(d.registeredAt)} />
            </dl>
          </Card>
          <Card>
            <CardHeader icon={Laptop} title="Laptop" />
            <dl className="divide-y divide-slate-100 px-5 py-2">
              <InfoRow label="Serial number" value={d.serialNumber} mono />
              {d.detectedSerial && <InfoRow label="Firmware serial" value={<span className="text-amber-700">{d.detectedSerial}</span>} mono />}
              <InfoRow label="Model" value={[d.manufacturer, d.model].filter(Boolean).join(' ')} />
              <InfoRow label="Computer name" value={d.hostname} mono />
              <InfoRow label="OS" value={d.osVersion} />
              <InfoRow label="Time zone" value={d.timezone} />
            </dl>
          </Card>
          <Card>
            <CardHeader icon={Wifi} title="Connection" />
            <dl className="divide-y divide-slate-100 px-5 py-2">
              <InfoRow label="Status" value={<StatusBadge state={deviceState(d)} size="sm" />} />
              <InfoRow label="Current app" value={d.live?.appName} />
              <InfoRow label="Last seen" value={d.lastSeenAt ? `${formatRelative(d.lastSeenAt)} · ${formatDateTime(d.lastSeenAt)}` : 'Never'} />
              <InfoRow
                label="Laptop clock"
                value={
                  d.clockSkewMs === null ? null : Math.abs(d.clockSkewMs) > 5 * 60_000 ? (
                    <span className="font-medium text-rose-700">Wrong by {formatDuration(Math.abs(d.clockSkewMs) / 1000)}</span>
                  ) : (
                    <span className="text-emerald-700">Correct</span>
                  )
                }
              />
              <InfoRow label="Agent" value={d.agentVersion ? `v${d.agentVersion}` : null} />
            </dl>
            <div className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-4">
              {d.status === 'active' && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => run('disable', `Disable ${d.serialNumber}? Its data is no longer accepted until you enable it again.`, () => api.update(d.serialNumber, { status: 'disabled' }))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Ban className="h-3.5 w-3.5" aria-hidden /> Disable
                </button>
              )}
              {d.status === 'disabled' && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => run('enable', null, () => api.update(d.serialNumber, { status: 'active' }))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Enable
                </button>
              )}
              {d.status !== 'released' && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => run('release', `Release ${d.serialNumber}? The laptop is unlinked and can be registered again. History is kept.`, () => api.release(d.serialNumber))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Unplug className="h-3.5 w-3.5" aria-hidden /> Release
                </button>
              )}
              <button
                type="button"
                disabled={!!busy}
                onClick={() => run('delete', `Permanently delete ${d.serialNumber} and all of its data? This cannot be undone.`, () => api.remove(d.serialNumber), () => navigate({ name: 'admin' }))}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                {busy === 'delete' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />} Delete
              </button>
            </div>
          </Card>
        </div>
      )}

      {d && <IncidentsPanel api={api} serial={d.serialNumber} />}
      {d && <DeviceAttendancePanel api={api} serial={d.serialNumber} date={date} />}
      {d && <AttendanceHistoryPanel api={api} serial={d.serialNumber} />}
      {d && <LimitsManager api={api} serial={d.serialNumber} date={date} />}
      {day.error && <ErrorNote>{day.error}</ErrorNote>}
      {detail && <ActivityReport date={date} summary={day.summary} timeline={day.timeline} loading={day.loading} />}
    </>
  );
}

// ============================================================================
// Attendance overview
// ============================================================================

function AttendanceView({ api }: { api: AdminApi }) {
  const today = localDateString();
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    const load = () =>
      api
        .attendance(date)
        .then((r) => !cancelled && (setRows(r.rows), setError(null)))
        .catch((err) => !cancelled && setError((err as Error).message));
    void load();
    const id = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [api, date]);

  const count = (fn: (r: AttendanceRow) => boolean) => rows?.filter(fn).length ?? 0;

  return (
    <>
      <PageTitle title="Attendance" subtitle="Check-ins, check-outs and shift hours for every laptop." action={<DatePicker date={date} today={today} onChange={setDate} />} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={CheckCircle2} label="Checked in now" value={rows ? count((r) => r.checkedIn) : '—'} footer="Currently inside a session" />
        <StatCard icon={CalendarCheck} label="Hours complete" value={rows ? count((r) => r.status === 'COMPLETE') : '—'} footer="Met the required shift hours" />
        <StatCard icon={Clock3} label="Short hours" value={rows ? count((r) => r.status === 'SHORT') : '—'} footer="Shift ended before the required hours" />
        <StatCard icon={AlertTriangle} label="Missing punch" value={rows ? count((r) => r.status === 'MISSING') : '—'} footer="Forgot to check in or check out" />
        <StatCard icon={AlertTriangle} label="Absent" value={rows ? count((r) => r.status === 'ABSENT') : '—'} footer="No check-in or check-out" />
      </div>
      <Card>
        <CardHeader icon={CalendarCheck} title="Daily attendance" subtitle="Hours count only between the shift's start and end time" />
        {!rows ? (
          <div className="flex items-center justify-center py-12 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Users} title="No laptops registered" body="Attendance appears once employees register their laptops." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="text-left text-[11px] font-medium uppercase tracking-wide text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="px-5 py-2.5 font-medium">Employee</th>
                  <th className="px-3 py-2.5 font-medium">Shift</th>
                  <th className="px-3 py-2.5 font-medium">First in</th>
                  <th className="px-3 py-2.5 font-medium">Last out</th>
                  <th className="px-3 py-2.5 font-medium">Hours</th>
                  <th className="px-5 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const pct = r.requiredSeconds > 0 ? Math.min(100, (r.attendedSeconds / r.requiredSeconds) * 100) : 0;
                  return (
                    <tr key={r.device.id} onClick={() => navigate({ name: 'admin-device', serial: r.device.serialNumber })} className="cursor-pointer border-b border-slate-50 last:border-0 hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-800">{r.device.employeeName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{r.device.serialNumber}</p>
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">{r.shift ? `${r.shift.name} · ${r.shift.windowStart}–${r.shift.windowEnd}` : '—'}</td>
                      <td className="tabular px-3 py-3 text-slate-700">{r.firstCheckIn ? formatTime(r.firstCheckIn) : r.missedCheckIns ? <span className="text-orange-700">Missed</span> : '—'}</td>
                      <td className="tabular px-3 py-3 text-slate-700">{r.checkedIn ? <span className="font-medium text-blue-700">checked in</span> : r.lastCheckOut ? formatTime(r.lastCheckOut) : r.missedCheckOuts ? <span className="text-orange-700">Missed</span> : '—'}</td>
                      <td className="px-3 py-3">
                        <p className="tabular text-slate-800">
                          {formatDuration(r.attendedSeconds)}
                          {r.requiredSeconds > 0 && <span className="text-slate-400"> / {formatDuration(r.requiredSeconds)}</span>}
                        </p>
                        {r.requiredSeconds > 0 && (
                          <div className="mt-1 h-1 w-28 overflow-hidden rounded-full bg-slate-100">
                            <div className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-[var(--color-series)]'}`} style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <DayStatusPill status={r.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

// ============================================================================
// Shifts
// ============================================================================

const emptyShift: ShiftInput = { name: '', windowStart: '09:00', windowEnd: '21:00', requiredMinutes: 480, workDays: [1, 2, 3, 4, 5], isDefault: false };

function ShiftForm({ initial, onSave, onCancel }: { initial: ShiftInput; onSave: (s: ShiftInput) => Promise<void>; onCancel?: () => void }) {
  const [s, setS] = useState<ShiftInput>(initial);
  const [hours, setHours] = useState(String(Math.floor(initial.requiredMinutes / 60)));
  const [minutes, setMinutes] = useState(String(initial.requiredMinutes % 60));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...s, requiredMinutes: Math.max(0, Math.round(Number(hours) || 0)) * 60 + Math.max(0, Math.round(Number(minutes) || 0)) });
      if (!onCancel) {
        setS(emptyShift);
        setHours('8');
        setMinutes('0');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleDay = (d: number) => setS({ ...s, workDays: s.workDays.includes(d) ? s.workDays.filter((x) => x !== d) : [...s.workDays, d] });

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
        <span className={labelClass}>Shift name</span>
        <input className={inputClass} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} required maxLength={60} placeholder="e.g. Day shift" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>Window starts</span>
        <input className={`${inputClass} tabular`} type="time" value={s.windowStart} onChange={(e) => setS({ ...s, windowStart: e.target.value })} required />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>Window ends</span>
        <input className={`${inputClass} tabular`} type="time" value={s.windowEnd} onChange={(e) => setS({ ...s, windowEnd: e.target.value })} required />
      </label>
      <div className="flex flex-col gap-1.5">
        <span className={labelClass}>Hours to complete</span>
        <div className="flex gap-2">
          <label className="relative flex-1">
            <input className={`${inputClass} tabular pr-8`} type="number" min={0} max={24} value={hours} onChange={(e) => setHours(e.target.value)} required aria-label="Hours" />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">h</span>
          </label>
          <label className="relative flex-1">
            <input className={`${inputClass} tabular pr-8`} type="number" min={0} max={59} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutes" />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">m</span>
          </label>
        </div>
      </div>
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <span className={labelClass}>Working days</span>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => toggleDay(d)}
              aria-pressed={s.workDays.includes(d)}
              className={`h-9 w-12 rounded-lg border text-xs font-medium transition ${s.workDays.includes(d) ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {WEEKDAYS[d]}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
        <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={s.isDefault} onChange={(e) => setS({ ...s, isDefault: e.target.checked })} />
        Default for laptops without a shift
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" disabled={busy} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : onCancel ? null : <Plus className="h-4 w-4" aria-hidden />}
          {onCancel ? 'Save' : 'Create shift'}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
        )}
      </div>
      {error && (
        <div className="sm:col-span-2 lg:col-span-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </form>
  );
}

function ShiftsView({ api }: { api: AdminApi }) {
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.shifts().then((r) => setShifts(r.shifts)).catch((err) => setError((err as Error).message)), [api]);
  useEffect(() => void load(), [load]);

  return (
    <>
      <PageTitle title="Shifts" subtitle="Employees may work any time inside the window but must complete the required hours. Assign a shift on each laptop's page." />
      <Card>
        <CardHeader icon={Plus} title="New shift" subtitle="Example: window 09:00–21:00 with 8 hours to complete" />
        <div className="p-5">
          <ShiftForm initial={{ ...emptyShift, isDefault: shifts?.length === 0 }} onSave={async (s) => void (await api.createShift(s), await load())} />
        </div>
      </Card>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card>
        <CardHeader icon={Clock4} title="All shifts" subtitle={shifts ? `${shifts.length} shift${shifts.length === 1 ? '' : 's'}` : undefined} />
        {!shifts ? (
          <div className="flex items-center justify-center py-10 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading
          </div>
        ) : shifts.length === 0 ? (
          <EmptyState icon={Clock4} title="No shifts yet" body="Create a shift above, then assign it to laptops." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {shifts.map((s) =>
              editing === s.id ? (
                <li key={s.id} className="bg-slate-50/60 p-5">
                  <ShiftForm
                    initial={s}
                    onCancel={() => setEditing(null)}
                    onSave={async (input) => {
                      await api.updateShift(s.id, input);
                      setEditing(null);
                      await load();
                    }}
                  />
                </li>
              ) : (
                <li key={s.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                      {s.name}
                      {s.isDefault && <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-blue-700">Default</span>}
                    </p>
                    <p className="text-sm text-slate-600">
                      {formatHHMM(s.windowStart)} – {formatHHMM(s.windowEnd)} · <span className="font-medium">{formatDuration(s.requiredMinutes * 60)}</span> to complete · {formatWorkDays(s.workDays)}
                    </p>
                    <p className="text-xs text-slate-500">{s.deviceCount ?? 0} laptop{s.deviceCount === 1 ? '' : 's'} assigned</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setEditing(s.id)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                      <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => window.confirm(`Delete the "${s.name}" shift? Laptops using it fall back to the default shift.`) && void api.deleteShift(s.id).then(load).catch((err) => setError((err as Error).message))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      aria-label={`Delete ${s.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </Card>
    </>
  );
}

// ============================================================================
// Locations
// ============================================================================

const emptyLocation: LocationInput = { name: '', address: null, latitude: 0, longitude: 0, radiusMeters: 150, active: true, wifiBssids: [] };

const MAC_IN_TEXT = /\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\b/gi;

/** MAC addresses in pasted text (nmcli / netsh output, one per line, comma separated...). */
function bssidsIn(text: string): string[] {
  return [...new Set((text.match(MAC_IN_TEXT) ?? []).map((m) => m.toLowerCase().replace(/-/g, ':')))];
}

function LocationForm({ initial, onSave, onCancel }: { initial: LocationInput; onSave: (l: LocationInput) => Promise<void>; onCancel?: () => void }) {
  const [name, setName] = useState(initial.name);
  const [address, setAddress] = useState(initial.address ?? '');
  const [lat, setLat] = useState(initial.latitude ? String(initial.latitude) : '');
  const [lng, setLng] = useState(initial.longitude ? String(initial.longitude) : '');
  const [radius, setRadius] = useState(String(initial.radiusMeters));
  const [wifiText, setWifiText] = useState((initial.wifiBssids ?? []).join('\n'));
  const wifiFound = bssidsIn(wifiText);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setError('This browser cannot read your location. Enter the coordinates manually.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLat(p.coords.latitude.toFixed(6));
        setLng(p.coords.longitude.toFixed(6));
        setLocating(false);
      },
      (e) => {
        setError(`Could not read your location: ${e.message}. Enter the coordinates manually.`);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (!lat || !lng || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      setError('Enter a valid latitude and longitude, or use "Use my location".');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave({
        name: name.trim(),
        address: address.trim() || null,
        latitude,
        longitude,
        radiusMeters: Math.round(Number(radius) || 150),
        active: initial.active,
        wifiBssids: wifiFound,
      });
      if (!onCancel) {
        setName('');
        setAddress('');
        setLat('');
        setLng('');
        setRadius('150');
        setWifiText('');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
      <label className="flex flex-col gap-1.5 lg:col-span-2">
        <span className={labelClass}>Place name</span>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="e.g. STL" />
      </label>
      <label className="flex flex-col gap-1.5 lg:col-span-4">
        <span className={labelClass}>Address (optional)</span>
        <input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={160} placeholder="Building, street, city" />
      </label>
      <label className="flex flex-col gap-1.5 lg:col-span-2">
        <span className={labelClass}>Latitude</span>
        <input className={`${inputClass} tabular font-mono`} inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="24.880045" />
      </label>
      <label className="flex flex-col gap-1.5 lg:col-span-2">
        <span className={labelClass}>Longitude</span>
        <input className={`${inputClass} tabular font-mono`} inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="67.079679" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>Radius (m)</span>
        <input className={`${inputClass} tabular`} type="number" min={25} max={5000} value={radius} onChange={(e) => setRadius(e.target.value)} required />
      </label>
      <div className="flex items-end">
        <button type="button" onClick={useMyLocation} disabled={locating} className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          {locating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Crosshair className="h-4 w-4" aria-hidden />} Use my location
        </button>
      </div>
      <label className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-6">
        <span className={labelClass}>Office Wi-Fi (optional)</span>
        <textarea
          className={`${inputClass} h-24 py-2 font-mono text-xs`}
          value={wifiText}
          onChange={(e) => setWifiText(e.target.value)}
          spellCheck={false}
          placeholder={'Paste the output of "nmcli -f SSID,BSSID dev wifi" (Linux) or "netsh wlan show networks mode=bssid" (Windows) from a laptop in the office.'}
        />
        <span className="text-xs text-slate-500">
          {wifiFound.length > 0 ? `${wifiFound.length} access point${wifiFound.length === 1 ? '' : 's'} found. ` : ''}
          Laptops that cannot read their position (e.g. Linux) may check in when they see one of these networks. Networks are also learned automatically from laptops checked in here by location.
        </span>
      </label>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-6">
        <button type="submit" disabled={busy} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : onCancel ? null : <Plus className="h-4 w-4" aria-hidden />}
          {onCancel ? 'Save' : 'Add place'}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
        )}
        <p className="text-xs text-slate-500">Check-in is accepted within the radius (plus up to 100 m for location accuracy).</p>
      </div>
      {error && (
        <div className="sm:col-span-2 lg:col-span-6">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </form>
  );
}

function LocationsView({ api }: { api: AdminApi }) {
  const [locations, setLocations] = useState<WorkLocation[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.locations().then((r) => setLocations(r.locations)).catch((err) => setError((err as Error).message)), [api]);
  useEffect(() => void load(), [load]);

  return (
    <>
      <PageTitle title="Locations" subtitle="Work places where employees may check in and check out. Assign a place to a laptop on its page, or leave it on 'Any work place'." />
      <Card>
        <CardHeader icon={Plus} title="New work place" />
        <div className="p-5">
          <LocationForm initial={emptyLocation} onSave={async (l) => void (await api.createLocation(l), await load())} />
        </div>
      </Card>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card>
        <CardHeader icon={MapPin} title="All work places" subtitle={locations ? `${locations.length} place${locations.length === 1 ? '' : 's'}` : undefined} />
        {!locations ? (
          <div className="flex items-center justify-center py-10 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading
          </div>
        ) : locations.length === 0 ? (
          <EmptyState icon={MapPin} title="No work places yet" body="Add a place above. Employees cannot check in until at least one exists." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {locations.map((l) =>
              editing === l.id ? (
                <li key={l.id} className="bg-slate-50/60 p-5">
                  <LocationForm
                    initial={l}
                    onCancel={() => setEditing(null)}
                    onSave={async (input) => {
                      await api.updateLocation(l.id, input);
                      setEditing(null);
                      await load();
                    }}
                  />
                </li>
              ) : (
                <li key={l.id} className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${l.active ? '' : 'opacity-60'}`}>
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600">
                      <MapPin className="h-4 w-4" aria-hidden />
                    </span>
                    <div>
                      <p className="flex items-center gap-2 font-medium text-slate-900">
                        {l.name}
                        {!l.active && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600">Inactive</span>}
                      </p>
                      {l.address && <p className="text-sm text-slate-600">{l.address}</p>}
                      <p className="font-mono text-xs text-slate-500">
                        {l.latitude.toFixed(6)}, {l.longitude.toFixed(6)} · radius {l.radiusMeters} m ·{' '}
                        <a className="font-sans text-blue-700 hover:underline" href={`https://www.openstreetmap.org/?mlat=${l.latitude}&mlon=${l.longitude}#map=18/${l.latitude}/${l.longitude}`} target="_blank" rel="noreferrer">
                          view map
                        </a>
                      </p>
                      <p className="text-xs text-slate-500">{l.deviceCount ?? 0} laptop{l.deviceCount === 1 ? '' : 's'} assigned</p>
                      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                        <Wifi className="h-3.5 w-3.5" aria-hidden />
                        {(l.wifiBssids?.length ?? 0) + (l.learnedWifi?.trusted ?? 0) === 0
                          ? 'No office Wi-Fi yet'
                          : `${l.wifiBssids?.length ?? 0} Wi-Fi added · ${l.learnedWifi?.trusted ?? 0} learned`}
                        {(l.learnedWifi?.total ?? 0) > (l.learnedWifi?.trusted ?? 0) && ` (${(l.learnedWifi?.total ?? 0) - (l.learnedWifi?.trusted ?? 0)} waiting for a 2nd laptop)`}
                        {(l.learnedWifi?.total ?? 0) > 0 && (
                          <button
                            type="button"
                            className="text-blue-700 hover:underline"
                            onClick={() =>
                              window.confirm(`Forget the Wi-Fi networks learned for ${l.name}?`) &&
                              void api.updateLocation(l.id, { clearLearnedWifi: true }).then(load).catch((err) => setError((err as Error).message))
                            }
                          >
                            forget learned
                          </button>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setEditing(l.id)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                      <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void api.updateLocation(l.id, { active: !l.active }).then(load).catch((err) => setError((err as Error).message))}
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {l.active ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.confirm(`Delete ${l.name}? Laptops assigned to it will accept any work place.`) && void api.deleteLocation(l.id).then(load).catch((err) => setError((err as Error).message))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      aria-label={`Delete ${l.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </Card>
    </>
  );
}

// ============================================================================
// Entry
// ============================================================================

/** Admin entry point (#/admin): separate login and console layout. */
export function AdminConsole({ route }: { route: Route }) {
  const { key, setKey } = useAdminKey();
  const api = useMemo(() => (key ? adminApi(key) : null), [key]);
  const signOut = useCallback(() => setKey(null), [setKey]);
  if (!api) return <AdminLogin onLogin={setKey} />;
  return (
    <AdminShell route={route} onSignOut={signOut}>
      {route.name === 'admin-device' ? (
        <DeviceDetailView key={route.serial} api={api} serial={route.serial} onUnauthorized={signOut} />
      ) : route.name === 'admin-attendance' ? (
        <AttendanceView api={api} />
      ) : route.name === 'admin-shifts' ? (
        <ShiftsView api={api} />
      ) : route.name === 'admin-locations' ? (
        <LocationsView api={api} />
      ) : route.name === 'admin-limits' ? (
        <>
          <PageTitle title="App limits" subtitle="Limits here apply to every laptop. To limit one laptop, open it from Devices." />
          <LimitsManager api={api} />
        </>
      ) : (
        <DeviceListView api={api} onUnauthorized={signOut} />
      )}
    </AdminShell>
  );
}
