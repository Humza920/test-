import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CloudOff,
  CloudUpload,
  Cpu,
  KeyRound,
  Loader2,
  LogOut,
  PlugZap,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { agentApi, PORTAL_URL, SERVED_BY_AGENT, serverApi, SERVER_URL_FOR_AGENT, type DeviceIdentity, type PublicPlace, type Status, type SyncStatus } from '../api';
import { SearchSelect } from '../components/SearchSelect';
import { ActivityReport } from '../components/ActivityReport';
import { Brand } from '../components/Brand';
import { DatePicker } from '../components/DatePicker';
import { MyLimits } from '../components/MyLimits';
import { AttendanceCard } from '../components/AttendanceCard';
import { StatusBadge } from '../components/StatusBadge';
import { Card } from '../components/ui';
import { formatClock, formatRelative } from '../format';
import { useDayData } from '../useDayData';

const SESSION_KEY = 'worklens.employeeSerial';
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase();

function readSession(): string | null {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}
function writeSession(serial: string | null): void {
  try {
    if (serial) sessionStorage.setItem(SESSION_KEY, serial);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable: session lasts until reload */
  }
}

const inputClass =
  'h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-100';

// ---------------------------------------------------------------------------
// Centered auth layout shared by the login and registration screens

function AuthLayout({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Brand subtitle="Employee portal" />
        </div>
        {children}
        {aside}
        <p className="mt-8 flex items-center justify-center gap-1.5 text-center text-xs text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
          No keystrokes, screenshots, URLs or window titles are collected.
        </p>
      </div>
    </div>
  );
}

function Notice({ tone, icon: Icon, children }: { tone: 'error' | 'warn' | 'info'; icon: typeof AlertTriangle; children: ReactNode }) {
  const cls =
    tone === 'error'
      ? 'border-rose-200 bg-rose-50 text-rose-800'
      : tone === 'warn'
        ? 'border-amber-200 bg-amber-50 text-amber-900'
        : 'border-blue-200 bg-blue-50 text-blue-900';
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${cls}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function SerialLogin({
  identity,
  sync,
  agentOffline,
  message,
  onOpen,
  onRegister,
}: {
  identity: DeviceIdentity | null;
  sync: SyncStatus | null;
  agentOffline: boolean;
  message: string | null;
  onOpen: (serial: string) => void;
  onRegister: (serial: string) => void;
}) {
  const [serial, setSerial] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const typed = norm(serial);
    if (typed.length < 3) {
      setError('Enter your laptop serial number.');
      return;
    }
    if (sync?.linked && sync.serialNumber) {
      if (typed === norm(sync.serialNumber)) onOpen(sync.serialNumber);
      else setError('This serial number is not registered on this laptop. Check the sticker under your laptop or Settings > System > About.');
      return;
    }
    // Laptop not registered yet: continue to first-time registration.
    onRegister(typed);
  };

  return (
    <AuthLayout>
      <Card className="p-6 sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Open your workspace</h1>
        <p className="mt-1.5 text-sm text-slate-500">Enter this laptop&apos;s serial number to see your activity, working hours and app limits.</p>

        <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
          {agentOffline && !SERVED_BY_AGENT && (
            <Notice tone="warn" icon={PlugZap}>
              Open the employee portal on your own laptop at{' '}
              <a href={PORTAL_URL} className="font-mono font-semibold underline">
                {PORTAL_URL.replace(/^https?:\/\//, '')}
              </a>
              . Browsers do not allow this network address to reach the WorkLens agent on your laptop.
            </Notice>
          )}
          {agentOffline && SERVED_BY_AGENT && (
            <Notice tone="error" icon={PlugZap}>
              Lost connection to the WorkLens agent on this laptop. Make sure it is running, then reload this page.
            </Notice>
          )}
          {message && !agentOffline && (
            <Notice tone="warn" icon={AlertTriangle}>
              {message}
            </Notice>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-700">Serial number</span>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                className={`${inputClass} pl-10 font-mono uppercase tracking-wide`}
                value={serial}
                onChange={(e) => {
                  setSerial(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. 5CD1234XYZ"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                maxLength={64}
              />
            </div>
            {identity?.serialNumber && (
              <button
                type="button"
                onClick={() => setSerial(identity.serialNumber ?? '')}
                className="self-start text-xs text-slate-500 hover:text-blue-700"
              >
                This laptop reports <span className="font-mono font-medium text-slate-700">{identity.serialNumber}</span> · use it
              </button>
            )}
          </label>
          {error && (
            <p className="flex items-start gap-2 text-sm text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {error}
            </p>
          )}
          <button
            type="submit"
            disabled={agentOffline || !serial.trim()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-medium text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Continue <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </form>
      </Card>
      {sync && !sync.linked && !agentOffline && (
        <p className="mt-4 text-center text-xs text-slate-500">First time on this laptop? Enter its serial number and you will be asked to register it.</p>
      )}
    </AuthLayout>
  );
}

// ---------------------------------------------------------------------------

function RegisterForm({
  serial,
  identity,
  agentVersion,
  onBack,
  onDone,
}: {
  serial: string;
  identity: DeviceIdentity | null;
  agentVersion: string | null;
  onBack: () => void;
  onDone: (serial: string) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [places, setPlaces] = useState<PublicPlace[] | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    serverApi
      .locations()
      .then((r) => {
        setPlaces(r.locations);
        if (r.locations.length === 1) setPlaceId(r.locations[0].id);
      })
      .catch((err) => setError(`Cannot load work places: ${(err as Error).message}`));
  }, []);
  const [error, setError] = useState<string | null>(null);
  /** Held in memory only, so linking can be retried if the agent call fails. */
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const mismatch = identity?.serialNumber && norm(identity.serialNumber) !== serial;

  const link = async (token: string) => {
    const r = await agentApi.link(SERVER_URL_FOR_AGENT, token);
    setPendingToken(null);
    onDone(r.sync.serialNumber ?? serial);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (pendingToken) {
        await link(pendingToken);
        return;
      }
      if (places && places.length > 0 && !placeId) {
        setError('Select your work place.');
        return;
      }
      const { deviceToken } = await serverApi.register({
        serialNumber: serial,
        employeeName: name,
        employeeEmail: email || undefined,
        department: department || undefined,
        detectedSerial: identity?.serialNumber ?? null,
        hostname: identity?.hostname ?? null,
        windowsUser: identity?.windowsUser ?? null,
        manufacturer: identity?.manufacturer ?? null,
        model: identity?.model ?? null,
        osVersion: identity?.osVersion ?? null,
        timezone: identity?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        agentVersion,
        locationId: placeId,
      });
      setPendingToken(deviceToken);
      await link(deviceToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <Card className="p-6 sm:p-8">
        <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back
        </button>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Register this laptop</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Serial <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-medium text-slate-700">{serial}</span> is not registered yet. Add your details once; after that you only need the serial number.
        </p>

        <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
          {mismatch && (
            <Notice tone="warn" icon={AlertTriangle}>
              This laptop reports serial <span className="font-mono">{identity?.serialNumber}</span>. Both will be saved for your administrator.
            </Notice>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-700">Full name</span>
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoComplete="name" autoFocus disabled={!!pendingToken} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-700">Work email <span className="font-normal text-slate-400">(optional)</span></span>
            <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} autoComplete="email" disabled={!!pendingToken} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-700">Department <span className="font-normal text-slate-400">(optional)</span></span>
            <input className={inputClass} value={department} onChange={(e) => setDepartment(e.target.value)} maxLength={60} disabled={!!pendingToken} />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-700">Work place</span>
            <SearchSelect
              options={(places ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.address }))}
              value={placeId}
              onChange={setPlaceId}
              placeholder={places === null ? 'Loading work places…' : places.length === 0 ? 'No work places set up yet' : 'Search and select where you work'}
              emptyText="No work place matches"
              disabled={!!pendingToken || !places || places.length === 0}
            />
            <span className="text-xs text-slate-500">Check-in and check-out from this laptop are only accepted at this place.</span>
          </div>
          {error && (
            <Notice tone="error" icon={AlertTriangle}>
              {error}
            </Notice>
          )}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {pendingToken ? 'Retry linking this laptop' : 'Register and continue'}
          </button>
        </form>
      </Card>

      {identity && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white/70 px-5 py-4 text-xs text-slate-600">
          <p className="mb-2 flex items-center gap-1.5 font-medium text-slate-700">
            <Cpu className="h-3.5 w-3.5" aria-hidden /> Sent with the registration
          </p>
          <p>
            {[identity.manufacturer, identity.model].filter(Boolean).join(' ') || 'Unknown model'} · {identity.hostname} · {identity.windowsUser}
          </p>
          <p className="text-slate-500">{identity.osVersion}</p>
        </div>
      )}
    </AuthLayout>
  );
}

// ---------------------------------------------------------------------------

function EmployeeDashboard({ status, onSignOut }: { status: Status; onSignOut: () => void }) {
  const [today, setToday] = useState(status.today);
  const [date, setDate] = useState(status.today);
  const [now, setNow] = useState(Date.now());
  const dateRef = useRef(date);
  dateRef.current = date;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    setToday((prev) => {
      if (prev !== status.today && dateRef.current === prev) setDate(status.today);
      return status.today;
    });
  }, [status.today]);

  const fetcher = useCallback((d: string) => Promise.all([agentApi.summary(d), agentApi.timeline(d)]), []);
  const { summary, timeline, loading, error, reload } = useDayData('me', date, today, fetcher, 30_000);

  // Refresh when the live state changes (app switch, idle, lock...).
  const liveKey = `${status.state}|${status.currentApp?.appName}`;
  useEffect(() => {
    if (date === today) {
      const t = setTimeout(() => void reload(), 1500);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey]);

  const sync = status.sync;
  const liveSeconds = status.segmentStartedAt ? (now - Date.parse(status.segmentStartedAt)) / 1000 : 0;
  const syncFailing = !!sync?.lastError;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <Brand subtitle="Employee portal" />
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-slate-900">{sync?.employeeName}</p>
              <p className="font-mono text-[11px] text-slate-500">{sync?.serialNumber}</p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Hello, {sync?.employeeName?.split(' ')[0] ?? 'there'}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <StatusBadge state={status.state} size="sm" title={status.lastError ?? undefined} />
              {status.currentApp && (
                <span>
                  Working in <span className="font-medium text-slate-700">{status.currentApp.appName}</span>
                  <span className="tabular"> · {formatClock(liveSeconds)}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 text-xs" title={sync?.lastError ?? undefined}>
                {syncFailing ? <CloudOff className="h-3.5 w-3.5 text-rose-600" aria-hidden /> : <CloudUpload className="h-3.5 w-3.5" aria-hidden />}
                {syncFailing ? 'Offline, will sync when the server is reachable' : `Saved to server ${formatRelative(sync?.lastSyncAt, now)}`}
              </span>
            </div>
          </div>
          <DatePicker date={date} today={today} onChange={setDate} />
        </section>

        {error && (
          <Notice tone="warn" icon={AlertTriangle}>
            {error}
          </Notice>
        )}

        <AttendanceCard date={date} today={today} />
        <MyLimits />
        <ActivityReport date={date} summary={summary} timeline={timeline} loading={loading} />
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------------

type Stage = { kind: 'login'; message?: string } | { kind: 'register'; serial: string } | { kind: 'dashboard' };

/** Employee entry point: serial-number login bound to this laptop's agent. */
export function EmployeePortal() {
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [agentVersion, setAgentVersion] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [agentOffline, setAgentOffline] = useState(false);
  const [checked, setChecked] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: 'login' });

  const poll = useCallback(async () => {
    try {
      const [id, st] = await Promise.all([agentApi.identity(), agentApi.status()]);
      setIdentity(id.identity);
      setAgentVersion(id.agentVersion);
      setStatus(st);
      setAgentOffline(false);
    } catch {
      setAgentOffline(true);
    } finally {
      setChecked(true);
    }
  }, []);

  useEffect(() => {
    void poll();
    const id = setInterval(() => void poll(), 2000);
    return () => clearInterval(id);
  }, [poll]);

  const sync = status?.sync ?? null;

  // Resume the session only if it still matches the serial registered on this laptop.
  useEffect(() => {
    if (!checked || !status) return;
    const session = readSession();
    if (stage.kind === 'dashboard') {
      if (!sync?.linked || !session || norm(session) !== norm(sync.serialNumber ?? '')) {
        writeSession(null);
        setStage({
          kind: 'login',
          message: sync?.lastError ?? 'This laptop is no longer registered. Enter the serial number to register it again.',
        });
      }
      return;
    }
    if (stage.kind === 'login' && session && sync?.linked && norm(session) === norm(sync.serialNumber ?? '')) {
      setStage({ kind: 'dashboard' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, status, sync?.linked, sync?.serialNumber]);

  const open = (serial: string) => {
    writeSession(serial);
    setStage({ kind: 'dashboard' });
  };

  if (!checked) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Connecting to this laptop
      </div>
    );
  }

  if (stage.kind === 'register') {
    return (
      <RegisterForm
        serial={stage.serial}
        identity={identity}
        agentVersion={agentVersion}
        onBack={() => setStage({ kind: 'login' })}
        onDone={(serial) => {
          void poll();
          open(serial);
        }}
      />
    );
  }

  if (stage.kind === 'dashboard' && status && !agentOffline) {
    return (
      <EmployeeDashboard
        status={status}
        onSignOut={() => {
          writeSession(null);
          setStage({ kind: 'login' });
        }}
      />
    );
  }

  return (
    <SerialLogin
      identity={identity}
      sync={sync}
      agentOffline={agentOffline}
      message={stage.kind === 'login' ? stage.message ?? null : null}
      onOpen={open}
      onRegister={(serial) => setStage({ kind: 'register', serial })}
    />
  );
}

export { BadgeCheck };
