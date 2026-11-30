/**
 * Builds a portable, no-install agent package for employee laptops:
 *
 *   release/WorkLens-Agent/
 *     node.exe                  signed Node.js runtime (copied from this PC)
 *     agent.mjs                 the agent bundled into one file
 *     web/                      the employee portal (served at http://127.0.0.1:4317)
 *     .env                      settings (allowed portal origins)
 *     Start WorkLens.cmd        double-click: starts the agent and opens the portal
 *     Enable auto-start.cmd     start automatically when Windows signs in
 *     Disable auto-start.cmd
 *   release/WorkLens-Agent.zip
 *
 * On Linux the same folder gets a `node` binary, shell launchers
 * (start-worklens.sh, enable-autostart.sh, disable-autostart.sh) and a .tar.gz.
 * The Node runtime is copied from the machine that builds the package, so build
 * on the same OS (and CPU type) as the employee laptops.
 *
 * Usage: npm run package:agent
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const out = path.join(root, 'release', 'WorkLens-Agent');
const zip = path.join(root, 'release', isWindows ? 'WorkLens-Agent.zip' : `WorkLens-Agent-${process.platform}-${process.arch}.tar.gz`);

fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(zip, { force: true });
fs.mkdirSync(out, { recursive: true });

// 1) Employee portal (uses VITE_API_URL from web/.env, i.e. the backend address).
console.log('[package] building portal…');
execFileSync('npm', ['run', 'build', '-w', 'web'], { cwd: root, stdio: 'inherit', shell: true });
fs.cpSync(path.join(root, 'web', 'dist'), path.join(out, 'web'), { recursive: true });

// 2) Agent bundled into a single ESM file (express etc. included).
console.log('[package] bundling agent…');
await build({
  entryPoints: [path.join(root, 'agent', 'src', 'index.ts')],
  outfile: path.join(out, 'agent.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  legalComments: 'none',
  // CommonJS deps inside an ESM bundle need require().
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});

// 3) Runtime: the node binary from this machine (no install needed on the laptop).
fs.copyFileSync(process.execPath, path.join(out, isWindows ? 'node.exe' : 'node'));
if (!isWindows) fs.chmodSync(path.join(out, 'node'), 0o755);

// 4) Settings.
const agentEnv = path.join(root, 'agent', '.env');
fs.copyFileSync(fs.existsSync(agentEnv) ? agentEnv : path.join(root, 'agent', '.env.example'), path.join(out, '.env'));

if (!isWindows) {
  writeLinuxLaunchers();
  console.log('[package] creating archive…');
  execFileSync('tar', ['-czf', zip, '-C', path.dirname(out), path.basename(out)], { stdio: 'inherit' });
  console.log(`[package] done: ${zip} (${(fs.statSync(zip).size / 1024 / 1024).toFixed(1)} MB)`);
  process.exit(0);
}

// 5) Launchers (CRLF line endings for cmd.exe).
const crlf = (s) => s.trim().split('\n').join('\r\n') + '\r\n';
fs.writeFileSync(
  path.join(out, 'run-agent.cmd'),
  crlf(`
@echo off
cd /d "%~dp0"
set WORKLENS_ENV_FILE=%~dp0.env
set WORKLENS_WEB_DIST=%~dp0web
"%~dp0node.exe" --disable-warning=ExperimentalWarning "%~dp0agent.mjs"
`),
);
fs.writeFileSync(
  path.join(out, 'Start WorkLens.cmd'),
  crlf(`
@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4317/api/health -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "WorkLens Agent" /min "%~dp0run-agent.cmd"
  echo Starting WorkLens...
  timeout /t 4 /nobreak >nul
)
start "" http://127.0.0.1:4317
`),
);
fs.writeFileSync(
  path.join(out, 'Enable auto-start.cmd'),
  crlf(`
@echo off
set STARTUP=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup
> "%STARTUP%\\WorkLens Agent.cmd" echo @start "WorkLens Agent" /min "%~dp0run-agent.cmd"
echo WorkLens will now start automatically when you sign in to Windows.
pause
`),
);
fs.writeFileSync(
  path.join(out, 'Disable auto-start.cmd'),
  crlf(`
@echo off
del "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\WorkLens Agent.cmd" 2>nul
echo Auto-start removed.
pause
`),
);
fs.writeFileSync(
  path.join(out, 'README.txt'),
  crlf(`
WorkLens Agent (no installation needed)

1. Double-click "Start WorkLens.cmd".
   The employee portal opens at http://127.0.0.1:4317
2. Enter this laptop's serial number and register (first time only).
3. Optional: double-click "Enable auto-start.cmd" so tracking starts with Windows.

Requirements on this laptop:
- Same network as the WorkLens server.
- Windows Settings > Privacy & security > Location: On
- Windows Settings > Time & language > Set time automatically: On

Keep the minimized "WorkLens Agent" window open (closing it stops tracking).
`),
);

// 6) Zip it.
console.log('[package] creating zip…');
execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${out}\\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });
const mb = (f) => (fs.statSync(f).size / 1024 / 1024).toFixed(1);
console.log(`[package] done: ${zip} (${mb(zip)} MB)`);

function writeLinuxLaunchers() {
  const sh = (name, body) => {
    fs.writeFileSync(path.join(out, name), body.trim() + '\n');
    fs.chmodSync(path.join(out, name), 0o755);
  };
  sh(
    'run-agent.sh',
    `
#!/bin/sh
# Runs the WorkLens agent in the foreground (used by start-worklens.sh and the autostart service).
DIR="$(cd "$(dirname "$0")" && pwd)"
export WORKLENS_ENV_FILE="$DIR/.env"
export WORKLENS_WEB_DIST="$DIR/web"
exec "$DIR/node" --disable-warning=ExperimentalWarning "$DIR/agent.mjs"
`,
  );
  sh(
    'start-worklens.sh',
    `
#!/bin/sh
# Starts the agent in the background (if it is not running yet) and opens the portal.
DIR="$(cd "$(dirname "$0")" && pwd)"
if ! "$DIR/node" -e "fetch('http://127.0.0.1:4317/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then
  if systemctl --user cat worklens-agent.service >/dev/null 2>&1; then
    systemctl --user start worklens-agent.service
  else
    nohup "$DIR/run-agent.sh" >"$DIR/agent.log" 2>&1 &
  fi
  echo "Starting WorkLens..."
  sleep 4
fi
xdg-open http://127.0.0.1:4317 >/dev/null 2>&1 || echo "Open http://127.0.0.1:4317 in your browser."
`,
  );
  sh(
    'enable-autostart.sh',
    `
#!/bin/sh
# Starts WorkLens automatically at sign-in (systemd user service, or XDG autostart as a fallback).
DIR="$(cd "$(dirname "$0")" && pwd)"
if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  cat >"$HOME/.config/systemd/user/worklens-agent.service" <<UNIT
[Unit]
Description=WorkLens Agent
After=graphical-session.target network-online.target
PartOf=graphical-session.target

[Service]
ExecStart="$DIR/run-agent.sh"
Restart=always
RestartSec=5

[Install]
WantedBy=graphical-session.target
UNIT
  systemctl --user daemon-reload
  # Window/idle tracking needs the desktop session's environment.
  systemctl --user import-environment DISPLAY WAYLAND_DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_ID HYPRLAND_INSTANCE_SIGNATURE SWAYSOCK DBUS_SESSION_BUS_ADDRESS 2>/dev/null
  if systemctl --user enable --now worklens-agent.service; then
    echo "WorkLens will now start automatically when you sign in."
    echo "Hyprland/Sway: if graphical-session.target is not used by your setup, add  exec-once = systemctl --user start worklens-agent  to your config."
    exit 0
  fi
fi
mkdir -p "$HOME/.config/autostart"
cat >"$HOME/.config/autostart/worklens-agent.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=WorkLens Agent
Exec="$DIR/run-agent.sh"
X-GNOME-Autostart-enabled=true
NoDisplay=true
DESKTOP
echo "WorkLens will now start automatically when you sign in."
echo "Hyprland/Sway: add  exec-once = $DIR/run-agent.sh  to your config if it does not start."
`,
  );
  sh(
    'disable-autostart.sh',
    `
#!/bin/sh
systemctl --user disable --now worklens-agent.service 2>/dev/null
rm -f "$HOME/.config/systemd/user/worklens-agent.service" "$HOME/.config/autostart/worklens-agent.desktop"
systemctl --user daemon-reload 2>/dev/null
echo "Auto-start removed."
`,
  );
  fs.writeFileSync(
    path.join(out, 'README.txt'),
    `
WorkLens Agent for Linux (no installation needed)

1. Run ./start-worklens.sh
   The employee portal opens at http://127.0.0.1:4317
2. Enter this laptop's serial number and register (first time only).
3. Optional: run ./enable-autostart.sh so tracking starts when you sign in.

Requirements on this laptop:
- Same network as the WorkLens server.
- Wi-Fi turned on (check-in recognises the office Wi-Fi; you do not need to be connected).
- NetworkManager (nmcli) for Wi-Fi scanning (most desktops have it).
- Automatic date & time turned on.
- Activity tracking supports Hyprland, Sway, KDE (with kdotool), GNOME (with the
  "Focused Window D-Bus" extension) and X11 desktops.
`.trimStart(),
  );
}
