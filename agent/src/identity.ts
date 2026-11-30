import { execFile } from 'node:child_process';
import fs from 'node:fs';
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

function readFile(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null; // product_serial / board_serial are root-only on most distros
  }
}

/** Linux: firmware (DMI) data from sysfs and the distro name from /etc/os-release. */
function readLinuxIdentity(kernel: string): Partial<DeviceIdentity> {
  const dmi = (name: string) => clean(readFile(`/sys/class/dmi/id/${name}`));
  const manufacturer = dmi('sys_vendor');
  const productName = dmi('product_name');
  // Lenovo puts the marketing name ("ThinkPad T14 Gen 2") in product_version and a type code in product_name.
  const version = dmi('product_version');
  const model =
    version && /lenovo/i.test(manufacturer ?? '') && /[a-z]{3,}/i.test(version) && !/^(none|not applicable)$/i.test(version)
      ? version
      : productName;
  const osRelease = readFile('/etc/os-release') ?? readFile('/usr/lib/os-release') ?? '';
  const pretty = /^PRETTY_NAME="?([^"\n]+)"?$/m.exec(osRelease)?.[1]?.trim();
  return {
    serialNumber: dmi('product_serial') ?? dmi('board_serial') ?? dmi('chassis_serial'),
    manufacturer,
    model,
    osVersion: pretty ? `${pretty} (${kernel})` : kernel,
  };
}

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
  if (process.platform === 'linux') return { ...base, ...readLinuxIdentity(base.osVersion) };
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
