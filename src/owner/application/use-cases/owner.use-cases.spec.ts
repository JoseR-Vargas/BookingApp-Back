import { PasswordHasher } from '../../../auth/application/ports/password-hasher.port';
import { NodeSessionTokens } from '../../../auth/infrastructure/crypto/node-session-tokens';
import { SESSION_TTL_MS } from '../../../auth/domain/admin-user.rules';
import { Clock } from '../../../shared/application/clock.port';
import { Result } from '../../../shared/domain/result';
import {
  InMemoryOwnerSessionRepository,
  InMemoryOwnerUserRepository,
} from '../../infrastructure/persistence/in-memory/in-memory-owner.repositories';
import { AuthenticateOwnerSessionUseCase } from './authenticate-owner-session.use-case';
import { CreateOwnerUseCase } from './create-owner.use-case';
import { LoginOwnerUseCase } from './login-owner.use-case';
import { LogoutOwnerUseCase } from './logout-owner.use-case';

class FakeHasher implements PasswordHasher {
  verifyCalls = 0;
  hash(plain: string): Promise<string> {
    return Promise.resolve(`fake:${plain}`);
  }
  verify(plain: string, hash: string | null): Promise<boolean> {
    this.verifyCalls++;
    return Promise.resolve(hash === `fake:${plain}`);
  }
}

const valueOf = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`expected Ok: ${result.error.message}`);
  return result.value;
};
const errorOf = (result: Result<unknown>) => {
  if (result.ok) throw new Error('expected Err');
  return result.error;
};

describe('owner accounts use cases (spec 27)', () => {
  let now: Date;
  const clock: Clock = { now: () => now };
  const tokens = new NodeSessionTokens();
  let users: InMemoryOwnerUserRepository;
  let sessions: InMemoryOwnerSessionRepository;
  let hasher: FakeHasher;
  let create: CreateOwnerUseCase;
  let login: LoginOwnerUseCase;
  let logout: LogoutOwnerUseCase;
  let authenticate: AuthenticateOwnerSessionUseCase;
  const PASSWORD = 'a-long-owner-password';

  beforeEach(() => {
    now = new Date('2026-11-28T10:00:00.000Z');
    users = new InMemoryOwnerUserRepository();
    sessions = new InMemoryOwnerSessionRepository();
    hasher = new FakeHasher();
    create = new CreateOwnerUseCase(users, hasher, clock);
    login = new LoginOwnerUseCase(users, sessions, hasher, tokens, clock);
    logout = new LogoutOwnerUseCase(sessions, tokens);
    authenticate = new AuthenticateOwnerSessionUseCase(
      sessions,
      users,
      tokens,
      clock,
    );
  });

  describe('create', () => {
    it('stores the email in lowercase and the password hashed', async () => {
      const owner = valueOf(
        await create.execute({
          email: ' Dueno@Example.com ',
          password: PASSWORD,
        }),
      );
      expect(owner.email).toBe('dueno@example.com');
      const stored = await users.findCredentialsByEmail('dueno@example.com');
      expect(stored?.passwordHash).toBe(`fake:${PASSWORD}`);
      expect(stored?.passwordHash).not.toBe(PASSWORD);
    });

    it('rejects an email already taken', async () => {
      valueOf(
        await create.execute({ email: 'a@example.com', password: PASSWORD }),
      );
      const error = errorOf(
        await create.execute({ email: 'A@example.com', password: PASSWORD }),
      );
      expect(error.kind).toBe('conflict');
    });

    it('rejects a bad email and a short password', async () => {
      expect(
        errorOf(await create.execute({ email: 'nope', password: PASSWORD }))
          .kind,
      ).toBe('validation');
      expect(
        errorOf(
          await create.execute({ email: 'a@example.com', password: 'short' }),
        ).kind,
      ).toBe('validation');
    });
  });

  describe('login', () => {
    beforeEach(async () => {
      valueOf(
        await create.execute({ email: 'a@example.com', password: PASSWORD }),
      );
    });

    it('opens a session that lasts 7 days and stores only the token hash', async () => {
      const outcome = valueOf(
        await login.execute({ email: 'A@example.com', password: PASSWORD }),
      );
      expect(outcome.expiresAt.getTime()).toBe(now.getTime() + SESSION_TTL_MS);
      expect(sessions.rows).toHaveLength(1);
      expect(sessions.rows[0].tokenHash).toBe(tokens.hash(outcome.token));
      expect(sessions.rows[0].tokenHash).not.toBe(outcome.token);
    });

    it.each([
      [
        'wrong password',
        { email: 'a@example.com', password: 'wrong-password-1' },
      ],
      ['unknown email', { email: 'x@example.com', password: PASSWORD }],
      ['malformed input', { email: 42, password: null }],
    ])(
      'answers the same error for %s and still does the password work',
      async (_name, input) => {
        const before = hasher.verifyCalls;
        const error = errorOf(await login.execute(input));
        expect(error.message).toBe('Correo o contraseña incorrectos');
        expect(hasher.verifyCalls).toBe(before + 1);
        expect(sessions.rows).toHaveLength(0);
      },
    );
  });

  describe('session', () => {
    it('identifies the owner by the token, and refuses it after logout', async () => {
      valueOf(
        await create.execute({ email: 'a@example.com', password: PASSWORD }),
      );
      const { token } = valueOf(
        await login.execute({ email: 'a@example.com', password: PASSWORD }),
      );
      expect(valueOf(await authenticate.execute(token)).email).toBe(
        'a@example.com',
      );
      await logout.execute(token);
      expect(errorOf(await authenticate.execute(token)).message).toBe(
        'La sesión no es válida o venció.',
      );
    });

    it('refuses an expired session, a missing token and an unknown token', async () => {
      valueOf(
        await create.execute({ email: 'a@example.com', password: PASSWORD }),
      );
      const { token } = valueOf(
        await login.execute({ email: 'a@example.com', password: PASSWORD }),
      );
      now = new Date(now.getTime() + SESSION_TTL_MS + 1);
      expect(errorOf(await authenticate.execute(token)).kind).toBe('forbidden');
      expect(errorOf(await authenticate.execute(undefined)).kind).toBe(
        'forbidden',
      );
      expect(errorOf(await authenticate.execute('nope')).kind).toBe(
        'forbidden',
      );
    });
  });
});
