import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import {
  RateLimiter,
  RefundableRateLimiter,
} from '../shared/application/rate-limiter.port';
import { DomainErrorFilter } from '../shared/infrastructure/http/domain-error.filter';
import { SlidingWindowRateLimiter } from '../shared/infrastructure/rate-limit/sliding-window-rate-limiter';
import { tenantScopeStorage } from '../shared/infrastructure/tenancy/tenant-scope.storage';
import {
  ADMIN_LOGIN_EMAIL_LIMIT,
  ADMIN_LOGIN_EMAIL_LIMITER,
  ADMIN_LOGIN_IP_LIMIT,
  ADMIN_LOGIN_IP_LIMITER,
} from './application/ports/admin-login-limiter.port';
import { CreateAdminUserUseCase } from './application/use-cases/create-admin-user.use-case';
import { LoginAdminUseCase } from './application/use-cases/login-admin.use-case';
import { AUTH_CONTROLLERS, inMemoryAuthProviders } from './auth-http.testing';
import { InMemoryAdminSessionRepository } from './infrastructure/persistence/in-memory/in-memory-admin-session.repository';
import { InMemoryAdminUserRepository } from './infrastructure/persistence/in-memory/in-memory-admin-user.repository';

const PASSWORD = 'a-long-password';
const TOO_MANY = 'Demasiados intentos. Probá de nuevo en unos minutos.';
const WINDOW_SECONDS = 15 * 60;

/** `POST /api/admin/session`: 5 failed attempts per email every 15 minutes (spec 41, S4). */
describe('admin login attempts per email', () => {
  let app: NestExpressApplication;
  let now: number;
  let limiter: RefundableRateLimiter;
  let ipLimiter: RateLimiter;
  const clock = { now: () => new Date(now) };

  const server = () => request(app.getHttpServer());
  const login = (email: string, password: string) =>
    server().post('/api/admin/session').send({ email, password });

  beforeEach(async () => {
    now = Date.parse('2026-12-14T10:00:00Z');
    limiter = new SlidingWindowRateLimiter(clock, ADMIN_LOGIN_EMAIL_LIMIT);
    ipLimiter = new SlidingWindowRateLimiter(clock, ADMIN_LOGIN_IP_LIMIT);
    const moduleRef = await Test.createTestingModule({
      controllers: AUTH_CONTROLLERS,
      providers: [
        ...inMemoryAuthProviders(
          new InMemoryAdminUserRepository(),
          new InMemoryAdminSessionRepository(),
          clock,
        ),
        {
          provide: ADMIN_LOGIN_EMAIL_LIMITER,
          useValue: {
            tryConsume: (key: string) => limiter.tryConsume(key),
            retryAfter: (key: string) => limiter.retryAfter(key),
            refund: (key: string) => limiter.refund(key),
          },
        },
        {
          provide: ADMIN_LOGIN_IP_LIMITER,
          useValue: {
            tryConsume: (key: string) => ipLimiter.tryConsume(key),
            retryAfter: (key: string) => ipLimiter.retryAfter(key),
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    // As in main.ts: behind the Vercel proxy the client address is the last X-Forwarded-For entry.
    app.set('trust proxy', 1);
    app.use((_req: Request, _res: Response, next: NextFunction) =>
      tenantScopeStorage.run({ tenantId: 'biz-a', slug: 'biz-a' }, next),
    );
    app.useGlobalFilters(new DomainErrorFilter());
    app.setGlobalPrefix('api');
    await app.init();
    const created = await tenantScopeStorage.run(
      { tenantId: 'biz-a', slug: 'biz-a' },
      () =>
        app.get(CreateAdminUserUseCase).execute({
          email: 'ana@example.com',
          name: 'Ana',
          password: PASSWORD,
          role: 'owner',
        }),
    );
    if (!created.ok) throw new Error(created.error.message);
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  const expectTooMany = (res: request.Response) => {
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBe(String(WINDOW_SECONDS));
    expect(res.body).toEqual({ statusCode: 429, message: TOO_MANY });
    expect(res.headers['set-cookie']).toBeUndefined();
  };

  it('answers 401 to the first 5 wrong passwords and 429 with Retry-After to the 6th', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await login('ana@example.com', 'wrong-password');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Correo o contraseña incorrectos',
        error: 'Unauthorized',
      });
    }
    expectTooMany(await login('ana@example.com', 'wrong-password'));
  });

  it('refuses before checking the password: the right password is refused too while locked', async () => {
    const verify = jest.spyOn(LoginAdminUseCase.prototype, 'execute');
    for (let i = 0; i < 5; i++)
      await login('ana@example.com', 'wrong-password').expect(401);
    expect(verify).toHaveBeenCalledTimes(5);
    expectTooMany(await login('ana@example.com', PASSWORD));
    expect(verify).toHaveBeenCalledTimes(5);
  });

  it('counts mixed case and spaces as the same email', async () => {
    const spellings = [
      'ana@example.com',
      'ANA@example.com',
      '  ana@example.com',
      'Ana@Example.COM  ',
      ' ana@EXAMPLE.com ',
    ];
    for (const email of spellings)
      await login(email, 'wrong-password').expect(401);
    expectTooMany(await login('ana@example.com', PASSWORD));
  });

  it('counts a no-break-space variant as the same email, and a zero-width variant never opens a session (spec 41, verify probe)', async () => {
    for (let i = 0; i < 5; i++)
      await login('ana@example.com', 'wrong-password').expect(401);
    expectTooMany(await login('ana@example.com\u00a0', 'wrong-password'));
    const zeroWidth = await login('\u200bana@example.com', PASSWORD);
    expect(zeroWidth.status).not.toBe(200);
    expect(zeroWidth.headers['set-cookie']).toBeUndefined();
  });

  it('gives an unknown email exactly the same 429', async () => {
    for (let i = 0; i < 5; i++)
      await login('nobody@example.com', 'wrong-password').expect(401);
    expectTooMany(await login('nobody@example.com', 'wrong-password'));
  });

  it('keeps the emails apart', async () => {
    for (let i = 0; i < 5; i++)
      await login('nobody@example.com', 'wrong-password').expect(401);
    await login('ana@example.com', PASSWORD).expect(200);
  });

  it('lets at most 5 of 20 concurrent wrong passwords reach the password check (spec 41, verify probe)', async () => {
    // One listening server: supertest would otherwise open an ephemeral one per request, and 20 at once
    // reset connections (ECONNRESET) on a loaded machine.
    await app.listen(0);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () =>
        login('ana@example.com', 'wrong-password'),
      ),
    );
    const statuses = answers.map((res) => res.status);
    expect(
      statuses.filter((status) => status === 401).length,
    ).toBeLessThanOrEqual(5);
    expect(
      statuses.filter((status) => status === 429).length,
    ).toBeGreaterThanOrEqual(15);
    expect(statuses.every((status) => status === 401 || status === 429)).toBe(
      true,
    );
  });

  it('logs in even when the reserved attempt cannot be given back (MongoDB down after the check)', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const working = limiter;
    limiter = {
      tryConsume: (key) => working.tryConsume(key),
      retryAfter: (key) => working.retryAfter(key),
      refund: () => Promise.reject(new Error('mongo is down')),
    };
    await login('ana@example.com', PASSWORD).expect(200);
  });

  it('does not count successful logins', async () => {
    for (let i = 0; i < 8; i++)
      await login('ana@example.com', PASSWORD).expect(200);
    for (let i = 0; i < 4; i++)
      await login('ana@example.com', 'wrong-password').expect(401);
    await login('ana@example.com', PASSWORD).expect(200);
  });

  it('lets the email try again once the window is over', async () => {
    for (let i = 0; i < 5; i++)
      await login('ana@example.com', 'wrong-password').expect(401);
    await login('ana@example.com', PASSWORD).expect(429);
    now += WINDOW_SECONDS * 1000;
    await login('ana@example.com', PASSWORD).expect(200);
  });

  it('answers 503 and does not log in when the attempts cannot be counted (MongoDB down)', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    limiter = {
      tryConsume: () => Promise.reject(new Error('mongo is down')),
      retryAfter: () => Promise.reject(new Error('mongo is down')),
      refund: () => Promise.reject(new Error('mongo is down')),
    };
    const res = await login('ana@example.com', PASSWORD);
    expect(res.status).toBe(503);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('answers 503 when the attempt cannot be reserved, even if the wait could be read', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    limiter = {
      tryConsume: () => Promise.reject(new Error('mongo is down')),
      retryAfter: () => Promise.resolve(0),
      refund: () => Promise.resolve(),
    };
    await login('ana@example.com', 'wrong-password').expect(503);
  });

  /** 20 attempts per IP every 15 minutes, successful or not (spec 41, S4 per-IP part). */
  describe('per IP', () => {
    const IP_A = '203.0.113.10';
    const IP_B = '203.0.113.20';
    const loginFrom = (ip: string, email: string, password: string) =>
      server()
        .post('/api/admin/session')
        .set('X-Forwarded-For', ip)
        .send({ email, password });
    // Different emails, so the per-email limit (5 failures) never answers first.
    const emailOf = (i: number) => `user${i}@example.com`;

    it('answers the 21st attempt of an IP with 429 and Retry-After, whatever the emails', async () => {
      for (let i = 0; i < 20; i++)
        await loginFrom(IP_A, emailOf(i), 'wrong-password').expect(401);
      expectTooMany(await loginFrom(IP_A, 'ana@example.com', PASSWORD));
    });

    it('counts the successful logins too, and a success does not clear the count', async () => {
      for (let i = 0; i < 19; i++)
        await loginFrom(IP_A, 'ana@example.com', PASSWORD).expect(200);
      await loginFrom(IP_A, emailOf(1), 'wrong-password').expect(401);
      expectTooMany(await loginFrom(IP_A, 'ana@example.com', PASSWORD));
    });

    it('refuses before checking the password and without counting a failure for the email', async () => {
      for (let i = 0; i < 20; i++)
        await loginFrom(IP_A, emailOf(i), 'wrong-password').expect(401);
      const verify = jest.spyOn(LoginAdminUseCase.prototype, 'execute');
      for (let i = 0; i < 6; i++)
        await loginFrom(IP_A, 'ana@example.com', 'wrong-password').expect(429);
      expect(verify).not.toHaveBeenCalled();
      await loginFrom(IP_B, 'ana@example.com', PASSWORD).expect(200);
    });

    it('keeps the IPs apart', async () => {
      for (let i = 0; i < 20; i++)
        await loginFrom(IP_A, emailOf(i), 'wrong-password').expect(401);
      await loginFrom(IP_B, 'ana@example.com', PASSWORD).expect(200);
    });

    it('lets the IP try again once the window is over', async () => {
      for (let i = 0; i < 20; i++)
        await loginFrom(IP_A, emailOf(i), 'wrong-password').expect(401);
      await loginFrom(IP_A, 'ana@example.com', PASSWORD).expect(429);
      now += WINDOW_SECONDS * 1000;
      await loginFrom(IP_A, 'ana@example.com', PASSWORD).expect(200);
    });

    it('answers 503 and does not log in when the IP attempts cannot be counted (MongoDB down)', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      ipLimiter = {
        tryConsume: () => Promise.reject(new Error('mongo is down')),
        retryAfter: () => Promise.reject(new Error('mongo is down')),
      };
      const res = await loginFrom(IP_A, 'ana@example.com', PASSWORD);
      expect(res.status).toBe(503);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    // Probes of the independent verification (spec 41, S2 and S4 per IP).
    it('lets at most 20 of 30 concurrent logins from one IP reach the password check', async () => {
      // One listening server, as in the per-email concurrency test.
      await app.listen(0);
      const verify = jest.spyOn(LoginAdminUseCase.prototype, 'execute');
      const answers = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          loginFrom(IP_A, emailOf(i), 'wrong-password'),
        ),
      );
      expect(verify.mock.calls.length).toBeLessThanOrEqual(20);
      expect(answers.filter((res) => res.status === 429)).toHaveLength(10);
      expect(answers.filter((res) => res.status === 401)).toHaveLength(20);
    });

    it('keys on the last X-Forwarded-For entry: a spoofed first entry does not reset the count', async () => {
      for (let i = 0; i < 20; i++)
        await loginFrom(
          `10.0.0.${i}, ${IP_A}`,
          emailOf(i),
          'wrong-password',
        ).expect(401);
      expectTooMany(
        await loginFrom(`9.9.9.9, ${IP_A}`, 'ana@example.com', PASSWORD),
      );
    });

    it('answers the same 429 to an existing and an unknown email once the IP is spent', async () => {
      for (let i = 0; i < 20; i++)
        await loginFrom(IP_A, emailOf(i), 'wrong-password').expect(401);
      const known = await loginFrom(IP_A, 'ana@example.com', PASSWORD);
      const unknown = await loginFrom(IP_A, 'nobody@example.com', 'whatever');
      expectTooMany(known);
      expectTooMany(unknown);
      expect(known.body).toEqual(unknown.body);
    });

    it('counts malformed bodies against the IP', async () => {
      for (let i = 0; i < 20; i++) {
        const res = await server()
          .post('/api/admin/session')
          .set('X-Forwarded-For', IP_A)
          .send({});
        expect(res.status).not.toBe(429);
      }
      expectTooMany(await loginFrom(IP_A, 'ana@example.com', PASSWORD));
    });

    it('does not count an IP-refused attempt against the email', async () => {
      for (let i = 0; i < 20; i++)
        await loginFrom(IP_A, emailOf(i), 'wrong-password').expect(401);
      for (let i = 0; i < 10; i++)
        await loginFrom(IP_A, 'ana@example.com', 'wrong-password').expect(429);
      // 4 wrong passwords from another IP: the email still has room for the right one.
      for (let i = 0; i < 4; i++)
        await loginFrom(IP_B, 'ana@example.com', 'wrong-password').expect(401);
      await loginFrom(IP_B, 'ana@example.com', PASSWORD).expect(200);
    });

    it('answers 503 when the wait of a refused IP cannot be read', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      ipLimiter = {
        tryConsume: () => Promise.resolve(false),
        retryAfter: () => Promise.reject(new Error('mongo is down')),
      };
      const res = await loginFrom(IP_A, 'ana@example.com', PASSWORD);
      expect(res.status).toBe(503);
      expect(res.headers['set-cookie']).toBeUndefined();
    });
  });
});
