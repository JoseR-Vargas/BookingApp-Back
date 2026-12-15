import { Clock } from '../../application/clock.port';
import { RefundableRateLimiter } from '../../application/rate-limiter.port';

export interface RateLimit {
  /** Attempts allowed per window and key. */
  max: number;
  windowMs: number;
}

/**
 * A sliding window per key, in the memory of the process. FOR UNIT TESTS ONLY
 * (spec 41): with several instances each one counts on its own and a restart
 * forgets the counts, so no production module binds it (`MongoRateLimiter` is
 * the production adapter).
 * Keys whose attempts all left the window are swept at most once per window,
 * so the map never grows with every IP ever seen.
 */
export class SlidingWindowRateLimiter implements RefundableRateLimiter {
  private readonly attempts = new Map<string, number[]>();
  private lastSweep: number | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly limit: RateLimit,
  ) {}

  tryConsume(key: string): Promise<boolean> {
    return Promise.resolve(this.consume(key));
  }

  refund(key: string): Promise<void> {
    const recent = this.attempts.get(key);
    if (recent && recent.length > 0) recent.pop();
    return Promise.resolve();
  }

  retryAfter(key: string): Promise<number> {
    const now = this.clock.now().getTime();
    const recent = (this.attempts.get(key) ?? []).filter(
      (at) => at > now - this.limit.windowMs,
    );
    if (recent.length < this.limit.max) return Promise.resolve(0);
    const freedAt =
      recent[recent.length - this.limit.max] + this.limit.windowMs;
    return Promise.resolve(Math.max(1, Math.ceil((freedAt - now) / 1000)));
  }

  private consume(key: string): boolean {
    const now = this.clock.now().getTime();
    this.sweep(now);
    const recent = (this.attempts.get(key) ?? []).filter(
      (at) => at > now - this.limit.windowMs,
    );
    const allowed = recent.length < this.limit.max;
    if (allowed) recent.push(now);
    this.attempts.set(key, recent);
    return allowed;
  }

  /** How many keys are remembered (for tests). */
  trackedKeys(): number {
    return this.attempts.size;
  }

  private sweep(now: number): void {
    if (this.lastSweep !== null && now - this.lastSweep < this.limit.windowMs) {
      return;
    }
    this.lastSweep = now;
    for (const [key, times] of this.attempts) {
      if (times.every((at) => at <= now - this.limit.windowMs)) {
        this.attempts.delete(key);
      }
    }
  }
}
