// ===== LÍMITE DE PEDIDOS EN MONGODB =====
// The adapter of the `RateLimiter` port every production module binds (spec 41). It counts in a
// fixed window: the window of an attempt is `floor(now / windowMs)`, so one document and one atomic
// operation per attempt are enough, and every backend instance shares the same counter.
import { Clock } from '../../application/clock.port';
import { RefundableRateLimiter } from '../../application/rate-limiter.port';
import { MongoRateLimitStore } from './mongo-rate-limit.store';

export {
  RATE_LIMITS_COLLECTION,
  RateLimitDocument,
} from './mongo-rate-limit.store';

export interface RateLimitPolicy {
  /** The prefix of the counters of this limiter: limiters with different scopes never mix. */
  scope: string;
  /** Attempts allowed per window and key. */
  max: number;
  windowMs: number;
}

export class MongoRateLimiter implements RefundableRateLimiter {
  constructor(
    private readonly store: MongoRateLimitStore,
    private readonly clock: Clock,
    private readonly policy: RateLimitPolicy,
  ) {}

  async tryConsume(key: string): Promise<boolean> {
    const { id, end } = this.window(key);
    const count = await this.store.increment(id, end);
    return count <= this.policy.max;
  }

  async refund(key: string): Promise<void> {
    await this.store.decrement(this.window(key).id);
  }

  async retryAfter(key: string): Promise<number> {
    const { id, end } = this.window(key);
    const count = await this.store.count(id);
    if (count < this.policy.max) return 0;
    const millis = end.getTime() - this.clock.now().getTime();
    return Math.max(1, Math.ceil(millis / 1000));
  }

  private window(key: string): { id: string; end: Date } {
    const { scope, windowMs } = this.policy;
    const now = this.clock.now().getTime();
    const start = Math.floor(now / windowMs) * windowMs;
    return { id: `${scope}:${key}:${start}`, end: new Date(start + windowMs) };
  }
}
