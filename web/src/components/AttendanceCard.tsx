import { AlertTriangle, CheckCircle2, Clock4, Loader2, LogIn, LogOut, MapPin } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { agentApi, type AttendanceReport } from '../api';
import { formatDuration, formatTime } from '../format';
import { DayStatusPill, formatHHMM, formatWorkDays } from './attendanceUi';
import { Card } from './ui';

/** Employee check-in / check-out. The location is read from the OS (Windows Location / Linux Wi-Fi positioning) by the agent and verified by the server. */
export function AttendanceCard({ date, today }: { date: string; today: string }) {
  const [report, setReport] = useState<AttendanceReport | null>(null);
  const [busy, setBusy] = useState<'in' | 'out' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      setReport(await agentApi.attendance(date));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [date]);

  useEffect(() => {
    setReport(null);
    setError(null);
    setNotice(null);
    void load();
    const id = setInterval(() => void load(), 30_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(id);
      clearInterval(tick);
    };
  }, [load]);

  const punch = async (kind: 'in' | 'out') => {
    if (
      kind === 'out' &&
      report &&
      !report.checkedIn &&
      !window.confirm('You did not check in today. Record a check-out only? The day will be marked "Missing punch".')
    ) {
      return;
    }
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const r = kind === 'in' ? await agentApi.checkIn() : await agentApi.checkOut();
      setReport(r.report);
      setNotice(`${kind === 'in' ? 'Checked in' : 'Checked out'} at ${r.place ?? 'your work place'} · ${formatTime(new Date())}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const isToday = date === today;
  const shift = report?.shift ?? null;
  // Live: add the running session to attended time.
  const liveExtra = report?.checkedIn && report.openSince && isToday ? Math.max(0, (Math.min(now, Date.parse(report.window.end)) - Math.max(Date.parse(report.openSince), Date.parse(report.window.start))) / 1000) : 0;
  const closedSeconds = report
    ? report.sessions.reduce((n, s) => {
        if (!s.checkOutAt || !s.checkInAt || s.missedCheckIn || s.missedCheckOut) return n;
        const start = Math.max(Date.parse(s.checkInAt), Date.parse(report.window.start));
        const end = Math.min(Date.parse(s.checkOutAt), Date.parse(report.window.end));
        return n + Math.max(0, (end - start) / 1000);
      }, 0)
    : 0;
  const attended = report ? (report.checkedIn && isToday ? closedSeconds + liveExtra : report.attendedSeconds) : 0;
  const required = report?.requiredSeconds ?? 0;
  const pct = required > 0 ? Math.min(100, (attended / required) * 100) : 0;

  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        {/* Left: action */}
        <div className="flex flex-col gap-4 border-b border-slate-100 p-5 lg:border-b-0 lg:border-r">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Attendance</p>
              <p className="mt-1 text-lg font-semibold text-slate-900">
                {report?.checkedIn ? 'You are checked in' : isToday ? 'You are checked out' : 'Attendance on this day'}
              </p>
              {report?.checkedIn && report.openSince && <p className="text-sm text-slate-500">Since {formatTime(report.openSince)}</p>}
            </div>
            {report && <DayStatusPill status={report.status} />}
          </div>

          {isToday && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void punch('in')}
                disabled={!!busy || !report || report.checkedIn}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
              >
                {busy === 'in' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogIn className="h-4 w-4" aria-hidden />}
                {busy === 'in' ? 'Checking location…' : 'Check in'}
              </button>
              <button
                type="button"
                onClick={() => void punch('out')}
                // Without an open check-in, a check-out is still allowed once per day (forgot to check in).
                disabled={!!busy || !report || (!report.checkedIn && report.sessions.length > 0)}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
              >
                {busy === 'out' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4" aria-hidden />}
                {busy === 'out' ? 'Checking location…' : 'Check out'}
              </button>
            </div>
          )}

          {error && (
            <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {error}
            </p>
          )}
          {notice && !error && (
            <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {notice}
            </p>
          )}
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {report?.place ? (
              <span>
                Work place: <span className="font-medium text-slate-700">{report.place.name}</span>. Check-in and check-out are only accepted there. Times are taken from the server.
              </span>
            ) : (
              'Check-in and check-out are only accepted at your work place. Times are taken from the server.'
            )}
          </p>
        </div>

        {/* Right: shift progress */}
        <div className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <Clock4 className="h-4 w-4 text-slate-400" aria-hidden />
              {shift ? `${shift.name} · ${formatHHMM(shift.windowStart)}–${formatHHMM(shift.windowEnd)}` : 'No shift assigned'}
            </p>
            {shift && <span className="text-xs text-slate-500">{formatWorkDays(shift.workDays)}</span>}
          </div>
          {shift ? (
            <>
              <div>
                <div className="flex items-baseline justify-between">
                  <span className="tabular text-2xl font-semibold tracking-tight text-slate-900">
                    {formatDuration(attended)}
                    <span className="text-base font-medium text-slate-400"> / {formatDuration(required)}</span>
                  </span>
                  <span className="tabular text-sm text-slate-500">{Math.round(pct)}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Shift hours completed">
                  <div className={`h-full rounded-full transition-[width] duration-700 ${pct >= 100 ? 'bg-emerald-500' : 'bg-[var(--color-series)]'}`} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  {pct >= 100
                    ? 'Required hours completed for today.'
                    : `${formatDuration(Math.max(0, required - attended))} left · counted between ${formatHHMM(shift.windowStart)} and ${formatHHMM(shift.windowEnd)}`}
                </p>
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">Your administrator has not assigned a shift. Check-ins are still recorded.</p>
          )}

          {report && report.sessions.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
              {report.sessions.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="tabular text-slate-800">
                    {s.checkInAt && !s.missedCheckIn ? formatTime(s.checkInAt) : <span className="font-medium text-orange-700">Missed check-in</span>} –{' '}
                    {s.missedCheckOut ? (
                      <span className="font-medium text-orange-700">Missed check-out</span>
                    ) : s.checkOutAt ? (
                      formatTime(s.checkOutAt)
                    ) : (
                      <span className="font-medium text-blue-700">now</span>
                    )}
                  </span>
                  <span className="truncate text-xs text-slate-500">
                    {(s.checkInPlace ?? s.checkOutPlace ?? '').startsWith('Auto') ? '' : (s.checkInPlace ?? s.checkOutPlace)}
                    {(s.checkInMethod ?? s.checkOutMethod) === 'wifi' ? ' · via office Wi-Fi' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
