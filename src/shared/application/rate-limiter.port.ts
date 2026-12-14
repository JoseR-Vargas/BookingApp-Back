// ===== PUERTO: LÍMITE DE PEDIDOS =====
// Counts the attempts of a key (an IP, an email, a business) and says whether one more is allowed
// (spec 22). Every limiter of the application is an instance of this port with its own scope and
// limit; in production they all count in the shared MongoDB collection (spec 41), so every
// instance of the backend sees the same counters.

export interface RateLimiter {
  /**
   * Counts one attempt of `key` and resolves whether it is allowed. An attempt over the limit is
   * refused. It rejects when the counter cannot be reached; the edge decides what that means.
   */
  tryConsume(key: string): Promise<boolean>;
  /** Seconds until `key` may try again (for `Retry-After`); 0 when it may try now. */
  retryAfter(key: string): Promise<number>;
}

/**
 * A limiter that counts only the attempts that fail (spec 41, admin login). To stay correct under
 * concurrent requests every attempt is RESERVED first with `tryConsume` (atomic) and given back with
 * `refund` once it turns out it did not fail. Reading the count and adding after a failure would let
 * every request that arrives while the count is below the limit through.
 */
export interface RefundableRateLimiter extends RateLimiter {
  /** Gives back one attempt of `key` reserved by `tryConsume`; never goes below zero. */
  refund(key: string): Promise<void>;
}

/** The limiter of the public endpoints (availability and new bookings). */
export const PUBLIC_RATE_LIMITER = Symbol('PUBLIC_RATE_LIMITER');
