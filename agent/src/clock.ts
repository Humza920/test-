/**
 * Trusted clock for the agent. The laptop's own clock can be changed by the
 * employee, so the agent keeps an offset to the server's clock (learned on every
 * sync, persisted for offline use) and uses server-corrected time for segment
 * timestamps and for the daily reset of app limits. The server separately
 * records any clock change as an incident.
 */
class TrustedClock {
  private offsetMs = 0;
  private persist: ((v: number) => void) | null = null;

  init(saved: string | undefined, persist: (v: number) => void): void {
    const v = Number(saved);
    if (Number.isFinite(v)) this.offsetMs = v;
    this.persist = persist;
  }

  /** NTP-style: assume the server stamped its time halfway through the request. */
  learn(serverMs: number, sentMs: number, receivedMs: number): void {
    if (!Number.isFinite(serverMs)) return;
    const next = Math.round(serverMs - (sentMs + receivedMs) / 2);
    if (Math.abs(next - this.offsetMs) < 1000) return; // ignore jitter
    this.offsetMs = next;
    this.persist?.(next);
  }

  now(): number {
    return Date.now() + this.offsetMs;
  }

  date(): Date {
    return new Date(this.now());
  }

  get offset(): number {
    return this.offsetMs;
  }
}

export const clock = new TrustedClock();
