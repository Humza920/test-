import { execFile } from 'node:child_process';
import os from 'node:os';

export interface DeviceIdentity {
  serialNumber: string | null;
  manufacturer: string | null;
  model: string | null;
  hostname: string;
  windowsUser: string;
  osVersion: string;
  timezone: string;
}

/** Firmware placeholders that are not real serial numbers. */
const BOGUS_SERIALS = /^(to be filled.*|default string|system serial number|none|n\/a|0+|123456789|chassis serial number)$/i;

function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return v && !BOGUS_SERIALS.test(v) ? v : null;
}

const PS = `
$ErrorActionPreference = 'SilentlyContinue'
$bios = Get-CimInstance -ClassName Win32_BIOS
$cs = Get-CimInstance -ClassName Win32_ComputerSystem
$enc = Get-CimInstance -ClassName Win32_SystemEnclosure
$os = Get-CimInstance -ClassName Win32_OperatingSystem
[pscustomobject]@{
  biosSerial = $bios.SerialNumber
  enclosureSerial = $enc.SerialNumber
  manufacturer = $cs.Manufacturer
  model = $cs.Model
  osCaption = $os.Caption
  osBuild = $os.BuildNumber
} | ConvertTo-Json -Compress
`;

/** Reads the laptop's serial number and model once (about 1s, at startup). */
export async function readIdentity(): Promise<DeviceIdentity> {
  const base: DeviceIdentity = {
    serialNumber: null,
    manufacturer: null,
    model: null,
    hostname: os.hostname(),
    windowsUser: os.userInfo().username,
    osVersion: `${os.type()} ${os.release()}`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  if (process.platform !== 'win32') return base;

  const raw = await new Promise<string>((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS],
      { windowsHide: true, timeout: 20_000 },
      (_err, stdout) => resolve(stdout ?? ''),
    );
  });
  try {
    const info = JSON.parse(raw.trim()) as Record<string, unknown>;
    return {
      ...base,
      serialNumber: clean(info.biosSerial) ?? clean(info.enclosureSerial),
      manufacturer: clean(info.manufacturer),
      model: clean(info.model),
      osVersion: [clean(info.osCaption), info.osBuild ? `build ${info.osBuild}` : null].filter(Boolean).join(' ') || base.osVersion,
    };
  } catch {
    return base;
  }
}
