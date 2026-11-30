import { execFile } from 'node:child_process';

export interface Position {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export class LocationError extends Error {}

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

/** Reads this laptop's position from Windows (takes 1–15 s). */
export function readPosition(): Promise<Position> {
  if (process.platform !== 'win32') return Promise.reject(new LocationError('Location is only available on Windows.'));
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS],
      { windowsHide: true, timeout: 25_000 },
      (err, stdout) => {
        let data: { latitude?: number; longitude?: number; accuracy?: number; error?: string } = {};
        try {
          data = JSON.parse(String(stdout).trim());
        } catch {
          /* fall through */
        }
        if (data.error === 'denied') {
          reject(new LocationError('Location access is turned off. Open Windows Settings > Privacy & security > Location and turn it on.'));
        } else if (typeof data.latitude === 'number' && typeof data.longitude === 'number') {
          resolve({ latitude: data.latitude, longitude: data.longitude, accuracy: Number.isFinite(data.accuracy) ? Number(data.accuracy) : 0 });
        } else {
          reject(
            new LocationError(
              err?.killed
                ? 'Getting your location took too long. Try again.'
                : 'Could not determine your location. Make sure Location is on in Windows Settings and Wi-Fi is enabled, then try again.',
            ),
          );
        }
      },
    );
  });
}
