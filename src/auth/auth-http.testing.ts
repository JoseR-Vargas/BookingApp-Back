/**
 * Test-only wiring: the auth controllers over the in-memory adapters, with the
 * same use cases and tokens as `auth.module.ts` and no database.
 */
import { Provider } from '@nestjs/common';
import { CLOCK, Clock } from '../shared/application/clock.port';
import { SlidingWindowRateLimiter } from '../shared/infrastructure/rate-limit/sliding-window-rate-limiter';
import {
  ADMIN_LOGIN_EMAIL_LIMIT,
  ADMIN_LOGIN_EMAIL_LIMITER,
  ADMIN_LOGIN_IP_LIMIT,
  ADMIN_LOGIN_IP_LIMITER,
} from './application/ports/admin-login-limiter.port';
import {
  PASSWORD_FORGOT_LIMIT,
  PASSWORD_FORGOT_LIMITER,
} from './application/ports/password-forgot-limiter.port';
import {
  PASSWORD_RESET_ISSUER,
  PASSWORD_RESET_MAILER,
  PASSWORD_RESET_REDEEMER,
  PasswordResetMailer,
} from './application/ports/password-reset.ports';
import { RequestPasswordResetUseCase } from './application/use-cases/request-password-reset.use-case';
import { ResetAdminPasswordUseCase } from './application/use-cases/reset-admin-password.use-case';
import { AdminPasswordController } from './infrastructure/http/admin-password.controller';
import { InMemoryPasswordResetRepository } from './infrastructure/persistence/in-memory/in-memory-password-reset.repository';
import { RecordingPasswordResetMailer } from './password-reset.testing';
import { ADMIN_SESSION_READER } from './application/ports/admin-session.reader';
import { ADMIN_SESSION_WRITER } from './application/ports/admin-session.writer';
import { ADMIN_USER_READER } from './application/ports/admin-user.reader';
import { ADMIN_USER_WRITER } from './application/ports/admin-user.writer';
import {
  PASSWORD_HASHER,
  PasswordHasher,
} from './application/ports/password-hasher.port';
import { SESSION_TOKENS } from './application/ports/session-tokens.port';
import { AuthenticateAdminSessionUseCase } from './application/use-cases/authenticate-admin-session.use-case';
import { ChangeAdminUserRoleUseCase } from './application/use-cases/change-admin-user-role.use-case';
import { CreateAdminUserUseCase } from './application/use-cases/create-admin-user.use-case';
import { DeactivateAdminUserUseCase } from './application/use-cases/deactivate-admin-user.use-case';
import { ListAdminUsersUseCase } from './application/use-cases/list-admin-users.use-case';
import { LoginAdminUseCase } from './application/use-cases/login-admin.use-case';
import { LogoutAdminUseCase } from './application/use-cases/logout-admin.use-case';
import { RotateAdminPasswordUseCase } from './application/use-cases/rotate-admin-password.use-case';
import { AdminLoginController } from './infrastructure/http/admin-login.controller';
import { AdminUsersController } from './infrastructure/http/admin-users.controller';
import { NodeSessionTokens } from './infrastructure/crypto/node-session-tokens';
import { InMemoryAdminSessionRepository } from './infrastructure/persistence/in-memory/in-memory-admin-session.repository';
import { InMemoryAdminUserRepository } from './infrastructure/persistence/in-memory/in-memory-admin-user.repository';
import { AdminSessionController } from './admin-session.controller';

export const AUTH_CONTROLLERS = [
  AdminSessionController,
  AdminLoginController,
  AdminUsersController,
  AdminPasswordController,
];

export const AUTH_USE_CASES = [
  LoginAdminUseCase,
  LogoutAdminUseCase,
  AuthenticateAdminSessionUseCase,
  CreateAdminUserUseCase,
  ListAdminUsersUseCase,
  ChangeAdminUserRoleUseCase,
  DeactivateAdminUserUseCase,
  RotateAdminPasswordUseCase,
  RequestPasswordResetUseCase,
  ResetAdminPasswordUseCase,
];

/**
 * A cheap stand-in for scrypt (spec 48). The production hasher spends 16 MB and
 * tens of milliseconds per hash; the HTTP suites log in many times per test, and
 * under the load of the whole run a test or a hook passed the 5 s jest timeout
 * now and then. The real scrypt is tested in `scrypt-password-hasher.spec.ts`.
 */
export const testPasswordHasher: PasswordHasher = {
  hash: (plain) => Promise.resolve(`test-hash:${plain}`),
  verify: (plain, hash) => Promise.resolve(hash === `test-hash:${plain}`),
};

/** Binds every auth port to the in-memory adapters (the swap proof). */
export function inMemoryAuthProviders(
  users: InMemoryAdminUserRepository,
  sessions: InMemoryAdminSessionRepository,
  clock: Clock,
  reset: {
    resets?: InMemoryPasswordResetRepository;
    mailer?: PasswordResetMailer;
  } = {},
): Provider[] {
  const resets = reset.resets ?? new InMemoryPasswordResetRepository();
  return [
    { provide: ADMIN_USER_READER, useValue: users },
    { provide: ADMIN_USER_WRITER, useValue: users },
    { provide: ADMIN_SESSION_READER, useValue: sessions },
    { provide: ADMIN_SESSION_WRITER, useValue: sessions },
    { provide: PASSWORD_HASHER, useValue: testPasswordHasher },
    { provide: SESSION_TOKENS, useClass: NodeSessionTokens },
    { provide: CLOCK, useValue: clock },
    {
      provide: ADMIN_LOGIN_EMAIL_LIMITER,
      useValue: new SlidingWindowRateLimiter(clock, ADMIN_LOGIN_EMAIL_LIMIT),
    },
    {
      provide: ADMIN_LOGIN_IP_LIMITER,
      useValue: new SlidingWindowRateLimiter(clock, ADMIN_LOGIN_IP_LIMIT),
    },
    // The links to change a password (spec 42).
    { provide: PASSWORD_RESET_ISSUER, useValue: resets },
    { provide: PASSWORD_RESET_REDEEMER, useValue: resets },
    {
      provide: PASSWORD_RESET_MAILER,
      useValue: reset.mailer ?? new RecordingPasswordResetMailer(),
    },
    {
      provide: PASSWORD_FORGOT_LIMITER,
      useValue: new SlidingWindowRateLimiter(clock, PASSWORD_FORGOT_LIMIT),
    },
    ...AUTH_USE_CASES,
  ];
}
