// The owner session over HTTP with the in-memory adapters (spec 27).
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { PASSWORD_HASHER } from '../../../auth/application/ports/password-hasher.port';
import { SESSION_TOKENS } from '../../../auth/application/ports/session-tokens.port';
import { NodeSessionTokens } from '../../../auth/infrastructure/crypto/node-session-tokens';
import { ScryptPasswordHasher } from '../../../auth/infrastructure/crypto/scrypt-password-hasher';
import { configureApp } from '../../../main';
import { CLOCK } from '../../../shared/application/clock.port';
import { RateLimiter } from '../../../shared/application/rate-limiter.port';
import { SlidingWindowRateLimiter } from '../../../shared/infrastructure/rate-limit/sliding-window-rate-limiter';
import {
  OWNER_LOGIN_LIMITER,
  OWNER_SESSION_READER,
  OWNER_SESSION_WRITER,
} from '../../application/ports/owner-session.ports';
import {
  OWNER_USER_READER,
  OWNER_USER_WRITER,
} from '../../application/ports/owner-user.ports';
import { AuthenticateOwnerSessionUseCase } from '../../application/use-cases/authenticate-owner-session.use-case';
import { CreateOwnerUseCase } from '../../application/use-cases/create-owner.use-case';
import { LoginOwnerUseCase } from '../../application/use-cases/login-owner.use-case';
import { LogoutOwnerUseCase } from '../../application/use-cases/logout-owner.use-case';
import {
  InMemoryOwnerSessionRepository,
  InMemoryOwnerUserRepository,
} from '../persistence/in-memory/in-memory-owner.repositories';
import { OwnerSessionController } from './owner-session.controller';

const PASSWORD = 'a-long-owner-password';

describe('the owner session (spec 27)', () => {
  let app: NestExpressApplication;
  let create: CreateOwnerUseCase;
  const clock = { now: () => new Date() };
  let limiter: RateLimiter;

  beforeEach(async () => {
    limiter = new SlidingWindowRateLimiter(clock, {
      max: 5,
      windowMs: 60_000,
    });
    const users = new InMemoryOwnerUserRepository();
    const sessions = new InMemoryOwnerSessionRepository();
    const moduleRef = await Test.createTestingModule({
      controllers: [OwnerSessionController],
      providers: [
        { provide: OWNER_USER_READER, useValue: users },
        { provide: OWNER_USER_WRITER, useValue: users },
        { provide: OWNER_SESSION_READER, useValue: sessions },
        { provide: OWNER_SESSION_WRITER, useValue: sessions },
        { provide: PASSWORD_HASHER, useClass: ScryptPasswordHasher },
        { provide: SESSION_TOKENS, useClass: NodeSessionTokens },
        { provide: CLOCK, useValue: clock },
        {
          provide: OWNER_LOGIN_LIMITER,
          useValue: {
            tryConsume: (key: string) => limiter.tryConsume(key),
            retryAfter: (key: string) => limiter.retryAfter(key),
          },
        },
        LoginOwnerUseCase,
        LogoutOwnerUseCase,
        AuthenticateOwnerSessionUseCase,
        CreateOwnerUseCase,
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    create = moduleRef.get(CreateOwnerUseCase);
    await create.execute({ email: 'owner@example.com', password: PASSWORD });
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer() as never);
  const login = (password = PASSWORD) =>
    http()
      .post('/api/owner/session')
      .send({ email: 'owner@example.com', password });

  it('logs in with a HttpOnly, Lax cookie of its own', async () => {
    const res = await login().expect(200);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    expect(cookie).toContain('owner_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toContain('Secure');
    expect(res.body).toEqual({
      ok: true,
      owner: { id: expect.any(String), email: 'owner@example.com' },
    });
    expect(JSON.stringify(res.body)).not.toContain('assword');
  });

  it('marks the cookie Secure when the visitor arrived through HTTPS', async () => {
    const res = await login().set('x-forwarded-proto', 'https').expect(200);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    expect(cookie).toContain('Secure');
  });

  it('answers 401 with the same message for a wrong password', async () => {
    const res = await login('not-the-password').expect(401);
    expect((res.body as { message: string }).message).toBe(
      'Correo o contraseña incorrectos',
    );
  });

  it('knows the owner by the cookie, and 401 without it or with the cookie of a business', async () => {
    const res = await login().expect(200);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    await http().get('/api/owner/session').set('Cookie', cookie).expect(200);
    await http().get('/api/owner/session').expect(401);
    const asBusiness = cookie.replace('owner_session', 'admin_session');
    await http()
      .get('/api/owner/session')
      .set('Cookie', asBusiness)
      .expect(401);
  });

  it('ends the session on logout', async () => {
    const res = await login().expect(200);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    await http().delete('/api/owner/session').set('Cookie', cookie).expect(200);
    await http().get('/api/owner/session').set('Cookie', cookie).expect(401);
  });

  it('answers 429 after 5 attempts from the same IP', async () => {
    for (let i = 0; i < 5; i++) await login('wrong-password-1').expect(401);
    await login().expect(429);
  });

  it('answers 503 and does not log in when the attempts cannot be counted (MongoDB down)', async () => {
    limiter = {
      tryConsume: () => Promise.reject(new Error('mongo is down')),
      retryAfter: () => Promise.reject(new Error('mongo is down')),
    };
    const res = await login().expect(503);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((res.body as { message: string }).message).toBe(
      'No pudimos verificar el inicio de sesión. Probá de nuevo en unos minutos.',
    );
  });

  // Spec 42, S3: types and lengths are checked before the login; no cookie is issued.
  it.each([
    [
      '{"$gt": ""} as the email',
      { email: { $gt: '' }, password: PASSWORD },
      ['email'],
    ],
    [
      'a password over 128 characters',
      { email: 'owner@example.com', password: 'p'.repeat(129) },
      ['password'],
    ],
    [
      'an email over 254 characters',
      { email: `${'a'.repeat(243)}@example.com`, password: PASSWORD },
      ['email'],
    ],
  ])('answers 400 Datos inválidos for %s', async (_name, body, fields) => {
    const res = await http().post('/api/owner/session').send(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      message: 'Datos inválidos.',
      fields,
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});
