import { Test } from '@nestjs/testing';
import {
  PASSWORD_HASHER,
  PasswordHasher,
} from './application/ports/password-hasher.port';
import { inMemoryAuthProviders } from './auth-http.testing';
import { ScryptPasswordHasher } from './infrastructure/crypto/scrypt-password-hasher';
import { InMemoryAdminSessionRepository } from './infrastructure/persistence/in-memory/in-memory-admin-session.repository';
import { InMemoryAdminUserRepository } from './infrastructure/persistence/in-memory/in-memory-admin-user.repository';

/**
 * The intermittent failure of spec 48: every HTTP suite that enters the admin
 * routes logs in through these providers, and they bound the production scrypt
 * (16 MB and tens of milliseconds per hash). A suite with 20 logins per test
 * took about a second per test alone and over 5 seconds when the whole run
 * loaded the machine, so a test or a hook hit the default jest timeout now and
 * then, and its requests kept going against the app of the next test. The real
 * scrypt is tested on its own (`scrypt-password-hasher.spec.ts`).
 */
describe('inMemoryAuthProviders (the HTTP test harness)', () => {
  let hasher: PasswordHasher;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: inMemoryAuthProviders(
        new InMemoryAdminUserRepository(),
        new InMemoryAdminSessionRepository(),
        { now: () => new Date() },
      ),
    }).compile();
    hasher = moduleRef.get<PasswordHasher>(PASSWORD_HASHER);
  });

  it('binds a cheap stand-in for scrypt, not the production hasher (spec 48)', () => {
    expect(hasher).not.toBeInstanceOf(ScryptPasswordHasher);
  });

  it('honors the hasher contract: the hash hides the password and only the same password matches', async () => {
    const hash = await hasher.hash('a-long-password');
    expect(hash).not.toBe('a-long-password');
    await expect(hasher.verify('a-long-password', hash)).resolves.toBe(true);
    await expect(hasher.verify('a-long-passwordX', hash)).resolves.toBe(false);
    await expect(hasher.verify('a-long-password', null)).resolves.toBe(false);
    await expect(hasher.verify('', hash)).resolves.toBe(false);
  });
});
