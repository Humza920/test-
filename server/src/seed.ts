/**
 * Adds demo devices (serials starting with "DEMO-") with 7 days of activity to
 * MongoDB so the admin panel can be previewed. Real devices are never touched.
 *
 *   npm run seed:server            add / refresh demo devices
 *   npm run seed:server -- --clean remove all demo devices and their data
 */
import mongoose from 'mongoose';
import { config, validateConfig } from './config.js';
import { Device } from './models/Device.js';
import { ActivityEvent } from './models/Event.js';
import { Segment } from './models/Segment.js';
import { AppLimit } from './models/AppLimit.js';
import { RuleUsage } from './models/RuleUsage.js';

validateConfig();
await mongoose.connect(config.mongoUri, { dbName: config.mongoDb, serverSelectionTimeoutMS: 15_000 });

const demoDevices = await Device.find({ serialNumber: /^DEMO-/ }).select('_id');
const ids = demoDevices.map((d) => d._id);
await Promise.all([
  Segment.deleteMany({ device: { $in: ids } }),
  ActivityEvent.deleteMany({ device: { $in: ids } }),
  AppLimit.deleteMany({ device: { $in: ids } }),
  RuleUsage.deleteMany({ device: { $in: ids } }),
]);
await Device.deleteMany({ _id: { $in: ids } });

if (process.argv.includes('--clean')) {
  console.log(`[seed] removed ${ids.length} demo device(s)`);
  await mongoose.disconnect();
  process.exit(0);
}

let seed = 7;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const between = (a: number, b: number) => a + rand() * (b - a);

const PEOPLE = [
  { serial: 'DEMO-5CD1234ABC', name: 'Ayesha Khan', email: 'ayesha.khan@example.com', dept: 'Engineering', host: 'ENG-LT-014', make: 'HP', model: 'EliteBook 840 G9', online: true },
  { serial: 'DEMO-PF3K9XYZ', name: 'Bilal Ahmed', email: 'bilal.ahmed@example.com', dept: 'Design', host: 'DSN-LT-003', make: 'Lenovo', model: 'ThinkPad X1 Carbon Gen 11', online: true },
  { serial: 'DEMO-FVFG77QQ', name: 'Sara Malik', email: 'sara.malik@example.com', dept: 'Operations', host: 'OPS-LT-021', make: 'Dell', model: 'Latitude 7440', online: false },
];

const APPS: Record<string, { app: string; proc: string; cat: string; w: number; ctx?: string[] }[]> = {
  Engineering: [
    { app: 'VS Code', proc: 'Code.exe', cat: 'development', w: 40, ctx: ['billing-api', 'web-portal'] },
    { app: 'Google Chrome', proc: 'chrome.exe', cat: 'browser', w: 22 },
    { app: 'Windows Terminal', proc: 'WindowsTerminal.exe', cat: 'development', w: 14 },
    { app: 'Microsoft Teams', proc: 'ms-teams.exe', cat: 'communication', w: 12 },
    { app: 'Postman', proc: 'Postman.exe', cat: 'development', w: 6 },
  ],
  Design: [
    { app: 'Figma', proc: 'Figma.exe', cat: 'design', w: 45 },
    { app: 'Google Chrome', proc: 'chrome.exe', cat: 'browser', w: 20 },
    { app: 'Photoshop', proc: 'Photoshop.exe', cat: 'design', w: 15 },
    { app: 'Slack', proc: 'slack.exe', cat: 'communication', w: 12 },
  ],
  Operations: [
    { app: 'Microsoft Excel', proc: 'EXCEL.EXE', cat: 'productivity', w: 35 },
    { app: 'Outlook', proc: 'OUTLOOK.EXE', cat: 'communication', w: 25 },
    { app: 'Microsoft Teams', proc: 'ms-teams.exe', cat: 'communication', w: 20 },
    { app: 'Google Chrome', proc: 'chrome.exe', cat: 'browser', w: 15 },
  ],
};

function pick<T extends { w: number }>(list: T[]): T {
  let r = rand() * list.reduce((n, a) => n + a.w, 0);
  for (const a of list) if ((r -= a.w) <= 0) return a;
  return list[0];
}

const now = Date.now();
let totalSegments = 0;
for (const p of PEOPLE) {
  const device = await Device.create({
    serialNumber: p.serial,
    employeeName: p.name,
    employeeEmail: p.email,
    department: p.dept,
    hostname: p.host,
    windowsUser: p.name.split(' ')[0].toLowerCase(),
    manufacturer: p.make,
    model: p.model,
    osVersion: 'Microsoft Windows 11 Pro build 26100',
    timezone: 'Asia/Karachi',
    agentVersion: '0.2.0',
    status: 'active',
    registeredAt: new Date(now - 8 * 86400_000),
  });

  const segments: object[] = [];
  const events: object[] = [];
  let clientId = 1;
  let eventId = 1;
  let lastEnd = 0;
  let lastApp: (typeof APPS)[string][number] | null = null;
  for (let dayOffset = 6; dayOffset >= 0; dayOffset--) {
    const day = new Date(now - dayOffset * 86400_000);
    // 09:00-ish Asia/Karachi (UTC+5) = 04:00 UTC
    let t = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 4, 0) + between(-20, 40) * 60_000;
    const end = Math.min(t + between(7.8, 9.4) * 3600_000, dayOffset === 0 ? now - (p.online ? 0 : 3 * 3600_000) : Infinity);
    const lunch = t + between(3.6, 4.3) * 3600_000;
    let lunchDone = false;
    events.push({ device: device._id, clientId: eventId++, type: 'AGENT_START', time: new Date(t - 60_000) });
    while (t < end) {
      if (!lunchDone && t >= lunch) {
        const e = Math.min(end, t + between(35, 55) * 60_000);
        segments.push({ device: device._id, clientId: clientId++, appName: 'Screen Locked', processName: 'LockApp.exe', category: 'system', state: 'IDLE', startTime: new Date(t), endTime: new Date(e), durationSeconds: Math.round((e - t) / 1000) });
        events.push({ device: device._id, clientId: eventId++, type: 'LOCK', time: new Date(t) }, { device: device._id, clientId: eventId++, type: 'UNLOCK', time: new Date(e) });
        t = e;
        lunchDone = true;
        continue;
      }
      const a = pick(APPS[p.dept]);
      const e = Math.min(end, t + between(3, 32) * 60_000);
      segments.push({ device: device._id, clientId: clientId++, appName: a.app, processName: a.proc, category: a.cat, context: a.ctx ? a.ctx[Math.floor(rand() * a.ctx.length)] : null, state: 'ACTIVE', startTime: new Date(t), endTime: new Date(e), durationSeconds: Math.round((e - t) / 1000) });
      t = e;
      lastApp = a;
      if (t < end && rand() < 0.1) {
        const ie = Math.min(end, t + between(5, 15) * 60_000);
        segments.push({ device: device._id, clientId: clientId++, appName: a.app, processName: a.proc, category: a.cat, state: 'IDLE', startTime: new Date(t), endTime: new Date(ie), durationSeconds: Math.round((ie - t) / 1000) });
        t = ie;
      }
    }
    lastEnd = t;
  }
  if (p.online && segments.length) (segments[segments.length - 1] as { open?: boolean }).open = true;
  await Segment.insertMany(segments);
  await ActivityEvent.insertMany(events);
  await Device.updateOne(
    { _id: device._id },
    {
      lastSeenAt: new Date(p.online ? now : lastEnd),
      lastSyncAt: new Date(p.online ? now : lastEnd),
      live: p.online && lastApp ? { state: 'ACTIVE', appName: lastApp.app, processName: lastApp.proc, since: new Date(now - 12 * 60_000) } : {},
    },
  );
  totalSegments += segments.length;
}
console.log(`[seed] created ${PEOPLE.length} demo devices with ${totalSegments} segments in "${config.mongoDb}"`);
console.log('[seed] remove them with: npm run seed:server -- --clean');
await mongoose.disconnect();
