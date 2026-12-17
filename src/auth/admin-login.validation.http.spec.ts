import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import { DomainErrorFilter } from '../shared/infrastructure/http/domain-error.filter';
import { tenantScopeStorage } from '../shared/infrastructure/tenancy/tenant-scope.storage';
import { CreateAdminUserUseCase } from './application/use-cases/create-admin-user.use-case';
import { AUTH_CONTROLLERS, inMemoryAuthProviders } from './auth-http.testing';
import { InMemoryAdminSessionRepository } from './infrastructure/persistence/in-memory/in-memory-admin-session.repository';
import { InMemoryAdminUserRepository } from './infrastructure/persistence/in-memory/in-memory-admin-user.repository';

const PASSWORD = 'a-long-password';

/** `POST /api/admin/session` checks types and lengths before the login (spec 42, S3). */
describe('admin login input validation', () => {
  let app: INestApplication;
  const scope = { tenantId: 'biz-a', slug: 'biz-a' };

  const login = (body: unknown) =>
    request(app.getHttpServer())
      .post('/api/admin/session')
      .send(body as object);

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: AUTH_CONTROLLERS,
      providers: inMemoryAuthProviders(
        new InMemoryAdminUserRepository(),
        new InMemoryAdminSessionRepository(),
        { now: () => new Date() },
      ),
    }).compile();
    app = moduleRef.createNestApplication();
    app.use((_req: Request, _res: Response, next: NextFunction) =>
      tenantScopeStorage.run(scope, next),
    );
    app.useGlobalFilters(new DomainErrorFilter());
    app.setGlobalPrefix('api');
    await app.init();
    const created = await tenantScopeStorage.run(scope, () =>
      app.get(CreateAdminUserUseCase).execute({
        email: 'ana@example.com',
        name: 'Ana',
        password: PASSWORD,
        role: 'owner',
      }),
    );
    if (!created.ok) throw new Error(created.error.message);
  });

  afterEach(() => app.close());

  it.each([
    [
      '{"$gt": ""} as the email',
      { email: { $gt: '' }, password: PASSWORD },
      ['email'],
    ],
    [
      '{"$ne": null} as the password',
      { email: 'ana@example.com', password: { $ne: null } },
      ['password'],
    ],
    [
      'a password over 128 characters',
      { email: 'ana@example.com', password: 'p'.repeat(129) },
      ['password'],
    ],
    [
      'an email over 254 characters',
      { email: `${'a'.repeat(243)}@example.com`, password: PASSWORD },
      ['email'],
    ],
  ])(
    'answers 400 Datos inválidos for %s, without a cookie',
    async (_name, body, fields) => {
      const res = await login(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        statusCode: 400,
        message: 'Datos inválidos.',
        fields,
      });
      expect(res.headers['set-cookie']).toBeUndefined();
    },
  );

  it('does not count a refused body against the email: 5 wrong passwords still answer 401', async () => {
    for (let i = 0; i < 3; i++) {
      await login({
        email: 'ana@example.com',
        password: 'p'.repeat(129),
      }).expect(400);
    }
    for (let i = 0; i < 5; i++) {
      await login({
        email: 'ana@example.com',
        password: 'wrong-password',
      }).expect(401);
    }
  });

  it('drops unknown keys and logs in', async () => {
    await login({
      email: 'ana@example.com',
      password: PASSWORD,
      role: 'owner',
    }).expect(200);
  });
});
