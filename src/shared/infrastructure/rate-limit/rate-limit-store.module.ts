// ===== MÓDULO DE CONTADORES =====
// The one store of every limiter (spec 41): the `rate_limits` collection of the application's
// MongoDB connection. Each module binds its own limiter port to a `MongoRateLimiter` with its own
// scope and limit through `mongoRateLimiterProvider`.
import { Module, Provider } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { SystemClock } from '../system.clock';
import {
  MongoRateLimitStore,
  rateLimitStoreOn,
} from './mongo-rate-limit.store';
import { MongoRateLimiter, RateLimitPolicy } from './mongo-rate-limiter';

@Module({
  providers: [
    {
      provide: MongoRateLimitStore,
      useFactory: (connection: Connection) => rateLimitStoreOn(connection),
      inject: [getConnectionToken()],
    },
  ],
  exports: [MongoRateLimitStore],
})
export class RateLimitStoreModule {}

/**
 * Binds `token` to a limiter that counts in MongoDB. The policy is read when the provider is built,
 * so its environment overrides (tests, staging) apply at startup.
 */
export function mongoRateLimiterProvider(
  token: symbol,
  policy: () => RateLimitPolicy,
): Provider {
  return {
    provide: token,
    useFactory: (store: MongoRateLimitStore) =>
      new MongoRateLimiter(store, new SystemClock(), policy()),
    inject: [MongoRateLimitStore],
  };
}
