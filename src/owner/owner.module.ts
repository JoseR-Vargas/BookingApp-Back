// ===== OWNER MODULE =====
// Composition root of the owner account of the platform (spec 27): the only
// place where its ports are bound to adapters. The password hasher and the
// session tokens are the ones of the admin accounts (exported by AuthModule).

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CLOCK } from '../shared/application/clock.port';
import { SystemClock } from '../shared/infrastructure/system.clock';
import {
  RateLimitStoreModule,
  mongoRateLimiterProvider,
} from '../shared/infrastructure/rate-limit/rate-limit-store.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import {
  OWNER_LOGIN_LIMITER,
  OWNER_SESSION_READER,
  OWNER_SESSION_WRITER,
} from './application/ports/owner-session.ports';
import {
  OWNER_USER_READER,
  OWNER_USER_WRITER,
} from './application/ports/owner-user.ports';
import { AuthenticateOwnerSessionUseCase } from './application/use-cases/authenticate-owner-session.use-case';
import { CreateOwnerUseCase } from './application/use-cases/create-owner.use-case';
import { LoginOwnerUseCase } from './application/use-cases/login-owner.use-case';
import { LogoutOwnerUseCase } from './application/use-cases/logout-owner.use-case';
import { OwnerSessionController } from './infrastructure/http/owner-session.controller';
import {
  OwnerSessionRecord,
  OwnerSessionSchema,
  OwnerUserRecord,
  OwnerUserSchema,
} from './infrastructure/persistence/mongo/owner.entities';
import {
  MongoOwnerSessionRepository,
  MongoOwnerUserRepository,
} from './infrastructure/persistence/mongo/mongo-owner.repositories';

/** 5 login attempts per 15 minutes per IP. */
export const OWNER_LOGIN_LIMIT = { max: 5, windowMs: 15 * 60 * 1000 };

/** `OWNER_LOGIN_LIMIT_MAX` overrides the 5 attempts (tests, staging). */
export const ownerLoginLimit = (
  env: NodeJS.ProcessEnv = process.env,
): { max: number; windowMs: number } => {
  const max = Number(env.OWNER_LOGIN_LIMIT_MAX);
  return {
    ...OWNER_LOGIN_LIMIT,
    max: Number.isInteger(max) && max > 0 ? max : OWNER_LOGIN_LIMIT.max,
  };
};

@Module({
  imports: [
    // Gives the application its `TENANT_SCOPE`; the owner routes are exempt from the tenant middleware.
    TenancyModule,
    // The login attempts count in MongoDB (spec 41).
    RateLimitStoreModule,
    MongooseModule.forFeature([
      { name: OwnerUserRecord.name, schema: OwnerUserSchema },
      { name: OwnerSessionRecord.name, schema: OwnerSessionSchema },
    ]),
  ],
  controllers: [OwnerSessionController],
  providers: [
    MongoOwnerUserRepository,
    MongoOwnerSessionRepository,
    { provide: OWNER_USER_READER, useExisting: MongoOwnerUserRepository },
    { provide: OWNER_USER_WRITER, useExisting: MongoOwnerUserRepository },
    { provide: OWNER_SESSION_READER, useExisting: MongoOwnerSessionRepository },
    { provide: OWNER_SESSION_WRITER, useExisting: MongoOwnerSessionRepository },
    { provide: CLOCK, useClass: SystemClock },
    mongoRateLimiterProvider(OWNER_LOGIN_LIMITER, () => ({
      scope: 'owner-login',
      ...ownerLoginLimit(),
    })),
    LoginOwnerUseCase,
    LogoutOwnerUseCase,
    AuthenticateOwnerSessionUseCase,
    CreateOwnerUseCase,
  ],
  exports: [AuthenticateOwnerSessionUseCase, CreateOwnerUseCase],
})
export class OwnerModule {}
