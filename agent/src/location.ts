import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { AGENT_VERSION } from './syncer.js';

export interface Position {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export class LocationError extends Error {}

/** A Wi-Fi access point as sent to the server (signal in dBm). */
export interface SeenAccessPoint {
  bssid: string;
  ssid: string | null;
  signal: number | null;
}

/** What the server needs to verify the work place: a position and/or the Wi-Fi in range. */
export interface LocationEvidence {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  wifi: SeenAccessPoint[];
  /** Why no position could be read (the server shows it if the Wi-Fi does not match either). */
  positionError?: string;
}

/**
 * Reads the OS position and the nearby Wi-Fi in parallel (takes 1–15 s). Either
 * is enough for the server: the position is checked against the geofence, the
 * Wi-Fi against the office's access points.
 */
export async function readLocationEvidence(): Promise<LocationEvidence> {
  let positionP: Promise<Position>;
  let wifiP: Promise<AccessPoint[]>;
  if (process.platform === 'win32') {
    positionP = readWindows();
    wifiP = scanWifiWindows();
  } else if (process.platform === 'linux') {
    wifiP = scanWifiLinux();
    positionP = readLinux(wifiP);
  } else {
    throw new LocationError('Location is only available on Windows and Linux.');
  }
  const [pos, aps] = await Promise.allSettled([positionP, wifiP]);
  const wifi = aps.status === 'fulfilled' ? aps.value.map((a) => ({ bssid: a.macAddress, ssid: a.ssid, signal: a.signalStrength })) : [];
  if (pos.status === 'fulfilled') return { ...pos.value, wifi };
  const positionError = pos.reason instanceof Error ? pos.reason.message : String(pos.reason);
  if (wifi.length === 0) {
    // Nothing the server could verify: report the position error itself (unchanged Windows behaviour).
    throw pos.reason instanceof LocationError ? pos.reason : new LocationError(positionError);
  }
  return { wifi, positionError };
}

function run(cmd: string, args: string[], timeout: number): Promise<{ err: (Error & { killed?: boolean; code?: unknown }) | null; stdout: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout }, (err, stdout) => resolve({ err, stdout: String(stdout ?? '') }));
  });
}

function valid(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

// ---- Windows ----------------------------------------------------------------

// Windows Location API (GPS / Wi-Fi positioning) through System.Device.
const PS = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Device
$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High)
$null = $w.TryStart($false, [TimeSpan]::FromSeconds(8))
if ($w.Permission -eq 'Denied') { '{"error":"denied"}'; exit }
$t = 0
while ($w.Position.Location.IsUnknown -and $t -lt 60) { Start-Sleep -Milliseconds 250; $t++ }
$l = $w.Position.Location
$w.Stop()
if ($l.IsUnknown) { '{"error":"unknown"}'; exit }
[pscustomobject]@{ latitude = $l.Latitude; longitude = $l.Longitude; accuracy = $l.HorizontalAccuracy } | ConvertTo-Json -Compress
`;

async function readWindows(): Promise<Position> {
  const { err, stdout } = await run(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS],
    25_000,
  );
  let data: { latitude?: number; longitude?: number; accuracy?: number; error?: string } = {};
  try {
    data = JSON.parse(stdout.trim());
  } catch {
    /* fall through */
  }
  if (data.error === 'denied') {
    throw new LocationError('Location access is turned off. Open Windows Settings > Privacy & security > Location and turn it on.');
  }
  if (typeof data.latitude === 'number' && typeof data.longitude === 'number') {
    return { latitude: data.latitude, longitude: data.longitude, accuracy: Number.isFinite(data.accuracy) ? Number(data.accuracy) : 0 };
  }
  throw new LocationError(
    err?.killed
      ? 'Getting your location took too long. Try again.'
      : 'Could not determine your location. Make sure Location is on in Windows Settings and Wi-Fi is enabled, then try again.',
  );
}

// ---- Linux ------------------------------------------------------------------
//
// Linux has no single location API, so two sources are tried in order:
//  1. Nearby Wi-Fi access points (NetworkManager `nmcli`) looked up in an
//     Ichnaea-compatible geolocation service (BeaconDB by default). This is the
//     same Wi-Fi positioning Windows uses, and works on any NetworkManager desktop.
//  2. GeoClue's `where-am-i` tool, when the geoclue package is installed.

/** Ichnaea-compatible geolocate endpoint. Override with WORKLENS_GEOLOCATE_URL. */
const GEOLOCATE_URL = process.env.WORKLENS_GEOLOCATE_URL?.trim() || 'https://api.beacondb.net/v1/geolocate';

interface AccessPoint {
  macAddress: string;
  signalStrength: number;
  frequency?: number;
  ssid: string | null;
}

/** Parses `nmcli -t -f SIGNAL,FREQ,BSSID,SSID dev wifi list` (BSSID colons are escaped as `\:`). */
export function parseNmcli(stdout: string): AccessPoint[] {
  const seen = new Set<string>();
  const aps: AccessPoint[] = [];
  for (const line of stdout.split('\n')) {
    const m = /^(\d+):(\d+)(?: MHz)?:((?:[0-9A-Fa-f]{2}\\:){5}[0-9A-Fa-f]{2}):(.*)$/.exec(line.trim());
    if (!m) continue;
    const mac = m[3].replace(/\\:/g, ':').toLowerCase();
    const ssid = m[4].replace(/\\(.)/g, '$1');
    // Networks that opt out of location services.
    if (ssid.endsWith('_nomap')) continue;
    if (seen.has(mac)) continue;
    seen.add(mac);
    // nmcli reports signal as 0–100 %; the service expects dBm.
    aps.push({ macAddress: mac, signalStrength: percentToDbm(Number(m[1])), frequency: Number(m[2]), ssid: ssid || null });
  }
  return aps.sort((a, b) => b.signalStrength - a.signalStrength).slice(0, 60);
}

/** nmcli / netsh report signal as 0–100 %; dBm is what services and the server use. */
function percentToDbm(percent: number): number {
  return Math.round(Math.min(100, Math.max(0, percent)) / 2 - 100);
}

async function scanWifiLinux(): Promise<AccessPoint[]> {
  const args = ['-t', '-f', 'SIGNAL,FREQ,BSSID,SSID', 'dev', 'wifi', 'list'];
  // Ask for a fresh scan; fall back to the cached list if rescanning is not permitted.
  let { err, stdout } = await run('nmcli', [...args, '--rescan', 'yes'], 15_000);
  if ((err as { code?: unknown } | null)?.code === 'ENOENT') {
    // No NetworkManager: try iwd / wpa_supplicant-only systems via `iw` (needs no root for cached results).
    return scanWifiIw();
  }
  let aps = parseNmcli(stdout);
  if (aps.length === 0) {
    ({ err, stdout } = await run('nmcli', [...args, '--rescan', 'no'], 5_000));
    aps = parseNmcli(stdout);
  }
  if (aps.length === 0) {
    const radio = await run('nmcli', ['radio', 'wifi'], 3_000);
    if (/disabled/i.test(radio.stdout)) throw new LocationError('Wi-Fi is turned off. Turn Wi-Fi on (you do not need to connect) and try again.');
    throw new LocationError('No Wi-Fi networks found nearby. Turn Wi-Fi on (you do not need to connect) and try again.');
  }
  return aps;
}

/** Fallback for systems without NetworkManager: `iw dev <if> scan dump` (cached scan results). */
async function scanWifiIw(): Promise<AccessPoint[]> {
  const ifaces = fs.existsSync('/sys/class/net')
    ? fs.readdirSync('/sys/class/net').filter((i) => fs.existsSync(`/sys/class/net/${i}/wireless`))
    : [];
  if (ifaces.length === 0) throw new LocationError('No Wi-Fi adapter found on this laptop.');
  const aps: AccessPoint[] = [];
  for (const iface of ifaces) {
    const { stdout } = await run('iw', ['dev', iface, 'scan', 'dump'], 5_000);
    let cur: AccessPoint | null = null;
    for (const line of stdout.split('\n')) {
      const bss = /^BSS ([0-9a-f]{2}(?::[0-9a-f]{2}){5})/i.exec(line);
      if (bss) {
        cur = { macAddress: bss[1].toLowerCase(), signalStrength: -100, ssid: null };
        aps.push(cur);
        continue;
      }
      if (!cur) continue;
      const sig = /^\s*signal:\s*(-?[\d.]+)\s*dBm/.exec(line);
      if (sig) cur.signalStrength = Math.round(Number(sig[1]));
      const freq = /^\s*freq:\s*(\d+)/.exec(line);
      if (freq) cur.frequency = Number(freq[1]);
      const ssid = /^\s*SSID:\s?(.*)$/.exec(line);
      if (ssid) cur.ssid = ssid[1] || null;
    }
  }
  const usable = aps.filter((a) => !(a.ssid ?? '').endsWith('_nomap'));
  if (usable.length === 0) throw new LocationError('No Wi-Fi networks found nearby. Install NetworkManager or turn Wi-Fi on, then try again.');
  return usable.sort((a, b) => b.signalStrength - a.signalStrength).slice(0, 60);
}

async function wifiPosition(scan: Promise<AccessPoint[]>): Promise<Position> {
  const aps = await scan;
  if (aps.length < 2) throw new LocationError('Not enough Wi-Fi networks nearby to work out a position.');
  const wifiAccessPoints = aps.map(({ macAddress, signalStrength, frequency }) => ({ macAddress, signalStrength, ...(frequency ? { frequency } : {}) }));
  let res: Response;
  try {
    res = await fetch(GEOLOCATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': `WorkLens-Agent/${AGENT_VERSION}` },
      // considerIp: false — an IP-based guess is far too coarse for a geofence.
      body: JSON.stringify({ considerIp: false, wifiAccessPoints }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new LocationError('Could not reach the location service. Check your internet connection and try again.');
  }
  if (res.status === 404) {
    throw new LocationError('The location service does not know the Wi-Fi networks around you yet.');
  }
  if (!res.ok) throw new LocationError(`The location service returned an error (${res.status}).`);
  const data = (await res.json()) as { location?: { lat?: number; lng?: number }; accuracy?: number };
  const lat = Number(data.location?.lat);
  const lng = Number(data.location?.lng);
  if (!valid(lat, lng)) throw new LocationError('The location service returned no position.');
  return { latitude: lat, longitude: lng, accuracy: Number.isFinite(data.accuracy) ? Number(data.accuracy) : 0 };
}

const WHERE_AM_I = ['/usr/libexec/geoclue-2.0/demos/where-am-i', '/usr/lib/geoclue-2.0/demos/where-am-i'];

/** Parses GeoClue's where-am-i output ("Latitude: 24.86°", "Accuracy: 40.0 meters"). */
export function parseWhereAmI(stdout: string): Position | null {
  const pick = (label: string) => {
    const m = new RegExp(`${label}:\\s*(-?[\\d.]+)`, 'i').exec(stdout);
    return m ? Number(m[1]) : NaN;
  };
  const lat = pick('Latitude');
  const lng = pick('Longitude');
  if (!valid(lat, lng)) return null;
  const accuracy = pick('Accuracy');
  return { latitude: lat, longitude: lng, accuracy: Number.isFinite(accuracy) ? accuracy : 0 };
}

async function geocluePosition(): Promise<Position> {
  const bin = WHERE_AM_I.find((p) => fs.existsSync(p));
  if (!bin) throw new LocationError('GeoClue is not installed.');
  // -a 8: exact accuracy level; -t: seconds to wait for a fix.
  const { stdout } = await run(bin, ['-a', '8', '-t', '12'], 15_000);
  const pos = parseWhereAmI(stdout);
  if (!pos) throw new LocationError('GeoClue could not determine your location.');
  return pos;
}

async function readLinux(scan: Promise<AccessPoint[]>): Promise<Position> {
  const errors: string[] = [];
  for (const source of [() => wifiPosition(scan), geocluePosition]) {
    try {
      return await source();
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  console.warn('[location]', errors.join(' | '));
  // The Wi-Fi source's reason is the actionable one for most users.
  throw new LocationError(`Could not determine your location. ${errors[0]}`);
}

// ---- Windows Wi-Fi (best effort, only used as extra evidence) ------------------

/**
 * Parses `netsh wlan show networks mode=bssid`. Labels are localised on
 * non-English Windows, so lines are recognised by shape (MAC address, "NN%").
 */
export function parseNetsh(stdout: string): AccessPoint[] {
  const aps: AccessPoint[] = [];
  let ssid: string | null = null;
  let cur: AccessPoint | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    const s = /^SSID\s+\d+\s*:\s?(.*)$/.exec(line);
    if (s) {
      ssid = s[1].trim() || null;
      cur = null;
      continue;
    }
    const b = /^\s+\S*\s*\d+\s*:\s*([0-9a-f]{2}(?::[0-9a-f]{2}){5})\s*$/i.exec(line);
    if (b) {
      cur = { macAddress: b[1].toLowerCase(), signalStrength: -100, ssid };
      if (!(ssid ?? '').endsWith('_nomap')) aps.push(cur);
      continue;
    }
    const pct = /:\s*(\d{1,3})\s*%\s*$/.exec(line);
    if (cur && pct && cur.signalStrength === -100) cur.signalStrength = percentToDbm(Number(pct[1]));
  }
  return aps.sort((a, b) => b.signalStrength - a.signalStrength).slice(0, 60);
}

async function scanWifiWindows(): Promise<AccessPoint[]> {
  const { stdout } = await run('netsh', ['wlan', 'show', 'networks', 'mode=bssid'], 8_000);
  return parseNetsh(stdout);
}
