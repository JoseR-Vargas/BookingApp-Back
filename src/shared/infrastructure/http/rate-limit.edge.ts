// ===== LÍMITES EN EL BORDE HTTP =====
// What a door does when the shared counter (MongoDB) cannot be reached (spec 41): a login fails
// closed with 503, because a login without a limit is a risk; a public route fails open and logs,
// because a business whose agenda is down loses bookings.
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  RateLimiter,
  RefundableRateLimiter,
} from '../../application/rate-limiter.port';

/** The 503 of a login whose attempts cannot be counted. */
export const RATE_LIMIT_UNAVAILABLE_MESSAGE =
  'No pudimos verificar el inicio de sesión. Probá de nuevo en unos minutos.';

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Counts one login attempt; throws 503 when the counter cannot be reached. */
export async function consumeOrUnavailable(
  limiter: RateLimiter,
  key: string,
  logger: Logger,
): Promise<boolean> {
  try {
    return await limiter.tryConsume(key);
  } catch (error) {
    logger.error(`Rate limiter unavailable: ${reasonOf(error)}`);
    throw new ServiceUnavailableException(RATE_LIMIT_UNAVAILABLE_MESSAGE);
  }
}

/** Counts one public request; lets it pass (and logs) when the counter cannot be reached. */
export async function consumeOrAllow(
  limiter: RateLimiter,
  key: string,
  logger: Logger,
): Promise<boolean> {
  try {
    return await limiter.tryConsume(key);
  } catch (error) {
    logger.warn(
      `Rate limiter unavailable, request allowed: ${reasonOf(error)}`,
    );
    return true;
  }
}

/**
 * Gives back an attempt reserved by a login that did not fail. When the counter cannot be reached it
 * only logs: the login already succeeded, and an attempt counted twice is harmless.
 */
export async function refundOrLog(
  limiter: RefundableRateLimiter,
  key: string,
  logger: Logger,
): Promise<void> {
  try {
    await limiter.refund(key);
  } catch (error) {
    logger.warn(
      `Rate limiter unavailable, attempt not refunded: ${reasonOf(error)}`,
    );
  }
}

/** Seconds of `Retry-After` for a login; 503 when the counter cannot be reached. */
export async function retryAfterOrUnavailable(
  limiter: RateLimiter,
  key: string,
  logger: Logger,
): Promise<number> {
  try {
    return await limiter.retryAfter(key);
  } catch (error) {
    logger.error(`Rate limiter unavailable: ${reasonOf(error)}`);
    throw new ServiceUnavailableException(RATE_LIMIT_UNAVAILABLE_MESSAGE);
  }
}
