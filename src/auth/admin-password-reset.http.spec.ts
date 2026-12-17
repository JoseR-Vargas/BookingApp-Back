import { createHash } from 'node:crypto';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import { RateLimiter } from '../shared/application/rate-limiter.port';
import { DomainErrorFilter } from '../shared/infrastructure/http/domain-error.filter';
import { SlidingWindowRateLimiter } from '../shared/infrastructure/rate-limit/sliding-window-rate-limiter';
import { tenantScopeStorage } from '../shared/infrastructure/tenancy/tenant-scope.storage';
import {
  PASSWORD_FORGOT_LIMIT,
  PASSWORD_FORGOT_LIMITER,
} from './application/ports/password-forgot-limiter.port';
import { CreateAdminUserUseCase } from './application/use-cases/create-admin-user.use-case';
import { DeactivateAdminUserUseCase } from './application/use-cases/deactivate-admin-user.use-case';
import { AUTH_CONTROLLERS, inMemoryAuthProviders } from './auth-http.testing';
import { InMemoryAdminSessionRepository } from './infrastructure/persistence/in-memory/in-memory-admin-session.repository';
import { InMemoryAdminUserRepository } from './infrastructure/persistence/in-memory/in-memory-admin-user.repository';
import { InMemoryPasswordResetRepository } from './infrastructure/persistence/in-memory/in-memory-password-reset.repository';
import { RecordingPasswordResetMailer } from './password-reset.testing';

const PASSWORD = 'the-old-password';
const NEW_PASSWORD = 'the-new-password';
const ACCEPTED = {
  message:
    'Si el email tiene una cuenta, te enviamos un enlace para cambiar la contraseña.',
};
const INVALID_LINK = 'El enlace no es válido o ya venció. Pedí uno nuevo.';
const TOO_MANY = 'Demasiados intentos. Probá de nuevo en unos minutos.';
const DONE = { message: 'Listo. Ya podés entrar con tu contraseña nueva.' };

/** `POST /api/admin/password/forgot` and `/reset` (spec 42, S4), over in-memory adapters. */
describe('admin password reset', () => {
  let app: INestApplication;
  let now: number;
  let resets: InMemoryPasswordResetRepository;
  let mailer: RecordingPasswordResetMailer;
  let limiter: RateLimiter;
  let staffId: string;
  const clock = { now: () => new Date(now) };

  const http = () => request(app.getHttpServer());
  const forgot = (email: unknown, tenant = 'biz-a') =>
    http()
      .post('/api/admin/password/forgot')
      .set('X-Tenant', tenant)
      .send({ email });
  const reset = (token: unknown, password: unknown, tenant = 'biz-a') =>
    http()
      .post('/api/admin/password/reset')
      .set('X-Tenant', tenant)
      .send({ token, password });
  const login = (email: string, password: string, tenant = 'biz-a') =>
    http()
      .post('/api/admin/session')
      .set('X-Tenant', tenant)
      .send({ email, password });
  const lastToken = () => mailer.sent[mailer.sent.length - 1].token;
  const inBusiness = <T>(tenant: string, fn: () => Promise<T>) =>
    tenantScopeStorage.run({ tenantId: tenant, slug: tenant }, fn);

  beforeEach(async () => {
    now = Date.parse('2026-12-15T10:00:00Z');
    resets = new InMemoryPasswordResetRepository();
    mailer = new RecordingPasswordResetMailer();
    limiter = new SlidingWindowRateLimiter(clock, PASSWORD_FORGOT_LIMIT);
    const moduleRef = await Test.createTestingModule({
      controllers: AUTH_CONTROLLERS,
      providers: [
        ...inMemoryAuthProviders(
          new InMemoryAdminUserRepository(),
          new InMemoryAdminSessionRepository(),
          clock,
          { resets, mailer },
        ),
        {
          provide: PASSWORD_FORGOT_LIMITER,
          useValue: {
            tryConsume: (key: string) => limiter.tryConsume(key),
            retryAfter: (key: string) => limiter.retryAfter(key),
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    // Like the tenant middleware: the business of the request comes from `X-Tenant`.
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const tenant = String(req.headers['x-tenant'] ?? 'biz-a');
      tenantScopeStorage.run({ tenantId: tenant, slug: tenant }, next);
    });
    app.useGlobalFilters(new DomainErrorFilter());
    app.setGlobalPrefix('api');
    await app.init();
    const create = app.get(CreateAdminUserUseCase);
    for (const [tenant, email, role] of [
      ['biz-a', 'ana@example.com', 'owner'],
      ['biz-a', 'sam@example.com', 'staff'],
      ['biz-b', 'bea@example.com', 'owner'],
    ] as const) {
      const created = await inBusiness(tenant, () =>
        create.execute({ email, name: 'Name', password: PASSWORD, role }),
      );
      if (!created.ok) throw new Error(created.error.message);
      if (email === 'sam@example.com') staffId = created.value.id;
    }
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  describe('POST /api/admin/password/forgot', () => {
    it('answers the same 202 for an account, no account and an inactive account', async () => {
      const deactivated = await inBusiness('biz-a', () =>
        app.get(DeactivateAdminUserUseCase).execute(staffId),
      );
      expect(deactivated.ok).toBe(true);

      const bodies: unknown[] = [];
      for (const email of [
        'ana@example.com',
        'nobody@example.com',
        'sam@example.com',
      ]) {
        const res = await forgot(email);
        expect(res.status).toBe(202);
        bodies.push(res.body);
      }
      expect(bodies).toEqual([ACCEPTED, ACCEPTED, ACCEPTED]);
      expect(mailer.sent.map((m) => m.to)).toEqual(['ana@example.com']);
    });

    it('mails the token of an active account, normalized, and stores only its SHA-256', async () => {
      await forgot('  ANA@example.com ').expect(202);

      expect(mailer.sent).toHaveLength(1);
      const token = lastToken();
      expect(token).toMatch(/^[\w-]{43}$/);
      const stored = await inBusiness('biz-a', () => resets.all());
      expect(stored).toHaveLength(1);
      expect(stored[0].tokenHash).toBe(
        createHash('sha256').update(token).digest('hex'),
      );
      expect(JSON.stringify(stored)).not.toContain(token);
      expect(stored[0].expiresAt.getTime() - now).toBe(30 * 60_000);
      expect(stored[0].usedAt).toBeNull();
    });

    it('answers 429 with Retry-After to the 4th request of an email in an hour, and mails nothing more', async () => {
      for (let i = 0; i < 3; i++) await forgot('ana@example.com').expect(202);
      const fourth = await forgot('Ana@Example.com');
      expect(fourth.status).toBe(429);
      expect(fourth.headers['retry-after']).toBe(String(60 * 60));
      expect(fourth.body).toEqual({ statusCode: 429, message: TOO_MANY });
      expect(mailer.sent).toHaveLength(3);
      // Another email is counted apart, and the hour passes.
      await forgot('bob@example.com').expect(202);
      now += 60 * 60_000;
      await forgot('ana@example.com').expect(202);
    });

    it('fails closed with 503 when the requests cannot be counted', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      limiter = {
        tryConsume: () => Promise.reject(new Error('mongo is down')),
        retryAfter: () => Promise.reject(new Error('mongo is down')),
      };
      await forgot('ana@example.com').expect(503);
      expect(mailer.sent).toHaveLength(0);
    });

    it.each([
      ['{"$gt": ""}', { $gt: '' }],
      ['a number', 5],
      ['an email over 254 characters', `${'a'.repeat(243)}@example.com`],
      ['no email', undefined],
    ])('answers 400 Datos inválidos for %s', async (_name, email) => {
      const res = await forgot(email);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        statusCode: 400,
        message: 'Datos inválidos.',
        fields: ['email'],
      });
      expect(mailer.sent).toHaveLength(0);
    });
  });

  describe('POST /api/admin/password/reset', () => {
    it('changes the password, closes every session of the account and opens none', async () => {
      const first = (await login('ana@example.com', PASSWORD).expect(200))
        .headers['set-cookie'] as unknown as string[];
      const second = (await login('ana@example.com', PASSWORD).expect(200))
        .headers['set-cookie'] as unknown as string[];
      await forgot('ana@example.com').expect(202);

      const res = await reset(lastToken(), NEW_PASSWORD);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(DONE);
      expect(res.headers['set-cookie']).toBeUndefined();
      for (const cookie of [first, second]) {
        await http()
          .get('/api/admin/session')
          .set('X-Tenant', 'biz-a')
          .set('Cookie', cookie[0].split(';')[0])
          .expect(401);
      }
      await login('ana@example.com', PASSWORD).expect(401);
      await login('ana@example.com', NEW_PASSWORD).expect(200);
    });

    it('serves a token only once', async () => {
      await forgot('ana@example.com').expect(202);
      const token = lastToken();
      await reset(token, NEW_PASSWORD).expect(200);

      const again = await reset(token, 'a-third-password');
      expect(again.status).toBe(400);
      expect(again.body).toMatchObject({ message: INVALID_LINK });
      await login('ana@example.com', NEW_PASSWORD).expect(200);
    });

    it('lets only one of two concurrent resets with the same token succeed (spec 42 probe)', async () => {
      await forgot('ana@example.com').expect(202);
      const token = lastToken();
      await app.listen(0); // one listening server: concurrent supertest calls otherwise reset connections
      const statuses = (
        await Promise.all([
          reset(token, NEW_PASSWORD),
          reset(token, 'a-third-password'),
        ])
      )
        .map((res) => res.status)
        .sort();
      expect(statuses).toEqual([200, 400]);
    });

    it('invalidates the earlier links of the account when a new one is asked for', async () => {
      await forgot('ana@example.com').expect(202);
      const old = lastToken();
      await forgot('ana@example.com').expect(202);
      const fresh = lastToken();

      const res = await reset(old, NEW_PASSWORD);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ message: INVALID_LINK });
      await reset(fresh, NEW_PASSWORD).expect(200);
    });

    it('stops serving a token after 30 minutes', async () => {
      await forgot('ana@example.com').expect(202);
      const token = lastToken();
      now += 30 * 60_000;

      const res = await reset(token, NEW_PASSWORD);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ message: INVALID_LINK });
      await login('ana@example.com', PASSWORD).expect(200);
    });

    it('still serves it one second before the 30 minutes', async () => {
      await forgot('ana@example.com').expect(202);
      now += 30 * 60_000 - 1000;
      await reset(lastToken(), NEW_PASSWORD).expect(200);
    });

    it('answers 400 to a token of another business and changes nothing', async () => {
      await forgot('bea@example.com', 'biz-b').expect(202);

      const res = await reset(lastToken(), NEW_PASSWORD, 'biz-a');
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        statusCode: 400,
        message: INVALID_LINK,
        error: 'Bad Request',
      });
      await login('bea@example.com', PASSWORD, 'biz-b').expect(200);
      // The token is still good in its own business.
      await reset(lastToken(), NEW_PASSWORD, 'biz-b').expect(200);
    });

    it('answers 400 to an unknown token', async () => {
      const res = await reset('a'.repeat(43), NEW_PASSWORD);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ message: INVALID_LINK });
    });

    it('answers 400 to a password under 10 characters and changes nothing (the link still works)', async () => {
      await forgot('ana@example.com').expect(202);
      const token = lastToken();

      const res = await reset(token, 'corta');
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        message: 'La contraseña debe tener al menos 10 caracteres.',
      });
      await login('ana@example.com', PASSWORD).expect(200);
      await reset(token, NEW_PASSWORD).expect(200);
    });

    it.each([
      ['{"$gt": ""} as the token', { $gt: '' }, NEW_PASSWORD, ['token']],
      ['a password over 128 characters', 'x', 'p'.repeat(129), ['password']],
      ['an object as the password', 'x', { $ne: null }, ['password']],
      ['a token over 128 characters', 't'.repeat(129), NEW_PASSWORD, ['token']],
    ])(
      'answers 400 Datos inválidos for %s',
      async (_n, token, password, fields) => {
        const res = await reset(token, password);
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          statusCode: 400,
          message: 'Datos inválidos.',
          fields,
        });
      },
    );
  });
});
