import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';

/**
 * One raw sample from Windows. The raw window title only lives in memory long
 * enough to be sanitized; it is never written to disk.
 */
export interface ProbeSample {
  pid: number;
  process: string;
  description: string | null;
  title: string;
  idleMs: number;
  locked: boolean;
  uptimeMs: number;
  /** Foreground window handle (used to close a blocked browser tab). */
  hwnd: number;
}

/** Platform probe: Windows (WindowsProbe) or Linux (LinuxProbe in probe-linux.ts). */
export interface Probe {
  sample(timeoutMs?: number): Promise<ProbeSample>;
  /** Closes the active tab of a browser window (only if it is still in front). */
  closeTab(hwnd: number): Promise<boolean>;
  /** Shows a notice to the employee without blocking the agent. */
  notify(text: string): Promise<void>;
  stop(): void;
}

/**
 * A single long-lived PowerShell process hosts a small compiled C# helper that
 * calls Win32 directly: GetForegroundWindow, GetWindowThreadProcessId,
 * GetWindowText, GetLastInputInfo and OpenInputDesktop/SwitchDesktop (for lock
 * detection). Node writes one line to stdin per sample; the helper answers with
 * one JSON line. Compiling once and reusing the process keeps CPU usage far below
 * spawning PowerShell on every poll. When Node exits, stdin closes and the
 * helper exits too.
 */
const CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class WorkLensProbe {
  [StructLayout(LayoutKind.Sequential)]
  struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

  delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool SwitchDesktop(IntPtr hDesk);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr hDesk);
  [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

  /** Sends Ctrl+W (close tab) only if that window is still in the foreground. */
  public static string CloseTab(long hwnd) {
    if (GetForegroundWindow().ToInt64() != hwnd) return "{\"ok\":false}";
    keybd_event(0x11, 0, 0, UIntPtr.Zero);       // Ctrl down
    keybd_event(0x57, 0, 0, UIntPtr.Zero);       // W down
    keybd_event(0x57, 0, 2, UIntPtr.Zero);       // W up
    keybd_event(0x11, 0, 2, UIntPtr.Zero);       // Ctrl up
    return "{\"ok\":true}";
  }

  /** Non-blocking, top-most notice so the employee knows why an app closed. */
  public static string Notify(string text) {
    var t = new System.Threading.Thread(() => MessageBoxW(IntPtr.Zero, text, "WorkLens", 0x00051040));
    t.IsBackground = true;
    t.Start();
    return "{\"ok\":true}";
  }

  static readonly Dictionary<uint, string[]> cache = new Dictionary<uint, string[]>();

  static string Esc(string s) {
    if (s == null) return "null";
    var sb = new StringBuilder("\"");
    foreach (char c in s) {
      if (c == '"') sb.Append("\\\"");
      else if (c == '\\') sb.Append("\\\\");
      else if (c < 0x20) sb.Append(string.Format("\\u{0:x4}", (int)c));
      else sb.Append(c);
    }
    return sb.Append('"').ToString();
  }

  static bool IsLocked() {
    // The input desktop cannot be switched to while the workstation is locked
    // (or the secure desktop / UAC prompt is up).
    IntPtr h = OpenInputDesktop(0, false, 0x0100);
    if (h == IntPtr.Zero) return true;
    bool ok = SwitchDesktop(h);
    CloseDesktop(h);
    return !ok;
  }

  static string[] ProcessInfo(uint pid) {
    string[] info;
    if (cache.TryGetValue(pid, out info)) return info;
    string name = "unknown", desc = null;
    try {
      var p = Process.GetProcessById((int)pid);
      name = p.ProcessName;
      try { desc = p.MainModule.FileVersionInfo.FileDescription; } catch { }
    } catch { }
    info = new string[] { name, desc };
    if (cache.Count > 512) cache.Clear();
    cache[pid] = info;
    return info;
  }

  public static string Sample() {
    var lii = new LASTINPUTINFO();
    lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    long idle = 0;
    if (GetLastInputInfo(ref lii)) idle = (long)(((uint)Environment.TickCount - lii.dwTime) & 0xFFFFFFFF);
    bool locked = IsLocked();

    IntPtr hwnd = GetForegroundWindow();
    uint pid = 0;
    string title = "";
    if (hwnd != IntPtr.Zero) {
      GetWindowThreadProcessId(hwnd, out pid);
      var sb = new StringBuilder(512);
      GetWindowText(hwnd, sb, sb.Capacity);
      title = sb.ToString();
    }
    var info = pid == 0 ? new string[] { "unknown", null } : ProcessInfo(pid);

    // UWP apps are hosted by ApplicationFrameHost; the real app is a child window.
    if (string.Equals(info[0], "ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) {
      uint hostPid = pid, childPid = 0;
      EnumChildWindows(hwnd, (h, l) => {
        uint cp; GetWindowThreadProcessId(h, out cp);
        if (cp != hostPid) { childPid = cp; return false; }
        return true;
      }, IntPtr.Zero);
      if (childPid != 0) { pid = childPid; info = ProcessInfo(childPid); }
    }

    return "{\"pid\":" + pid +
      ",\"process\":" + Esc(info[0]) +
      ",\"description\":" + Esc(info[1]) +
      ",\"title\":" + Esc(title) +
      ",\"idleMs\":" + idle +
      ",\"locked\":" + (locked ? "true" : "false") +
      ",\"uptimeMs\":" + GetTickCount64() +
      ",\"hwnd\":" + hwnd.ToInt64() + "}";
  }
}
`;

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
${CSHARP}
'@
[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  try {
    if ($line.StartsWith('w ')) { $out = [WorkLensProbe]::CloseTab([long]$line.Substring(2)) }
    elseif ($line.StartsWith('n ')) { $out = [WorkLensProbe]::Notify([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(2)))) }
    else { $out = [WorkLensProbe]::Sample() }
  } catch { $out = '{"error":' + (ConvertTo-Json ([string]$_)) + '}' }
  [Console]::Out.WriteLine($out)
  [Console]::Out.Flush()
}
`;

type Pending = { resolve: (s: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

export class WindowsProbe implements Probe {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private queue: Pending[] = [];
  private restarts = 0;

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    this.child = child;

    this.ready = new Promise<void>((resolve, reject) => {
      const startupTimer = setTimeout(() => reject(new Error('Windows probe did not start within 30s')), 30_000);
      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        const text = line.trim();
        if (!text.startsWith('{')) return;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(text);
        } catch {
          return;
        }
        if (parsed.ready) {
          clearTimeout(startupTimer);
          resolve();
          return;
        }
        const pending = this.queue.shift();
        if (!pending) return;
        clearTimeout(pending.timer);
        if (typeof parsed.error === 'string') pending.reject(new Error(parsed.error));
        else pending.resolve(parsed);
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-2000);
      });
      child.on('exit', (code) => {
        clearTimeout(startupTimer);
        const err = new Error(`Windows probe exited (code ${code}). ${stderr.trim()}`);
        reject(err);
        for (const p of this.queue.splice(0)) {
          clearTimeout(p.timer);
          p.reject(err);
        }
        this.child = null;
        this.ready = null;
      });
    });
    return this.ready;
  }

  async sample(timeoutMs = 5000): Promise<ProbeSample> {
    return this.command<ProbeSample>('s', timeoutMs);
  }

  /** Closes the active tab of a browser window (if still in front). */
  async closeTab(hwnd: number): Promise<boolean> {
    const r = await this.command<{ ok: boolean }>(`w ${Math.trunc(hwnd)}`);
    return r.ok;
  }

  /** Shows a top-most notice to the employee without blocking the agent. */
  async notify(text: string): Promise<void> {
    await this.command(`n ${Buffer.from(text.slice(0, 400), 'utf8').toString('base64')}`);
  }

  private async command<T>(line: string, timeoutMs = 5000): Promise<T> {
    try {
      await this.start();
    } catch (err) {
      this.restarts += 1;
      throw err;
    }
    const child = this.child;
    if (!child) throw new Error('Windows probe is not running');
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.queue.findIndex((p) => p.timer === timer);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(new Error('Windows probe command timed out'));
        // A stuck helper is restarted on the next sample.
        this.child?.kill();
      }, timeoutMs);
      this.queue.push({ resolve, reject, timer });
      child.stdin.write(`${line}\n`);
    });
  }

  get restartCount(): number {
    return this.restarts;
  }

  stop(): void {
    if (this.child) {
      this.child.stdin.end();
      this.child.kill();
      this.child = null;
      this.ready = null;
    }
  }
}
