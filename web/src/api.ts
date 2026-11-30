export type AppCategory =
  | 'development'
  | 'browser'
  | 'communication'
  | 'design'
  | 'productivity'
  | 'media'
  | 'system'
  | 'other';

export type LiveState = 'UNREGISTERED' | 'STARTING' | 'ACTIVE' | 'IDLE' | 'LOCKED' | 'PAUSED' | 'UNSUPPORTED' | 'ERROR';

export interface SyncStatus {
  linked: boolean;
  serverUrl: string | null;
  serialNumber: string | null;
  employeeName: string | null;
  linkedAt: string | null;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  pending: number;
  syncing: boolean;
}

export interface Status {
  tracking: boolean;
  paused: boolean;
  state: LiveState;
  currentApp: { appName: string; processName: string; category: AppCategory; context: string | null } | null;
  segmentStartedAt: string | null;
  segmentSeconds: number;
  idleSeconds: number;
  idleThresholdSeconds: number;
  pollIntervalMs: number;
  agentStartedAt: string;
  lastSampleAt: string | null;
  lastError: string | null;
  demo: boolean;
  platform: string;
  today: string;
  dailyTargetSeconds: number;
  sync?: SyncStatus;
}

export interface DeviceIdentity {
  serialNumber: string | null;
  manufacturer: string | null;
  model: string | null;
  hostname: string;
  windowsUser: string;
  osVersion: string;
  timezone: string;
}

export interface AppBreakdown {
  appName: string;
  processName: string;
  category: AppCategory;
  activeSeconds: number;
  idleSeconds: number;
  sessions: number;
  share: number;
}

export interface Summary {
  date: string;
  timezone: string;
  activeSeconds: number;
  idleSeconds: number;
  lockedSeconds: number;
  targetSeconds: number;
  targetProgress: number;
  remainingSeconds: number;
  firstActivityAt: string | null;
  lastActivityAt: string | null;
  sessionCount: number;
  appSwitches: number;
  topApps: AppBreakdown[];
  generatedAt: string;
}

export interface TimelineSegment {
  id: number | string;
  appName: string;
  processName: string;
  category: AppCategory;
  state: 'ACTIVE' | 'IDLE';
  locked: boolean;
  contexts: string[];
  startTime: string;
  endTime: string;
  durationSeconds: number;
  open: boolean;
}

export interface TimelineEvent {
  id: number | string;
  type: string;
  time: string;
  detail: string | null;
}

export interface Timeline {
  date: string;
  rangeStart: string;
  rangeEnd: string;
  segments: TimelineSegment[];
  events: TimelineEvent[];
}

export interface Device {
  id: string;
  serialNumber: string;
  detectedSerial: string | null;
  employeeName: string;
  employeeEmail: string | null;
  department: string | null;
  hostname: string | null;
  windowsUser: string | null;
  manufacturer: string | null;
  model: string | null;
  osVersion: string | null;
  timezone: string;
  agentVersion: string | null;
  status: 'active' | 'disabled' | 'released';
  online: boolean;
  registeredAt: string | null;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  clockSkewMs: number | null;
  lastClockTamperAt: string | null;
  live: { state: string; appName: string | null; processName: string | null; since: string | null } | null;
}

export interface DeviceRow extends Device {
  today: { date: string | null; activeSeconds: number; idleSeconds: number };
}

export interface DeviceList {
  devices: DeviceRow[];
  totals: { registered: number; online: number; activeSeconds: number; idleSeconds: number };
  dailyTargetSeconds: number;
}

export interface DeviceDetail {
  device: Device;
  stats: { segmentCount: number; eventCount: number; trackingSince: string | null };
  dailyTargetSeconds: number;
}

export interface LimitRule {
  id: string;
  scope: 'device' | 'global';
  name: string;
  processes: string[];
  keywords: string[];
  dailyLimitMinutes: number;
  warnMinutesBefore: number;
  message: string | null;
  enabled: boolean;
  updatedAt: string | null;
}

export interface LimitWithUsage extends LimitRule {
  usage: { date: string; usedSeconds: number; blockCount: number; lastBlockedAt: string | null; blocked: boolean };
}

export type LimitInput = Pick<LimitRule, 'name' | 'processes' | 'keywords' | 'dailyLimitMinutes'> & {
  warnMinutesBefore?: number;
  message?: string | null;
  enabled?: boolean;
};

// ---- Attendance -------------------------------------------------------------

export interface Shift {
  id: string;
  name: string;
  windowStart: string;
  windowEnd: string;
  requiredMinutes: number;
  workDays: number[];
  isDefault: boolean;
  deviceCount?: number;
}
export type ShiftInput = Omit<Shift, 'id' | 'deviceCount'>;

export interface WorkLocation {
  id: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  active: boolean;
  /** Office Wi-Fi BSSIDs entered by the admin. */
  wifiBssids: string[];
  /** Access points learned from laptops verified inside the place (trusted = seen by 2+ laptops). */
  learnedWifi?: { total: number; trusted: number };
  deviceCount?: number;
}
export type LocationInput = Omit<WorkLocation, 'id' | 'deviceCount' | 'learnedWifi'> & { clearLearnedWifi?: boolean };

export type DayStatus = 'OFF_DAY' | 'NOT_STARTED' | 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETE' | 'SHORT' | 'MISSING' | 'ABSENT' | 'NO_SHIFT';

export interface AttendanceSession {
  id: string;
  /** null when the employee forgot to check in (only checked out). */
  checkInAt: string | null;
  checkOutAt: string | null;
  /** Forgotten punches: the day shows as MISSING. */
  missedCheckIn?: boolean;
  missedCheckOut?: boolean;
  checkInMethod?: 'gps' | 'wifi' | null;
  checkOutMethod?: 'gps' | 'wifi' | null;
  checkInPlace: string | null;
  checkOutPlace: string | null;
  checkInDistance: number | null;
  checkOutDistance: number | null;
}

export interface AttendanceReport {
  date: string;
  timezone: string;
  shift: Shift | null;
  place: PublicPlace | null;
  isWorkDay: boolean;
  window: { start: string; end: string; started: boolean; over: boolean; settled?: boolean };
  requiredSeconds: number;
  attendedSeconds: number;
  remainingSeconds: number;
  activeSecondsInWindow: number;
  checkedIn: boolean;
  openSince: string | null;
  status: DayStatus;
  missedCheckIns?: number;
  missedCheckOuts?: number;
  /** The day is over and its result is saved. */
  finalized?: boolean;
  sessions: AttendanceSession[];
  assignment?: { shiftId: string | null; locationId: string | null };
}

export interface AttendanceRow {
  device: Device;
  date: string | null;
  shift: Shift | null;
  status: DayStatus;
  requiredSeconds: number;
  attendedSeconds: number;
  activeSecondsInWindow: number;
  firstCheckIn: string | null;
  lastCheckOut: string | null;
  checkedIn: boolean;
  missedCheckIns?: number;
  missedCheckOuts?: number;
  place: string | null;
}

export interface AttendanceHistoryDay {
  date: string;
  status: DayStatus;
  requiredSeconds: number;
  attendedSeconds: number;
  activeSecondsInWindow: number;
  firstCheckIn: string | null;
  lastCheckOut: string | null;
  missedCheckIns: number;
  missedCheckOuts: number;
  place: string | null;
  shift: string | null;
  finalized: boolean;
}

export interface AttendanceHistory {
  serialNumber: string;
  employeeName: string;
  timezone: string;
  from: string;
  to: string;
  days: AttendanceHistoryDay[];
}

export interface Incident {
  id: string;
  type: 'CLOCK_CHANGED' | 'CLOCK_OUT_OF_SYNC';
  at: string;
  skewMs: number | null;
  previousSkewMs: number | null;
  autoCheckedOut: boolean;
  detail: string | null;
}

/** Limits as enforced by the local agent, with today's usage on this laptop. */
export interface LocalLimit {
  id: string;
  name: string;
  processes: string[];
  keywords: string[];
  dailyLimitMinutes: number;
  date: string;
  usedSeconds: number;
  limitSeconds: number;
  remainingSeconds: number;
  blocked: boolean;
  blockCount: number;
  lastBlockedAt: string | null;
  activeNow: boolean;
}

export interface RegisterInput {
  serialNumber: string;
  employeeName: string;
  employeeEmail?: string;
  department?: string;
  detectedSerial?: string | null;
  hostname?: string | null;
  windowsUser?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  osVersion?: string | null;
  timezone?: string | null;
  agentVersion?: string | null;
  locationId?: string | null;
}

export interface PublicPlace {
  id: string;
  name: string;
  address: string | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const trim = (u: string) => u.replace(/\/+$/, '');

/** Central backend (server/), hosted separately from this frontend. Both allow each other via CORS. */
export const API_URL: string = trim(import.meta.env.VITE_API_URL || 'http://localhost:4000');
/** Tracker agent on the employee's own laptop. */
export const AGENT_URL: string = trim(import.meta.env.VITE_AGENT_URL || 'http://127.0.0.1:4317');

/**
 * True when this page is served by the laptop's own agent (http://127.0.0.1:4317).
 * That is the supported way to open the employee portal: browsers block pages on
 * a network address (e.g. http://192.168.x.x:5173) from calling 127.0.0.1.
 */
export const SERVED_BY_AGENT: boolean = (() => {
  try {
    return new URL(AGENT_URL).port === window.location.port && ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  } catch {
    return false;
  }
})();

/** Where employees should open their portal. */
export const PORTAL_URL = AGENT_URL;

const SERVER_BASE = `${API_URL}/api`;
const AGENT_BASE = SERVED_BY_AGENT ? "/api" : `${AGENT_URL}/api`;

/** URL the agent itself uses to reach the backend. */
export const SERVER_URL_FOR_AGENT = API_URL;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
    });
  } catch {
    throw new ApiError('Network error: the service is not reachable.', 0);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(body.error ?? `${res.status} ${res.statusText}`, res.status);
  return body as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const agentApi = {
  status: () => request<Status>(`${AGENT_BASE}/status`),
  summary: (date: string) => request<Summary>(`${AGENT_BASE}/summary?date=${encodeURIComponent(date)}`),
  timeline: (date: string) => request<Timeline>(`${AGENT_BASE}/timeline?date=${encodeURIComponent(date)}`),
  identity: () =>
    request<{ identity: DeviceIdentity | null; agentVersion: string; sync: SyncStatus }>(`${AGENT_BASE}/local/identity`),
  link: (serverUrl: string, deviceToken: string) =>
    request<{ sync: SyncStatus }>(`${AGENT_BASE}/local/link`, json({ serverUrl, deviceToken })),
  syncNow: () => request<{ sync: SyncStatus }>(`${AGENT_BASE}/local/sync`, json({})),
  limits: () => request<{ limits: LocalLimit[] }>(`${AGENT_BASE}/local/limits`),
  attendance: (date: string) => request<AttendanceReport>(`${AGENT_BASE}/attendance?date=${encodeURIComponent(date)}`),
  checkIn: () => request<{ ok: true; place: string | null; report: AttendanceReport }>(`${AGENT_BASE}/attendance/check-in`, json({})),
  checkOut: () => request<{ ok: true; place: string | null; report: AttendanceReport }>(`${AGENT_BASE}/attendance/check-out`, json({})),
};

export const serverApi = {
  health: () => request<{ ok: boolean; database: string }>(`${SERVER_BASE}/health`),
  locations: () => request<{ locations: PublicPlace[] }>(`${SERVER_BASE}/locations`),
  register: (input: RegisterInput) =>
    request<{ device: Device; deviceToken: string }>(`${SERVER_BASE}/devices/register`, json(input)),
};

export function adminApi(key: string) {
  const h = { headers: { 'x-admin-key': key } };
  const s = (serial: string) => encodeURIComponent(serial);
  return {
    session: () => request<{ ok: true }>(`${SERVER_BASE}/admin/session`, h),
    devices: (search = '', date?: string) =>
      request<DeviceList>(
        `${SERVER_BASE}/admin/devices?search=${encodeURIComponent(search)}${date ? `&date=${date}` : ''}`,
        h,
      ),
    device: (serial: string) => request<DeviceDetail>(`${SERVER_BASE}/admin/devices/${s(serial)}`, h),
    summary: (serial: string, date: string) =>
      request<Summary>(`${SERVER_BASE}/admin/devices/${s(serial)}/summary?date=${date}`, h),
    timeline: (serial: string, date: string) =>
      request<Timeline>(`${SERVER_BASE}/admin/devices/${s(serial)}/timeline?date=${date}`, h),
    update: (serial: string, patch: Partial<Pick<Device, 'status' | 'employeeName' | 'employeeEmail' | 'department'>>) =>
      request<{ device: Device }>(`${SERVER_BASE}/admin/devices/${s(serial)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
        ...h,
      }),
    release: (serial: string) =>
      request<{ device: Device }>(`${SERVER_BASE}/admin/devices/${s(serial)}/release`, { method: 'POST', ...h }),
    globalLimits: () => request<{ limits: LimitRule[] }>(`${SERVER_BASE}/admin/limits`, h),
    createGlobalLimit: (input: LimitInput) =>
      request<{ limit: LimitRule }>(`${SERVER_BASE}/admin/limits`, { method: 'POST', body: JSON.stringify(input), ...h }),
    deviceLimits: (serial: string, date?: string) =>
      request<{ date: string; limits: LimitWithUsage[] }>(
        `${SERVER_BASE}/admin/devices/${s(serial)}/limits${date ? `?date=${date}` : ''}`,
        h,
      ),
    createDeviceLimit: (serial: string, input: LimitInput) =>
      request<{ limit: LimitRule }>(`${SERVER_BASE}/admin/devices/${s(serial)}/limits`, {
        method: 'POST',
        body: JSON.stringify(input),
        ...h,
      }),
    updateLimit: (id: string, patch: Partial<LimitInput>) =>
      request<{ limit: LimitRule }>(`${SERVER_BASE}/admin/limits/${id}`, { method: 'PATCH', body: JSON.stringify(patch), ...h }),
    deleteLimit: (id: string) => request<{ ok: true }>(`${SERVER_BASE}/admin/limits/${id}`, { method: 'DELETE', ...h }),
    locations: () => request<{ locations: WorkLocation[] }>(`${SERVER_BASE}/admin/locations`, h),
    createLocation: (input: LocationInput) => request<{ location: WorkLocation }>(`${SERVER_BASE}/admin/locations`, { method: 'POST', body: JSON.stringify(input), ...h }),
    updateLocation: (id: string, input: Partial<LocationInput>) => request<{ location: WorkLocation }>(`${SERVER_BASE}/admin/locations/${id}`, { method: 'PATCH', body: JSON.stringify(input), ...h }),
    deleteLocation: (id: string) => request<{ ok: true }>(`${SERVER_BASE}/admin/locations/${id}`, { method: 'DELETE', ...h }),
    shifts: () => request<{ shifts: Shift[] }>(`${SERVER_BASE}/admin/shifts`, h),
    createShift: (input: ShiftInput) => request<{ shift: Shift }>(`${SERVER_BASE}/admin/shifts`, { method: 'POST', body: JSON.stringify(input), ...h }),
    updateShift: (id: string, input: ShiftInput) => request<{ shift: Shift }>(`${SERVER_BASE}/admin/shifts/${id}`, { method: 'PUT', body: JSON.stringify(input), ...h }),
    deleteShift: (id: string) => request<{ ok: true }>(`${SERVER_BASE}/admin/shifts/${id}`, { method: 'DELETE', ...h }),
    attendance: (date?: string) => request<{ rows: AttendanceRow[] }>(`${SERVER_BASE}/admin/attendance${date ? `?date=${date}` : ''}`, h),
    deviceAttendance: (serial: string, date?: string) => request<AttendanceReport>(`${SERVER_BASE}/admin/devices/${s(serial)}/attendance${date ? `?date=${date}` : ''}`, h),
    deviceAttendanceHistory: (serial: string, from: string, to: string) =>
      request<AttendanceHistory>(`${SERVER_BASE}/admin/devices/${s(serial)}/attendance/history?from=${from}&to=${to}`, h),
    assign: (serial: string, body: { shiftId?: string | null; locationId?: string | null }) => request<{ device: Device }>(`${SERVER_BASE}/admin/devices/${s(serial)}/assignment`, { method: 'PUT', body: JSON.stringify(body), ...h }),
    incidents: (serial: string) => request<{ incidents: Incident[] }>(`${SERVER_BASE}/admin/devices/${s(serial)}/incidents`, h),
    remove: (serial: string) =>
      request<{ ok: true }>(`${SERVER_BASE}/admin/devices/${s(serial)}`, { method: 'DELETE', ...h }),
  };
}
export type AdminApi = ReturnType<typeof adminApi>;
