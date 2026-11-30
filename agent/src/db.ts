import { clock } from './clock.js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type SegmentState = 'ACTIVE' | 'IDLE';

export type EventType =
  | 'AGENT_START'
  | 'AGENT_STOP'
  | 'SYSTEM_BOOT'
  | 'LOCK'
  | 'UNLOCK'
  | 'SLEEP'
  | 'WAKE'
  | 'PAUSE'
  | 'RESUME';

export interface SegmentRow {
  id: number;
  app_name: string;
  process_name: string;
  context: string | null;
  state: SegmentState;
  start_time: string;
  end_time: string;
  duration_seconds: number;
  is_open: number;
}

export interface RuleUsageRow {
  date: string;
  rule_id: string;
  seconds: number;
  block_count: number;
  last_blocked_at: string | null;
  warned: number;
  rev: number;
  synced_rev: number;
}

export interface EventRow {
  id: number;
  type: EventType;
  time: string;
  detail: string | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS segments (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  app_name         TEXT    NOT NULL,
  process_name     TEXT    NOT NULL,
  context          TEXT,
  state            TEXT    NOT NULL CHECK (state IN ('ACTIVE', 'IDLE')),
  start_time       TEXT    NOT NULL,  -- ISO-8601 UTC
  end_time         TEXT    NOT NULL,  -- ISO-8601 UTC
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  is_open          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_segments_start ON segments (start_time);
CREATE INDEX IF NOT EXISTS idx_segments_end   ON segments (end_time);

CREATE TABLE IF NOT EXISTS events (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  type   TEXT NOT NULL,
  time   TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_time ON events (time);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export class Store {
  readonly db: DatabaseSync;
  private readonly stmts;

  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 2000;');
    this.db.exec(SCHEMA);
    this.migrate();

    this.stmts = {
      insertSegment: this.db.prepare(
        `INSERT INTO segments (app_name, process_name, context, state, start_time, end_time, duration_seconds, is_open)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ),
      updateSegmentEnd: this.db.prepare(
        `UPDATE segments SET end_time = ?, duration_seconds = ?, is_open = ?, rev = rev + 1 WHERE id = ?`,
      ),
      // Only never-synced segments may be deleted; synced ones are kept at 0s so the server learns about it.
      deleteSegment: this.db.prepare(`DELETE FROM segments WHERE id = ? AND synced_rev = 0`),
      closeOrphans: this.db.prepare(`UPDATE segments SET is_open = 0, rev = rev + 1 WHERE is_open = 1`),
      deleteEmpty: this.db.prepare(`DELETE FROM segments WHERE duration_seconds <= 0 AND is_open = 0 AND synced_rev = 0`),
      unsyncedSegments: this.db.prepare(`SELECT * FROM segments WHERE rev > synced_rev ORDER BY id ASC LIMIT ?`),
      markSegmentSynced: this.db.prepare(`UPDATE segments SET synced_rev = MAX(synced_rev, ?) WHERE id = ?`),
      countUnsyncedSegments: this.db.prepare(`SELECT COUNT(*) AS n FROM segments WHERE rev > synced_rev`),
      markAllSegmentsSynced: this.db.prepare(`UPDATE segments SET synced_rev = rev WHERE is_open = 0`),
      unsyncedEvents: this.db.prepare(`SELECT * FROM events WHERE synced = 0 ORDER BY id ASC LIMIT ?`),
      markEventSynced: this.db.prepare(`UPDATE events SET synced = 1 WHERE id = ?`),
      countUnsyncedEvents: this.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE synced = 0`),
      markAllEventsSynced: this.db.prepare(`UPDATE events SET synced = 1`),
      deleteSetting: this.db.prepare(`DELETE FROM settings WHERE key = ?`),
      segmentsBetween: this.db.prepare(
        `SELECT * FROM segments WHERE end_time > ? AND start_time < ? ORDER BY start_time ASC`,
      ),
      insertEvent: this.db.prepare(`INSERT INTO events (type, time, detail) VALUES (?, ?, ?)`),
      eventsBetween: this.db.prepare(`SELECT * FROM events WHERE time >= ? AND time < ? ORDER BY time ASC`),
      lastEventOfType: this.db.prepare(`SELECT * FROM events WHERE type = ? ORDER BY time DESC LIMIT 1`),
      getSetting: this.db.prepare(`SELECT value FROM settings WHERE key = ?`),
      setSetting: this.db.prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ),
    };
  }

  /**
   * Segments left open by a crash or a hard shutdown already carry the time of
   * the last successful sample as end_time (it is updated on every tick), so we
   * only mark them closed. No time is invented for the period the agent was down.
   */
  recoverAfterUncleanExit(): number {
    const result = this.stmts.closeOrphans.run();
    this.stmts.deleteEmpty.run();
    return Number(result.changes);
  }

  insertSegment(s: {
    appName: string;
    processName: string;
    context: string | null;
    state: SegmentState;
    start: Date;
    end: Date;
    open: boolean;
  }): number {
    const duration = Math.max(0, Math.round((s.end.getTime() - s.start.getTime()) / 1000));
    const result = this.stmts.insertSegment.run(
      s.appName,
      s.processName,
      s.context,
      s.state,
      s.start.toISOString(),
      s.end.toISOString(),
      duration,
      s.open ? 1 : 0,
    );
    return Number(result.lastInsertRowid);
  }

  updateSegmentEnd(id: number, start: Date, end: Date, open: boolean): void {
    const duration = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
    if (!open && duration <= 0 && Number(this.stmts.deleteSegment.run(id).changes) > 0) return;
    this.stmts.updateSegmentEnd.run(end.toISOString(), duration, open ? 1 : 0, id);
  }

  /** Adds sync-tracking columns to databases created by earlier versions. */
  private migrate(): void {
    const columns = (table: string) =>
      new Set((this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
    const seg = columns('segments');
    if (!seg.has('rev')) this.db.exec('ALTER TABLE segments ADD COLUMN rev INTEGER NOT NULL DEFAULT 1');
    if (!seg.has('synced_rev')) this.db.exec('ALTER TABLE segments ADD COLUMN synced_rev INTEGER NOT NULL DEFAULT 0');
    if (!columns('events').has('synced')) this.db.exec('ALTER TABLE events ADD COLUMN synced INTEGER NOT NULL DEFAULT 0');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_segments_sync ON segments (synced_rev, rev)');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS rule_usage (
        date            TEXT    NOT NULL,  -- local YYYY-MM-DD
        rule_id         TEXT    NOT NULL,
        seconds         REAL    NOT NULL DEFAULT 0,
        block_count     INTEGER NOT NULL DEFAULT 0,
        last_blocked_at TEXT,
        warned          INTEGER NOT NULL DEFAULT 0,
        rev             INTEGER NOT NULL DEFAULT 1,
        synced_rev      INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (date, rule_id)
      );`);
  }

  // ---- Buffer housekeeping -------------------------------------------------

  /**
   * The server is the system of record. Once rows are confirmed by the server
   * they are removed here, so the laptop only holds what is still unsent.
   * Today's limit usage is kept because the agent needs it to enforce limits offline.
   */
  purgeSynced(today: string): void {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM segments WHERE is_open = 0 AND synced_rev >= rev').run();
      this.db.prepare('DELETE FROM events WHERE synced = 1').run();
      this.db.prepare('DELETE FROM rule_usage WHERE date < ? AND synced_rev >= rev').run(today);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Removes all buffered activity (used while the laptop is not registered). */
  clearBuffer(): void {
    this.db.exec('DELETE FROM segments; DELETE FROM events; DELETE FROM rule_usage;');
  }

  // ---- App limit usage ---------------------------------------------------

  usageFor(date: string): Map<string, RuleUsageRow> {
    const rows = this.db.prepare('SELECT * FROM rule_usage WHERE date = ?').all(date) as unknown as RuleUsageRow[];
    return new Map(rows.map((r) => [r.rule_id, r]));
  }

  addUsage(date: string, ruleId: string, seconds: number): void {
    this.db
      .prepare(
        `INSERT INTO rule_usage (date, rule_id, seconds) VALUES (?, ?, ?)
         ON CONFLICT(date, rule_id) DO UPDATE SET seconds = seconds + excluded.seconds, rev = rev + 1`,
      )
      .run(date, ruleId, seconds);
  }

  recordBlock(date: string, ruleId: string, at: Date): void {
    this.db
      .prepare(
        `INSERT INTO rule_usage (date, rule_id, block_count, last_blocked_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(date, rule_id) DO UPDATE SET block_count = block_count + 1, last_blocked_at = excluded.last_blocked_at, rev = rev + 1`,
      )
      .run(date, ruleId, at.toISOString());
  }

  markWarned(date: string, ruleId: string): void {
    this.db
      .prepare(
        `INSERT INTO rule_usage (date, rule_id, warned) VALUES (?, ?, 1)
         ON CONFLICT(date, rule_id) DO UPDATE SET warned = 1`,
      )
      .run(date, ruleId);
  }

  unsyncedUsage(): RuleUsageRow[] {
    return this.db.prepare('SELECT * FROM rule_usage WHERE rev > synced_rev LIMIT 500').all() as unknown as RuleUsageRow[];
  }

  markUsageSynced(rows: RuleUsageRow[]): void {
    const stmt = this.db.prepare('UPDATE rule_usage SET synced_rev = MAX(synced_rev, ?) WHERE date = ? AND rule_id = ?');
    for (const r of rows) stmt.run(r.rev, r.date, r.rule_id);
  }

  // ---- Sync outbox -------------------------------------------------------

  unsyncedSegments(limit: number): (SegmentRow & { rev: number })[] {
    return this.stmts.unsyncedSegments.all(limit) as unknown as (SegmentRow & { rev: number })[];
  }

  markSegmentsSynced(rows: { id: number; rev: number }[]): void {
    this.db.exec('BEGIN');
    try {
      for (const r of rows) this.stmts.markSegmentSynced.run(r.rev, r.id);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  unsyncedEvents(limit: number): EventRow[] {
    return this.stmts.unsyncedEvents.all(limit) as unknown as EventRow[];
  }

  markEventsSynced(ids: number[]): void {
    this.db.exec('BEGIN');
    try {
      for (const id of ids) this.stmts.markEventSynced.run(id);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  pendingCount(): number {
    const a = this.stmts.countUnsyncedSegments.get() as { n: number };
    const b = this.stmts.countUnsyncedEvents.get() as { n: number };
    return Number(a.n) + Number(b.n);
  }

  deleteSetting(key: string): void {
    this.stmts.deleteSetting.run(key);
  }

  segmentsBetween(from: Date, to: Date): SegmentRow[] {
    return this.stmts.segmentsBetween.all(from.toISOString(), to.toISOString()) as unknown as SegmentRow[];
  }

  logEvent(type: EventType, at: Date = clock.date(), detail?: string): void {
    this.stmts.insertEvent.run(type, at.toISOString(), detail ?? null);
  }

  eventsBetween(from: Date, to: Date): EventRow[] {
    return this.stmts.eventsBetween.all(from.toISOString(), to.toISOString()) as unknown as EventRow[];
  }

  lastEvent(type: EventType): EventRow | undefined {
    return this.stmts.lastEventOfType.get(type) as unknown as EventRow | undefined;
  }

  getSetting(key: string): string | undefined {
    const row = this.stmts.getSetting.get(key) as { value: string } | undefined;
    return row?.value;
  }

  setSetting(key: string, value: string): void {
    this.stmts.setSetting.run(key, value);
  }

  close(): void {
    this.db.close();
  }
}
