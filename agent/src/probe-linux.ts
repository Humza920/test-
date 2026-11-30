import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { GENERIC_LINUX_PROCESS, linuxAppKey } from './apps.js';
import type { Probe, ProbeSample } from './probe.js';

/**
 * Linux probe. Linux has no single API for "foreground window / idle time /
 * locked", so each part has several backends, detected once and cached:
 *
 *  - Active window: Hyprland (hyprctl), Sway (swaymsg), KDE (kdotool),
 *    GNOME (the "Window Calls" or "Focused Window D-Bus" shell extension), X11 (xprop).
 *  - Idle time: GNOME Mutter IdleMonitor, freedesktop ScreenSaver (KDE),
 *    xprintidle (X11), a private swayidle/hypridle (Wayland ext-idle-notify),
 *    and as a last resort an input-activity fingerprint (cursor, keyboard /
 *    touchpad interrupts, focus changes).
 *  - Locked: logind LockedHint, or a running screen locker (hyprlock, swaylock...).
 *
 * Every call is best-effort with a short timeout; nothing here can stall the tracker.
 */

interface WindowInfo {
  pid: number;
  classes: string[];
  title: string;
  id: number;
}

interface ProcInfo {
  comm: string;
  exe: string;
  argv: string[];
}

type WindowBackend = 'hyprland' | 'sway' | 'kde' | 'gnome-windowcalls' | 'gnome-focusedwindow' | 'x11' | 'none';
type IdleBackend = 'mutter' | 'screensaver' | 'xprintidle' | 'idle-notify' | 'fingerprint';

const IDLE_NOTIFY_TIMEOUT_S = 5;
const IDLE_MARK = 'WORKLENS_IDLE';
const ACTIVE_MARK = 'WORKLENS_ACTIVE';

/** Screen lockers (as /proc/<pid>/comm, max 15 chars) that only run while the screen is locked. */
const LOCKERS = new Set(['hyprlock', 'swaylock', 'gtklock', 'waylock', 'i3lock', 'i3lock-color', 'xsecurelock', 'slock', 'physlock', 'kscreenlocker_g', 'swaylock-effect']);

/** Interrupt lines of built-in keyboards / touchpads / touchscreens (USB is too noisy to use). */
const INPUT_IRQ = /\b(i8042|i2c[_-]hid\S*|ELAN\w*|SYNA\w*|ALPS\w*|MSFT\w*|ATML\w*|WCOM\w*|GXTP\w*|touchpad|keyboard)\b/i;

// ---- small helpers ----------------------------------------------------------

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function base(p: string | null | undefined): string {
  if (!p) return '';
  return p.replace(/\0/g, '').split('/').pop() ?? '';
}

const whichCache = new Map<string, boolean>();
function has(cmd: string): boolean {
  let ok = whichCache.get(cmd);
  if (ok === undefined) {
    ok = (process.env.PATH ?? '/usr/bin:/bin')
      .split(':')
      .some((dir) => {
        try {
          fs.accessSync(path.join(dir, cmd), fs.constants.X_OK);
          return true;
        } catch {
          return false;
        }
      });
    whichCache.set(cmd, ok);
  }
  return ok;
}

/**
 * Environment for helper commands. When the agent runs outside the desktop
 * session (systemd --user, autostart without env), find the session bus,
 * Wayland socket and Hyprland instance ourselves.
 */
function buildEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: 'C.UTF-8' };
  const runtime = env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 1000}`;
  if (!fs.existsSync(runtime)) return env;
  env.XDG_RUNTIME_DIR = runtime;
  if (!env.DBUS_SESSION_BUS_ADDRESS && fs.existsSync(path.join(runtime, 'bus'))) {
    env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${runtime}/bus`;
  }
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(runtime);
  } catch {
    /* ignore */
  }
  if (!env.WAYLAND_DISPLAY && !env.DISPLAY) {
    const sock = entries.find((f) => /^wayland-\d+$/.test(f));
    if (sock) env.WAYLAND_DISPLAY = sock;
  }
  if (!env.HYPRLAND_INSTANCE_SIGNATURE && entries.includes('hypr')) {
    try {
      const dir = path.join(runtime, 'hypr');
      const newest = fs
        .readdirSync(dir)
        .filter((d) => fs.existsSync(path.join(dir, d, '.socket.sock')))
        .map((d) => ({ d, t: fs.statSync(path.join(dir, d)).mtimeMs }))
        .sort((a, b) => b.t - a.t)[0];
      if (newest) env.HYPRLAND_INSTANCE_SIGNATURE = newest.d;
    } catch {
      /* ignore */
    }
  }
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) {
    try {
      const x = fs.readdirSync('/tmp/.X11-unix').find((f) => /^X\d+$/.test(f));
      if (x) env.DISPLAY = `:${x.slice(1)}`;
    } catch {
      /* ignore */
    }
  }
  return env;
}

// Only Linux needs the session discovery; this module is also imported (unused) on Windows.
const ENV = process.platform === 'linux' ? buildEnv() : process.env;

/** Runs a command; resolves stdout, or null when it fails / times out / is missing. */
function run(cmd: string, args: string[], timeout = 2000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, env: ENV, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}

/** Unwraps a gdbus reply like `('{"json":1}',)` into the inner string. */
function gvariantString(out: string | null): string | null {
  if (!out) return null;
  const m = /^\(\s*'([\s\S]*)',?\s*\)\s*$/.exec(out.trim()) ?? /^\(\s*"([\s\S]*)",?\s*\)\s*$/.exec(out.trim());
  if (!m) return null;
  return m[1].replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|x[0-9a-fA-F]{2}|.)/g, (_, e: string) => {
    if (/^[uUx]/.test(e) && e.length > 1) return String.fromCodePoint(parseInt(e.slice(1), 16));
    return ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[e] ?? e;
  });
}

function gvariantNumber(out: string | null): number | null {
  const m = out ? /\(\s*(?:u?int\d+\s+)?(\d+)/.exec(out) : null;
  return m ? Number(m[1]) : null;
}

function hashId(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
  return h;
}

function procInfo(pid: number): ProcInfo | null {
  if (!pid || pid < 1) return null;
  const comm = readText(`/proc/${pid}/comm`);
  if (comm === null) return null;
  let exe = '';
  try {
    exe = fs.readlinkSync(`/proc/${pid}/exe`);
  } catch {
    /* other user / kernel thread */
  }
  const argv = (readText(`/proc/${pid}/cmdline`) ?? '').split('\0').filter(Boolean);
  return { comm: comm.trim(), exe: exe.replace(/ \(deleted\)$/, ''), argv };
}

/** Electron apps run as `electron /usr/lib/<app>/app.asar`: the app is the asar's folder. */
function asarApp(argv: string[]): string | null {
  const asar = argv.find((a) => /\.asar$/.test(a));
  return asar ? base(path.dirname(asar)) : null;
}

/** Process name for a window: a canonical known app, else the process, else the window class. */
export function linuxProcessName(classes: string[], info: ProcInfo | null): string {
  const candidates = [...classes, info?.comm, base(info?.exe), base(info?.argv[0]), info ? asarApp(info.argv) : null];
  const known = linuxAppKey(candidates);
  if (known) return known;
  const comm = info?.comm ?? '';
  if (comm && !GENERIC_LINUX_PROCESS.test(comm)) return comm.toLowerCase();
  const cls = classes.find((c) => c && c.trim());
  if (cls) return cls.trim().toLowerCase().replace(/\s+/g, '-');
  return (info && asarApp(info.argv)) || comm.toLowerCase() || 'unknown';
}

// ---- .desktop names (display name for unknown apps) -------------------------

let desktopIndex: Map<string, string> | null = null;
function desktopName(keys: string[]): string | null {
  if (!desktopIndex) {
    desktopIndex = new Map();
    const home = os.homedir();
    const dirs = [
      path.join(home, '.local/share/applications'),
      path.join(home, '.local/share/flatpak/exports/share/applications'),
      '/var/lib/flatpak/exports/share/applications',
      '/usr/local/share/applications',
      '/usr/share/applications',
    ];
    for (const dir of dirs) {
      let files: string[] = [];
      try {
        files = fs.readdirSync(dir).filter((f) => f.endsWith('.desktop'));
      } catch {
        continue;
      }
      for (const f of files) {
        const text = readText(path.join(dir, f));
        if (!text) continue;
        const entry = text.split(/^\[/m).find((s) => s.startsWith('Desktop Entry]')) ?? '';
        const name = /^Name=(.+)$/m.exec(entry)?.[1]?.trim();
        if (!name) continue;
        const id = f.replace(/\.desktop$/, '').toLowerCase();
        if (!desktopIndex.has(id)) desktopIndex.set(id, name);
        const wm = /^StartupWMClass=(.+)$/m.exec(entry)?.[1]?.trim().toLowerCase();
        if (wm && !desktopIndex.has(wm)) desktopIndex.set(wm, name);
      }
    }
  }
  for (const k of keys) {
    const n = k && desktopIndex.get(k.toLowerCase());
    if (n) return n;
  }
  return null;
}

// ---- active window backends -------------------------------------------------

/** Each returns the focused window, null when nothing is focused, or throws when the backend fails. */
const WINDOW_BACKENDS: Record<Exclude<WindowBackend, 'none'>, { usable: () => boolean; read: () => Promise<WindowInfo | null> }> = {
  hyprland: {
    usable: () => !!ENV.HYPRLAND_INSTANCE_SIGNATURE && has('hyprctl'),
    read: async () => {
      const out = await run('hyprctl', ['activewindow', '-j']);
      if (out === null) throw new Error('hyprctl failed');
      let j: { address?: string; pid?: number; class?: string; initialClass?: string; title?: string };
      try {
        j = JSON.parse(out);
      } catch {
        return null; // "Invalid" = no focused window
      }
      if (!j?.address) return null;
      return { pid: Number(j.pid) || 0, classes: [j.class ?? '', j.initialClass ?? ''], title: j.title ?? '', id: parseInt(j.address.replace(/^0x/, ''), 16) || 0 };
    },
  },
  sway: {
    usable: () => !!ENV.SWAYSOCK && has('swaymsg'),
    read: async () => {
      const out = await run('swaymsg', ['-t', 'get_tree', '-r']);
      if (out === null) throw new Error('swaymsg failed');
      type Node = { id: number; focused?: boolean; pid?: number; name?: string; app_id?: string; window_properties?: { class?: string; instance?: string }; nodes?: Node[]; floating_nodes?: Node[] };
      const find = (n: Node): Node | null => {
        if (n.focused && (n.pid || n.app_id || n.window_properties)) return n;
        for (const c of [...(n.nodes ?? []), ...(n.floating_nodes ?? [])]) {
          const f = find(c);
          if (f) return f;
        }
        return null;
      };
      const node = find(JSON.parse(out) as Node);
      if (!node) return null;
      return {
        pid: node.pid ?? 0,
        classes: [node.app_id ?? '', node.window_properties?.class ?? '', node.window_properties?.instance ?? ''],
        title: node.name ?? '',
        id: node.id,
      };
    },
  },
  kde: {
    usable: () => /kde/i.test(ENV.XDG_CURRENT_DESKTOP ?? '') && has('kdotool'),
    read: async () => {
      const id = (await run('kdotool', ['getactivewindow']))?.trim();
      if (id === undefined) throw new Error('kdotool failed');
      if (!id) return null;
      const [title, cls, pid] = await Promise.all([
        run('kdotool', ['getwindowname', id]),
        run('kdotool', ['getwindowclassname', id]),
        run('kdotool', ['getwindowpid', id]),
      ]);
      return { pid: Number(pid?.trim()) || 0, classes: [cls?.trim() ?? ''], title: title?.trim() ?? '', id: hashId(id) };
    },
  },
  'gnome-windowcalls': {
    usable: () => /gnome|unity|ubuntu|pop/i.test(ENV.XDG_CURRENT_DESKTOP ?? '') && has('gdbus'),
    read: async () => {
      const call = (method: string, ...args: string[]) =>
        run('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/Shell/Extensions/Windows', '--method', `org.gnome.Shell.Extensions.Windows.${method}`, ...args]);
      const json = gvariantString(await call('List'));
      if (json === null) throw new Error('Window Calls extension not available');
      const list = JSON.parse(json) as Array<{ id: number; pid?: number; wm_class?: string; wm_class_instance?: string; title?: string; focus?: boolean; in_current_workspace?: boolean }>;
      const w = list.find((x) => x.focus);
      if (!w) return null;
      const title = w.title ?? gvariantString(await call('GetTitle', String(w.id))) ?? '';
      return { pid: w.pid ?? 0, classes: [w.wm_class ?? '', w.wm_class_instance ?? ''], title, id: Number(w.id) || 0 };
    },
  },
  'gnome-focusedwindow': {
    usable: () => /gnome|unity|ubuntu|pop/i.test(ENV.XDG_CURRENT_DESKTOP ?? '') && has('gdbus'),
    read: async () => {
      const json = gvariantString(
        await run('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/shell/extensions/FocusedWindow', '--method', 'org.gnome.shell.extensions.FocusedWindow.Get']),
      );
      if (json === null) throw new Error('Focused Window D-Bus extension not available');
      const w = JSON.parse(json) as { id?: number; pid?: number; wm_class?: string; wm_class_instance?: string; title?: string };
      return { pid: w.pid ?? 0, classes: [w.wm_class ?? '', w.wm_class_instance ?? ''], title: w.title ?? '', id: Number(w.id) || 0 };
    },
  },
  x11: {
    usable: () => (ENV.XDG_SESSION_TYPE === 'x11' || (!!ENV.DISPLAY && !ENV.WAYLAND_DISPLAY)) && has('xprop'),
    read: async () => {
      const root = await run('xprop', ['-root', '-notype', '_NET_ACTIVE_WINDOW']);
      if (root === null) throw new Error('xprop failed');
      const hex = /window id # (0x[0-9a-f]+)/i.exec(root)?.[1];
      if (!hex || parseInt(hex, 16) === 0) return null;
      const out = (await run('xprop', ['-id', hex, '-notype', '_NET_WM_PID', 'WM_CLASS', '_NET_WM_NAME', 'WM_NAME'])) ?? '';
      const strings = (line: string | undefined) =>
        [...(line ?? '').matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
      const lines = Object.fromEntries(
        out
          .split('\n')
          .map((l) => /^(\w+)\s*=\s*(.*)$/.exec(l))
          .filter((m): m is RegExpExecArray => !!m)
          .map((m) => [m[1], m[2]]),
      );
      const cls = strings(lines.WM_CLASS); // "instance", "Class"
      return {
        pid: Number(lines._NET_WM_PID) || 0,
        classes: [cls[1] ?? '', cls[0] ?? ''],
        title: strings(lines._NET_WM_NAME)[0] ?? strings(lines.WM_NAME)[0] ?? '',
        id: parseInt(hex, 16),
      };
    },
  },
};

// ---- idle-notify helper (Wayland ext-idle-notify via swayidle / hypridle) ----

class IdleNotifier {
  private child: ChildProcess | null = null;
  private idleSince: number | null = null;
  private failedAt = 0;
  private failures = 0;
  private confPath = path.join(os.tmpdir(), `worklens-idle-${process.getuid?.() ?? 0}.conf`);

  static available(): boolean {
    return !!ENV.WAYLAND_DISPLAY && (has('swayidle') || has('hypridle'));
  }

  /** True while the helper is running (restarted with back-off when it dies). */
  ensure(): boolean {
    if (this.child) return true;
    if (this.failures >= 5 || Date.now() - this.failedAt < 60_000) return false;
    killStale([IDLE_MARK, 'worklens-idle-']);
    let child: ChildProcess;
    if (has('swayidle')) {
      child = spawn('swayidle', ['timeout', String(IDLE_NOTIFY_TIMEOUT_S), `echo ${IDLE_MARK}`, 'resume', `echo ${ACTIVE_MARK}`], {
        env: ENV,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } else {
      // A private hypridle with only our listener. Inhibitors are ignored (Windows
      // input idle time ignores them too) and it never delays suspend.
      const conf = `general {
  ignore_dbus_inhibit = true
  ignore_systemd_inhibit = true
  inhibit_sleep = 0
}
listener {
  timeout = ${IDLE_NOTIFY_TIMEOUT_S}
  ignore_inhibit = true
  on-timeout = echo ${IDLE_MARK}
  on-resume = echo ${ACTIVE_MARK}
}
`;
      try {
        fs.writeFileSync(this.confPath, conf, { mode: 0o600 });
      } catch {
        this.fail();
        return false;
      }
      child = spawn('hypridle', ['-c', this.confPath], { env: ENV, stdio: ['ignore', 'pipe', 'ignore'] });
    }
    this.child = child;
    this.idleSince = null;
    readline.createInterface({ input: child.stdout! }).on('line', (line) => {
      const t = line.trim();
      if (t === IDLE_MARK) this.idleSince = Date.now() - IDLE_NOTIFY_TIMEOUT_S * 1000;
      else if (t === ACTIVE_MARK) this.idleSince = null;
    });
    child.on('error', () => this.fail());
    child.on('exit', () => {
      if (this.child === child) this.fail();
    });
    return true;
  }

  private fail(): void {
    this.child = null;
    this.idleSince = null;
    this.failedAt = Date.now();
    this.failures += 1;
  }

  idleMs(now = Date.now()): number {
    return this.idleSince === null ? 0 : Math.max(0, now - this.idleSince);
  }

  stop(): void {
    const c = this.child;
    this.child = null;
    c?.kill();
    try {
      fs.rmSync(this.confPath, { force: true });
    } catch {
      /* ignore */
    }
  }
}

/** Kills helper processes left behind by an earlier agent run (e.g. after a crash). */
function killStale(markers: string[]): void {
  const uid = process.getuid?.();
  for (const pid of listPids()) {
    if (pid === process.pid) continue;
    const cmd = readText(`/proc/${pid}/cmdline`);
    if (!cmd || !markers.some((m) => cmd.includes(m))) continue;
    try {
      if (uid !== undefined && fs.statSync(`/proc/${pid}`).uid !== uid) continue;
      process.kill(pid, 'SIGTERM');
    } catch {
      /* gone */
    }
  }
}

function listPids(): number[] {
  try {
    return fs
      .readdirSync('/proc')
      .filter((d) => /^\d+$/.test(d))
      .map(Number);
  } catch {
    return [];
  }
}

// ---- the probe --------------------------------------------------------------

export class LinuxProbe implements Probe {
  private windowBackend: WindowBackend | null = null;
  private windowFailures = 0;
  private detectedAt = 0;
  private idleBackend: IdleBackend | null = null;
  private notifier = new IdleNotifier();
  private fingerprint = '';
  private lastActivity = Date.now();
  private sessionId: string | null | undefined;
  private bootMs = 0;
  private procCache = new Map<number, { info: ProcInfo | null; at: number }>();
  private nameCache = new Map<string, { process: string; description: string | null }>();
  private warned = false;

  get backends(): { window: WindowBackend | null; idle: IdleBackend | null } {
    return { window: this.windowBackend, idle: this.idleBackend };
  }

  async sample(timeoutMs = 5000): Promise<ProbeSample> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Linux probe timed out')), timeoutMs);
    });
    try {
      return await Promise.race([this.collect(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async collect(): Promise<ProbeSample> {
    const [win, locked] = await Promise.all([this.activeWindow(), this.isLocked()]);
    const idleMs = await this.idle(win);
    const info = win ? this.proc(win.pid) : null;
    const { process: name, description } = this.name(win, info);
    return {
      pid: win?.pid ?? 0,
      process: name,
      description,
      title: win?.title ?? '',
      idleMs,
      locked,
      uptimeMs: this.uptimeMs(),
      hwnd: win?.id ?? 0,
    };
  }

  // -- window --

  private async activeWindow(): Promise<WindowInfo | null> {
    if (this.windowBackend === null || (this.windowBackend === 'none' && Date.now() - this.detectedAt > 60_000)) {
      await this.detectWindowBackend();
    }
    const backend = this.windowBackend;
    if (!backend || backend === 'none') return null;
    try {
      const w = await WINDOW_BACKENDS[backend].read();
      this.windowFailures = 0;
      return w;
    } catch {
      if (++this.windowFailures >= 3) this.windowBackend = null; // re-detect (e.g. session restarted)
      return null;
    }
  }

  private async detectWindowBackend(): Promise<void> {
    this.detectedAt = Date.now();
    for (const [name, b] of Object.entries(WINDOW_BACKENDS) as Array<[Exclude<WindowBackend, 'none'>, (typeof WINDOW_BACKENDS)['x11']]>) {
      if (!b.usable()) continue;
      try {
        await b.read();
        if (this.windowBackend !== name) console.log(`[probe] active window via ${name}`);
        this.windowBackend = name;
        this.windowFailures = 0;
        return;
      } catch {
        /* try the next one */
      }
    }
    this.windowBackend = 'none';
    if (!this.warned) {
      this.warned = true;
      const de = ENV.XDG_CURRENT_DESKTOP ?? ENV.XDG_SESSION_TYPE ?? 'this desktop';
      const hint = /kde/i.test(de)
        ? 'install "kdotool"'
        : /gnome|ubuntu|pop|unity/i.test(de)
          ? 'install the GNOME Shell extension "Window Calls" (or "Focused Window D-Bus")'
          : 'install xprop (X11), or use Hyprland / Sway / KDE / GNOME';
      console.warn(`[probe] cannot read the active window on ${de}: ${hint}. Idle and lock time are still tracked.`);
    }
  }

  private proc(pid: number): ProcInfo | null {
    const now = Date.now();
    const hit = this.procCache.get(pid);
    if (hit && now - hit.at < 60_000) return hit.info;
    const info = procInfo(pid);
    if (this.procCache.size > 512) this.procCache.clear();
    this.procCache.set(pid, { info, at: now });
    return info;
  }

  private name(win: WindowInfo | null, info: ProcInfo | null): { process: string; description: string | null } {
    if (!win) return { process: 'unknown', description: null };
    const cacheKey = `${win.classes.join('|')}|${info?.comm ?? ''}|${info?.exe ?? ''}`;
    let hit = this.nameCache.get(cacheKey);
    if (!hit) {
      const name = linuxProcessName(win.classes, info);
      const known = linuxAppKey([name]) !== null;
      hit = { process: name, description: known ? null : desktopName([...win.classes, name, info?.comm ?? '']) };
      if (this.nameCache.size > 256) this.nameCache.clear();
      this.nameCache.set(cacheKey, hit);
    }
    return hit;
  }

  // -- idle --

  private async idle(win: WindowInfo | null): Promise<number> {
    if (this.idleBackend === null) await this.detectIdleBackend();
    switch (this.idleBackend) {
      case 'mutter': {
        const v = gvariantNumber(await this.mutterIdle());
        if (v !== null) return v;
        break;
      }
      case 'screensaver': {
        const v = gvariantNumber(await this.screensaverIdle());
        if (v !== null) return v;
        break;
      }
      case 'xprintidle': {
        const v = Number((await run('xprintidle', []))?.trim());
        if (Number.isFinite(v)) return v;
        break;
      }
      case 'idle-notify':
        if (this.notifier.ensure()) {
          await this.updateFingerprint(win); // keeps the fallback warm if the helper dies
          return this.notifier.idleMs();
        }
        break;
      default:
        break;
    }
    return this.updateFingerprint(win);
  }

  private mutterIdle(): Promise<string | null> {
    return run('gdbus', ['call', '--session', '--dest', 'org.gnome.Mutter.IdleMonitor', '--object-path', '/org/gnome/Mutter/IdleMonitor/Core', '--method', 'org.gnome.Mutter.IdleMonitor.GetIdletime']);
  }

  private screensaverIdle(): Promise<string | null> {
    return run('gdbus', ['call', '--session', '--dest', 'org.freedesktop.ScreenSaver', '--object-path', '/org/freedesktop/ScreenSaver', '--method', 'org.freedesktop.ScreenSaver.GetSessionIdleTime']);
  }

  private async detectIdleBackend(): Promise<void> {
    let chosen: IdleBackend = 'fingerprint';
    if (has('gdbus') && gvariantNumber(await this.mutterIdle()) !== null) chosen = 'mutter';
    else if (has('gdbus') && gvariantNumber(await this.screensaverIdle()) !== null) chosen = 'screensaver';
    else if (ENV.XDG_SESSION_TYPE === 'x11' && has('xprintidle') && Number.isFinite(Number((await run('xprintidle', []))?.trim()))) chosen = 'xprintidle';
    else if (IdleNotifier.available() && this.notifier.ensure()) chosen = 'idle-notify';
    this.idleBackend = chosen;
    console.log(`[probe] idle time via ${chosen}`);
  }

  /** Last-resort idle detection: any change in cursor, built-in input interrupts or focus counts as activity. */
  private async updateFingerprint(win: WindowInfo | null): Promise<number> {
    const parts: string[] = [String(win?.id ?? 0)];
    if (this.windowBackend === 'hyprland') parts.push((await run('hyprctl', ['cursorpos'], 1000))?.trim() ?? '');
    const irq = readText('/proc/interrupts');
    if (irq) {
      for (const line of irq.split('\n')) {
        if (!INPUT_IRQ.test(line) || /xhci|ehci|ohci|usb/i.test(line)) continue;
        const counts = line.split(':')[1]?.trim().split(/\s+/) ?? [];
        let sum = 0;
        for (const c of counts) {
          if (!/^\d+$/.test(c)) break;
          sum += Number(c);
        }
        parts.push(String(sum));
      }
    }
    const fp = parts.join('|');
    const now = Date.now();
    if (fp !== this.fingerprint) {
      this.fingerprint = fp;
      this.lastActivity = now;
    }
    return now - this.lastActivity;
  }

  // -- lock --

  private async isLocked(): Promise<boolean> {
    for (const pid of listPids()) {
      const comm = readText(`/proc/${pid}/comm`);
      if (comm && LOCKERS.has(comm.trim())) return true;
    }
    if (this.sessionId === undefined) {
      this.sessionId = ENV.XDG_SESSION_ID || (await run('loginctl', ['show-user', String(process.getuid?.() ?? ''), '-p', 'Display', '--value']))?.trim() || null;
    }
    if (!this.sessionId) return false;
    return (await run('loginctl', ['show-session', this.sessionId, '-p', 'LockedHint', '--value'], 1500))?.trim() === 'yes';
  }

  private uptimeMs(): number {
    // Wall-clock boot time (includes suspend, like Windows' GetTickCount64).
    if (!this.bootMs) {
      const btime = /^btime (\d+)/m.exec(readText('/proc/stat') ?? '')?.[1];
      this.bootMs = btime ? Number(btime) * 1000 : Date.now() - os.uptime() * 1000;
    }
    return Math.max(0, Date.now() - this.bootMs);
  }

  // -- actions --

  async closeTab(hwnd: number): Promise<boolean> {
    if (!hwnd) return false;
    const backend = this.windowBackend;
    if (!backend || backend === 'none') return false;
    const current = await WINDOW_BACKENDS[backend].read().catch(() => null);
    if (!current || current.id !== hwnd) return false; // no longer in front
    if (backend === 'hyprland') {
      const target = `address:0x${hwnd.toString(16)}`;
      // Lua-config Hyprland (e.g. 0.57) takes Lua dispatchers; older versions the classic "sendshortcut" syntax.
      // Both print exactly "ok" on success (errors also exit 0, so the text is what counts).
      const lua = await run('hyprctl', ['dispatch', `hl.dsp.send_shortcut({ mods = "CTRL", key = "W", window = "${target}" })`]);
      if (lua?.trim() === 'ok') return true;
      const legacy = await run('hyprctl', ['dispatch', 'sendshortcut', `CTRL, W, ${target}`]);
      if (legacy?.trim() === 'ok') return true;
      // Fall through to the generic key injectors below.
    }
    if (backend === 'x11' && has('xdotool')) {
      return (await run('xdotool', ['key', '--clearmodifiers', 'ctrl+w'])) !== null;
    }
    if (ENV.WAYLAND_DISPLAY && has('wtype')) {
      return (await run('wtype', ['-M', 'ctrl', '-k', 'w', '-m', 'ctrl'])) !== null;
    }
    if (has('ydotool')) {
      return (await run('ydotool', ['key', '29:1', '17:1', '17:0', '29:0'])) !== null; // Ctrl+W
    }
    return false;
  }

  async notify(text: string): Promise<void> {
    const msg = text.slice(0, 400);
    if (has('notify-send') && (await run('notify-send', ['-a', 'WorkLens', '-u', 'critical', '-i', 'dialog-warning', 'WorkLens', msg], 5000)) !== null) return;
    if (ENV.HYPRLAND_INSTANCE_SIGNATURE && has('hyprctl')) {
      await run('hyprctl', ['notify', '0', '15000', 'rgb(ff5555)', `WorkLens: ${msg.replace(/\s*\n+\s*/g, ' ')}`]);
      return;
    }
    throw new Error('No notification service available');
  }

  stop(): void {
    this.notifier.stop();
  }
}

// ---- app limits: end every process of a blocked app -------------------------

function procParent(pid: number): number {
  const stat = readText(`/proc/${pid}/stat`);
  if (!stat) return 0;
  // "pid (comm with spaces) S ppid ..." — comm may contain ')' so split at the last one.
  const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return Number(rest[1]) || 0;
}

function procStart(pid: number): string {
  const stat = readText(`/proc/${pid}/stat`);
  return stat ? (stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? '') : '';
}

/**
 * Terminates a blocked app on Linux: the foreground process, its children, and
 * every process of this user whose app name matches the rule. Never touches the
 * agent itself or the processes it runs under (e.g. the terminal that started it).
 */
export function killLinuxApp(foregroundPid: number, names: string[]): boolean {
  const wanted = new Set<string>();
  for (const n of names) {
    const lower = n.toLowerCase().replace(/\.exe$/, '');
    wanted.add(lower);
    const key = linuxAppKey([lower]);
    if (key) wanted.add(key);
  }
  const myUid = process.getuid?.() ?? -1;
  const protectedPids = new Set<number>([0, 1, process.pid]);
  for (let p = process.ppid, i = 0; p > 1 && i < 64; p = procParent(p), i++) protectedPids.add(p);

  const children = new Map<number, number[]>();
  const targets = new Set<number>();
  for (const pid of listPids()) {
    let uid: number;
    try {
      uid = fs.statSync(`/proc/${pid}`).uid;
    } catch {
      continue;
    }
    // Same user only (root agent: any regular user).
    if (myUid === 0 ? uid < 1000 : uid !== myUid) continue;
    const ppid = procParent(pid);
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid)!.push(pid);
    const info = procInfo(pid);
    if (!info) continue;
    const key = linuxAppKey([info.comm, base(info.exe), base(info.argv[0]), asarApp(info.argv)]) ?? (GENERIC_LINUX_PROCESS.test(info.comm) ? null : info.comm.toLowerCase());
    if (key && wanted.has(key)) targets.add(pid);
  }
  if (foregroundPid > 1) targets.add(foregroundPid);
  // Include all descendants (renderers, helpers, zygotes...).
  const queue = [...targets];
  while (queue.length) {
    for (const c of children.get(queue.pop()!) ?? []) {
      if (!targets.has(c)) {
        targets.add(c);
        queue.push(c);
      }
    }
  }
  for (const p of protectedPids) targets.delete(p);
  if (targets.size === 0) return false;

  const started = new Map<number, string>();
  let killed = false;
  for (const pid of targets) {
    started.set(pid, procStart(pid));
    try {
      process.kill(pid, 'SIGTERM');
      killed = true;
    } catch {
      /* gone or not ours */
    }
  }
  // Force-kill anything that ignored SIGTERM (same process, not a reused pid).
  setTimeout(() => {
    for (const [pid, start] of started) {
      if (start && procStart(pid) === start) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          /* gone */
        }
      }
    }
  }, 2000).unref();
  return killed;
}
