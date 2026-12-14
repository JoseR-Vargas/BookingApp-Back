/**
 * Test-only: how a test enters the admin routes since the shared admin key is
 * gone (spec 41). It creates an account of a business with the application's
 * own `CreateAdminUserUseCase` and opens its session with `LoginAdminUseCase`,
 * so the hashing, the session and the cookie are the real ones.
 */
import { INestApplicationContext, Provider } from '@nestjs/common';
import { Clock } from '../shared/application/clock.port';
import { tenantScopeStorage } from '../shared/infrastructure/tenancy/tenant-scope.storage';
import { TenantService } from '../tenancy/application/tenant.service';
import { CreateAdminUserUseCase } from './application/use-cases/create-admin-user.use-case';
import { LoginAdminUseCase } from './application/use-cases/login-admin.use-case';
import { inMemoryAuthProviders } from './auth-http.testing';
import { AdminRole } from './domain/admin-user';
import { SESSION_COOKIE } from './infrastructure/http/session-cookie';
import { InMemoryAdminSessionRepository } from './infrastructure/persistence/in-memory/in-memory-admin-session.repository';
import { InMemoryAdminUserRepository } from './infrastructure/persistence/in-memory/in-memory-admin-user.repository';

/** The business an account belongs to: its slug (resolved) or its scope. */
export type TestBusiness = string | { tenantId: string; slug: string };

export interface TestAccount {
  email?: string;
  name?: string;
  password?: string;
  role?: AdminRole;
}

export const TEST_ADMIN_PASSWORD = 'a-long-test-password';

let created = 0;

/**
 * The providers the admin guard needs in a module tested without a database:
 * the auth use cases over in-memory repositories. Put them BEFORE the
 * providers of the test, so a `CLOCK` of the test wins.
 */
export function adminAuthTestProviders(
  clock: Clock = { now: () => new Date() },
): Provider[] {
  return inMemoryAuthProviders(
    new InMemoryAdminUserRepository(),
    new InMemoryAdminSessionRepository(),
    clock,
  );
}

async function scopeOf(
  app: INestApplicationContext,
  business: TestBusiness,
): Promise<{ tenantId: string; slug: string }> {
  if (typeof business !== 'string') return business;
  const resolved = await app
    .get(TenantService, { strict: false })
    .resolve(business);
  if (!resolved.ok) throw new Error(resolved.error.message);
  return { tenantId: resolved.value.id, slug: resolved.value.slug };
}

/**
 * Creates an account (an owner unless said otherwise) and answers the
 * `Cookie` header of its session. Without a business it runs outside any
 * scope: the in-memory repositories then use their default partition, like a
 * request of a test app without the tenant middleware.
 */
export async function adminSessionCookie(
  app: INestApplicationContext,
  business?: TestBusiness,
  account: TestAccount = {},
): Promise<string> {
  const email = account.email ?? `owner-${++created}@example.com`;
  const password = account.password ?? TEST_ADMIN_PASSWORD;
  const open = async (): Promise<string> => {
    const user = await app
      .get(CreateAdminUserUseCase, { strict: false })
      .execute({
        email,
        name: account.name ?? 'Owner',
        password,
        role: account.role ?? 'owner',
      });
    if (!user.ok) throw new Error(user.error.message);
    const session = await app
      .get(LoginAdminUseCase, { strict: false })
      .execute({ email, password });
    if (!session.ok) throw new Error(session.error.message);
    return `${SESSION_COOKIE}=${session.value.token}`;
  };
  if (business === undefined) return open();
  const scope = await scopeOf(app, business);
  return tenantScopeStorage.run(scope, open);
}
