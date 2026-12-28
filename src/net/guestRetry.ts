/**
 * Step 3b (pure): when a guest's page tries its connection to the host again, and when it gives up.
 *
 * - Silence: nothing from the host for `timeout` s means the connection is dead. Every new socket starts its own
 *   silence clock (`opened`), so a socket that is still waiting for its welcome after an outage is not killed by
 *   the silence of the old one.
 * - Retries: the first comes after `first` s, each later one waits twice as long, never more than `maxEvery` s.
 * - Giving up: the host holds an away guest's place for `awayTimeout` s, so the page keeps trying until that long
 *   after the connection was lost, then shows "lost" (after that the place is a paint-bot's until the page comes
 *   back on its own, which reopening the page still does).
 */

export interface RetryLimits {
  /** Nothing heard from the host for this long (s): the connection is dead. */
  timeout: number;
  /** The first retry waits this long (s); each later one doubles, up to `maxEvery` s. */
  first: number;
  maxEvery: number;
  /** Keep trying this long (s) after the connection was lost. */
  giveUpAfter: number;
}

export class GuestRetry {
  private lastHeard = 0;
  private lostAt = -1;
  private tries = 0;

  constructor(private limits: RetryLimits) {}

  /** A fresh start (Join, or the page shown again): no outage, the silence clock from `t`. */
  reset(t: number) {
    this.lastHeard = t;
    this.lostAt = -1;
    this.tries = 0;
  }

  /** Something arrived from the host (or this page stood still, so silence says nothing). */
  heard(t: number) {
    this.lastHeard = t;
  }

  /** A new socket was opened at `t`: its silence clock starts now. */
  opened(t: number) {
    this.lastHeard = t;
  }

  /** The host welcomed this page: the connection works again. */
  welcomed(t: number) {
    this.reset(t);
  }

  /** The connection has been silent too long. */
  silent(t: number) {
    return t - this.lastHeard > this.limits.timeout;
  }

  /** Seconds since anything was heard from the host. */
  quietFor(t: number) {
    return t - this.lastHeard;
  }

  /** The connection failed at `t`: how long to wait before the next try (s), or null to give up. */
  next(t: number): number | null {
    if (this.lostAt < 0) this.lostAt = t;
    if (t - this.lostAt >= this.limits.giveUpAfter) return null;
    const delay = Math.min(this.limits.maxEvery, this.limits.first * 2 ** this.tries);
    this.tries++;
    return delay;
  }
}
