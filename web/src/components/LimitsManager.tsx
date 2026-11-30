import { AlertTriangle, AppWindow, Ban, Globe, Hourglass, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AdminApi, LimitInput, LimitRule, LimitWithUsage } from '../api';
import { formatDuration } from '../format';
import { Card, CardHeader, EmptyState } from './ui';

interface Preset {
  label: string;
  processes: string[];
  keywords: string[];
}

/** Common apps/sites. Processes match desktop apps; keywords match browser tab titles. */
const PRESETS: Preset[] = [
  { label: 'YouTube', processes: [], keywords: ['youtube'] },
  { label: 'WhatsApp', processes: ['whatsapp', 'whatsapp.root'], keywords: ['whatsapp'] },
  { label: 'Facebook', processes: [], keywords: ['facebook'] },
  { label: 'Instagram', processes: [], keywords: ['instagram'] },
  { label: 'TikTok', processes: ['tiktok'], keywords: ['tiktok'] },
  { label: 'Netflix', processes: ['netflix'], keywords: ['netflix'] },
  { label: 'X (Twitter)', processes: [], keywords: ['twitter', '/ x'] },
  { label: 'Steam games', processes: ['steam', 'steamwebhelper'], keywords: [] },
];

const splitList = (v: string) =>
  v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

const inputClass =
  'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm shadow-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100';
const labelClass = 'text-[11px] font-medium uppercase tracking-wide text-slate-500';

function clampInt(v: string, min: number, max: number): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min;
}

function hasUsage(l: LimitRule | LimitWithUsage): l is LimitWithUsage {
  return 'usage' in l;
}

interface Draft {
  name: string;
  processes: string;
  keywords: string;
  minutes: string;
  warn: string;
  message: string;
}

function toInput(d: Draft): LimitInput {
  return {
    name: d.name.trim(),
    processes: splitList(d.processes),
    keywords: splitList(d.keywords),
    dailyLimitMinutes: clampInt(d.minutes, 0, 1440),
    warnMinutesBefore: clampInt(d.warn, 0, 120),
    message: d.message.trim() || null,
  };
}

function fromRule(l: LimitRule): Draft {
  return {
    name: l.name,
    processes: l.processes.map((p) => `${p}.exe`).join(', '),
    keywords: l.keywords.join(', '),
    minutes: String(l.dailyLimitMinutes),
    warn: String(l.warnMinutesBefore ?? 5),
    message: l.message ?? '',
  };
}

/** The shared add / edit form. */
function LimitForm({
  draft,
  setDraft,
  onSubmit,
  submitLabel,
  busy,
  onCancel,
  withPreset,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  onSubmit: (e: FormEvent) => void;
  submitLabel: string;
  busy: boolean;
  onCancel?: () => void;
  withPreset?: boolean;
}) {
  const [preset, setPreset] = useState('YouTube');
  const applyPreset = (label: string) => {
    setPreset(label);
    const p = PRESETS.find((x) => x.label === label);
    setDraft({
      ...draft,
      name: p?.label ?? '',
      processes: p ? p.processes.map((x) => `${x}.exe`).join(', ') : '',
      keywords: p ? p.keywords.join(', ') : '',
    });
  };
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
      {withPreset && (
        <label className="flex flex-col gap-1 lg:col-span-1">
          <span className={labelClass}>Preset</span>
          <select value={preset} onChange={(e) => applyPreset(e.target.value)} className={inputClass}>
            {PRESETS.map((p) => (
              <option key={p.label}>{p.label}</option>
            ))}
            <option value="custom">Custom…</option>
          </select>
        </label>
      )}
      <label className={`flex flex-col gap-1 ${withPreset ? 'lg:col-span-1' : 'lg:col-span-2'}`}>
        <span className={labelClass}>Name</span>
        <input className={inputClass} value={draft.name} onChange={set('name')} required maxLength={60} placeholder="e.g. YouTube" />
      </label>
      <label className="flex flex-col gap-1 lg:col-span-2">
        <span className={labelClass}>App processes</span>
        <input className={`${inputClass} font-mono text-xs`} value={draft.processes} onChange={set('processes')} placeholder="WhatsApp.exe, Spotify.exe" />
      </label>
      <label className="flex flex-col gap-1 lg:col-span-2">
        <span className={labelClass}>Website keywords</span>
        <input className={`${inputClass} font-mono text-xs`} value={draft.keywords} onChange={set('keywords')} placeholder="youtube, facebook" />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Minutes per day</span>
        <input className={`${inputClass} tabular`} type="number" min={0} max={1440} value={draft.minutes} onChange={set('minutes')} required />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Warn before (min)</span>
        <input className={`${inputClass} tabular`} type="number" min={0} max={120} value={draft.warn} onChange={set('warn')} required />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3">
        <span className={labelClass}>Message when blocked (optional)</span>
        <input className={inputClass} value={draft.message} onChange={set('message')} maxLength={200} placeholder="e.g. Please focus on work. Contact HR if you need access." />
      </label>
      <div className="flex items-end gap-2 lg:col-span-1">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : withPreset ? <Plus className="h-4 w-4" aria-hidden /> : null}
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/**
 * Admin UI for daily app/website limits. With `serial` it manages that
 * device's limits (and shows global ones, read-only, with today's usage);
 * without it, it manages limits that apply to every device.
 */
export function LimitsManager({ api, serial, date }: { api: AdminApi; serial?: string; date?: string }) {
  const [limits, setLimits] = useState<(LimitRule | LimitWithUsage)[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ name: 'YouTube', processes: '', keywords: 'youtube', minutes: '30', warn: '5', message: '' });
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = serial ? await api.deviceLimits(serial, date) : await api.globalLimits();
      setLimits(r.limits);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [api, serial, date]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 20_000);
    return () => clearInterval(id);
  }, [load]);

  const run = async (label: string, action: () => Promise<unknown>, after?: () => void) => {
    setBusy(label);
    setError(null);
    try {
      await action();
      after?.();
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    const input = toInput(draft);
    void run('add', () => (serial ? api.createDeviceLimit(serial, input) : api.createGlobalLimit(input)));
  };

  const saveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    void run(editing.id, () => api.updateLimit(editing.id, toInput(editing.draft)), () => setEditing(null));
  };

  return (
    <Card>
      <CardHeader
        icon={Hourglass}
        title={serial ? 'App time limits for this laptop' : 'App time limits for all laptops'}
        subtitle={
          serial
            ? 'When the daily time is used up, the app (or browser tab) is closed on this laptop until midnight.'
            : 'These apply to every registered laptop, in addition to limits set on a single laptop.'
        }
      />

      <div className="border-b border-slate-100 px-5 py-4">
        <LimitForm draft={draft} setDraft={setDraft} onSubmit={add} submitLabel="Add limit" busy={busy === 'add'} withPreset />
        <p className="mt-3 text-xs text-slate-500">
          App processes match the running desktop app. Website keywords match the active browser tab title, so “youtube” covers YouTube in Chrome, Edge, Firefox or Brave. 0 minutes per day blocks it completely; 0 warning minutes turns the warning off.
        </p>
      </div>

      {error && (
        <p className="mx-5 mt-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {error}
        </p>
      )}

      {!limits ? (
        <div className="flex items-center justify-center py-10 text-sm text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading limits
        </div>
      ) : limits.length === 0 ? (
        <EmptyState icon={Hourglass} title="No limits yet" body="Pick a preset above, set the minutes per day and click Add limit." />
      ) : (
        <ul className="divide-y divide-slate-100">
          {limits.map((l) => {
            const readOnly = !!serial && l.scope === 'global';
            const usage = hasUsage(l) ? l.usage : null;
            const limitSec = l.dailyLimitMinutes * 60;
            const pct = usage && limitSec > 0 ? Math.min(100, (usage.usedSeconds / limitSec) * 100) : usage?.blocked ? 100 : 0;

            if (editing?.id === l.id) {
              return (
                <li key={l.id} className="bg-slate-50/60 px-5 py-4">
                  <LimitForm
                    draft={editing.draft}
                    setDraft={(d) => setEditing({ id: l.id, draft: d })}
                    onSubmit={saveEdit}
                    submitLabel="Save"
                    busy={busy === l.id}
                    onCancel={() => setEditing(null)}
                  />
                </li>
              );
            }

            return (
              <li key={l.id} className={`flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center ${l.enabled ? '' : 'opacity-60'}`}>
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
                    {l.processes.length > 0 ? <AppWindow className="h-4 w-4" aria-hidden /> : <Globe className="h-4 w-4" aria-hidden />}
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                      {l.name}
                      {l.scope === 'global' && serial && (
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-indigo-700">All laptops</span>
                      )}
                      {!l.enabled && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600">Off</span>}
                      {usage?.blocked && l.enabled && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-rose-700">
                          <Ban className="h-3 w-3" aria-hidden /> Blocked today
                        </span>
                      )}
                    </p>
                    <p className="truncate font-mono text-xs text-slate-500">
                      {[...l.processes.map((p) => `${p}.exe`), ...l.keywords.map((k) => `“${k}”`)].join(' · ')}
                    </p>
                    <p className="text-xs text-slate-500">
                      {(l.warnMinutesBefore ?? 5) > 0 ? `Warns ${l.warnMinutesBefore ?? 5} min before` : 'No warning'}
                      {l.message ? ` · “${l.message}”` : ''}
                    </p>
                  </div>
                </div>

                <div className="w-full md:w-64">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {l.dailyLimitMinutes === 0 ? 'Always blocked' : `${formatDuration(l.dailyLimitMinutes * 60)} / day`}
                    </span>
                    {usage && (
                      <span className="tabular text-slate-500">
                        {formatDuration(usage.usedSeconds)} used{usage.blockCount > 0 ? ` · ${usage.blockCount} block${usage.blockCount === 1 ? '' : 's'}` : ''}
                      </span>
                    )}
                  </div>
                  {usage && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${l.name} usage`}>
                      <div className={`h-full rounded-full ${usage.blocked ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-[var(--color-series)]'}`} style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>

                {!readOnly && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy === l.id}
                      onClick={() => setEditing({ id: l.id, draft: fromRule(l) })}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy === l.id}
                      onClick={() => void run(l.id, () => api.updateLimit(l.id, { enabled: !l.enabled }))}
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {l.enabled ? 'Turn off' : 'Turn on'}
                    </button>
                    <button
                      type="button"
                      disabled={busy === l.id}
                      onClick={() => window.confirm(`Delete the ${l.name} limit?`) && void run(l.id, () => api.deleteLimit(l.id))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      aria-label={`Delete ${l.name} limit`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
