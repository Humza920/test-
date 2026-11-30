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
 * Usage: npm run package:agent
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'release', 'WorkLens-Agent');
const zip = path.join(root, 'release', 'WorkLens-Agent.zip');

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

// 3) Runtime: the signed node.exe from this machine (no install needed on the laptop).
fs.copyFileSync(process.execPath, path.join(out, 'node.exe'));

// 4) Settings.
const agentEnv = path.join(root, 'agent', '.env');
fs.copyFileSync(fs.existsSync(agentEnv) ? agentEnv : path.join(root, 'agent', '.env.example'), path.join(out, '.env'));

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
