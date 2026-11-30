import { config } from './config.js';
import { clock } from './clock.js';
import { Store } from './db.js';
import { readIdentity, type DeviceIdentity } from './identity.js';
import { WindowsProbe, type Probe } from './probe.js';
import { LinuxProbe } from './probe-linux.js';
import { createServer } from './server.js';
import { Syncer } from './syncer.js';
import { Enforcer } from './enforcer.js';
import { Tracker } from './tracker.js';

const store = new Store(config.dbFile);
// Server-corrected clock: the laptop clock may be changed by the user.
clock.init(store.getSetting('clock.offsetMs'), (v) => store.setSetting('clock.offsetMs', String(v)));
const probe: Probe | null = !config.trackerEnabled ? null : process.platform === 'win32' ? new WindowsProbe() : new LinuxProbe();
const tracker = new Tracker(store, config, probe);

let identity: DeviceIdentity | null = null;
const enforcer = new Enforcer(store, probe);
tracker.onSample = (sample, nowMs) => enforcer.onSample(sample, nowMs);
tracker.enforceWhilePaused = () => enforcer.hasRules();
tracker.shouldRecord = () => syncer.link().linked;
const syncer = new Syncer(store, tracker, () => identity, config.syncIntervalMs, enforcer);

if (!config.trackerEnabled) {
  console.warn(`[worklens] tracker disabled: platform "${process.platform}" is not supported (Windows and Linux only).`);
}

tracker.start();
syncer.start();

void readIdentity().then((id) => {
  identity = id;
  console.log(`[worklens] device: ${id.manufacturer ?? '?'} ${id.model ?? ''} · serial ${id.serialNumber ?? 'not available'} · ${id.hostname}`);
  const link = syncer.link();
  console.log(
    link.linked
      ? `[worklens] linked to ${link.serverUrl} as ${link.serialNumber} (${link.employeeName})`
      : '[worklens] not registered yet: open the dashboard and use "Register Device".',
  );
});

const app = createServer(store, tracker, syncer, enforcer, config);
const server = app.listen(config.port, config.host, () => {
  console.log(`[worklens] agent API listening on http://${config.host}:${config.port}`);
  console.log(`[worklens] local buffer: ${config.dbFile}`);
  console.log(
    `[worklens] poll ${config.pollIntervalMs}ms, idle after ${config.idleThresholdSeconds}s, sync every ${config.syncIntervalMs / 1000}s`,
  );
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[worklens] port ${config.port} is in use. Is another WorkLens agent running? Set WORKLENS_PORT to change it.`);
  } else {
    console.error('[worklens] server error', err);
  }
  void shutdown(1);
});

let stopping = false;
async function shutdown(code = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  try {
    tracker.stop();
    syncer.stop();
    // Flush the final segment/AGENT_STOP event to the server, but never hang on exit.
    await Promise.race([syncer.syncNow(), new Promise((r) => setTimeout(r, 3000))]);
    store.close();
  } catch (err) {
    console.error('[worklens] error during shutdown', err);
  }
  server.close();
  process.exit(code);
}

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));
process.on('SIGBREAK', () => void shutdown(0));
