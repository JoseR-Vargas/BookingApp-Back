import { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { DomainErrorFilter } from '../../../shared/infrastructure/http/domain-error.filter';
import {
  SIGNUP_RATE_LIMITER,
  SignupRateLimiter,
} from '../../application/ports/signup-rate-limiter.port';
import { SignUpBusinessUseCase } from '../../application/use-cases/sign-up-business.use-case';
import { buildSignup } from '../../signup.testing';
import { InMemorySignupRateLimiter } from '../rate-limit/in-memory-signup-rate-limiter';
import {
  SIGNUP_RATE_LIMITED_MESSAGE,
  SignupController,
} from './signup.controller';

const body = (over: Record<string, unknown> = {}) => ({
  businessName: 'Barbería Sur',
  adminName: 'Ana',
  email: 'ana@example.com',
  password: 'a-long-password',
  ...over,
});

describe('POST /api/signup (in-memory adapters)', () => {
  let app: INestApplication;
  let signup: ReturnType<typeof buildSignup>;
  let now: number;
  let limiter: SignupRateLimiter;

  beforeEach(async () => {
    now = Date.parse('2026-11-25T10:00:00Z');
    signup = buildSignup();
    limiter = new InMemorySignupRateLimiter({
      now: () => new Date(now),
    });
    const moduleRef = await Test.createTestingModule({
      controllers: [SignupController],
      providers: [
        { provide: SignUpBusinessUseCase, useValue: signup.useCase },
        {
          provide: SIGNUP_RATE_LIMITER,
          useValue: {
            tryConsume: (key: string) => limiter.tryConsume(key),
            retryAfter: (key: string) => limiter.retryAfter(key),
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
  });

  afterEach(() => app.close());

  const post = (payload: unknown = body()) =>
    request(app.getHttpServer() as Server)
      .post('/api/signup')
      .send(payload as object);

  it('creates the business in the country of the body (spec 60)', async () => {
    signup.countries.current = ['UY', 'AR'];
    await post(body({ country: 'AR' })).expect(201);
    expect(signup.tenants.rows.at(-1)!.country).toBe('AR');
  });

  it('answers 201 with the business, the owner and the session cookie of the new business, no X-Tenant needed', async () => {
    const res = await post();

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      ok: true,
      tenant: { slug: 'barberia-sur', name: 'Barbería Sur' },
      user: expect.objectContaining({
        email: 'ana@example.com',
        name: 'Ana',
        role: 'owner',
        active: true,
      }) as unknown,
    });
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(/^admin_session=[\w-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    const token = /admin_session=([\w-]+)/.exec(cookie)![1];
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(JSON.stringify(res.body)).not.toContain('a-long-password');
  });

  it('marks the session cookie Secure when the visitor arrived through HTTPS (behind the proxy)', async () => {
    const res = await post().set('x-forwarded-proto', 'https');
    expect(res.status).toBe(201);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toContain('Secure');
  });

  it('uses the slug the person typed', async () => {
    const res = await post(body({ slug: 'Mi-Local' }));
    expect(res.status).toBe(201);
    expect((res.body as { tenant: { slug: string } }).tenant.slug).toBe(
      'mi-local',
    );
  });

  it.each([
    [
      'an invalid slug',
      { slug: 'a' },
      400,
      'El slug debe tener de 3 a 40 caracteres: letras minúsculas, números y guiones.',
    ],
    [
      'a reserved slug',
      { slug: 'admin' },
      400,
      'El slug "admin" está reservado.',
    ],
    [
      'a repeated slug',
      { slug: 'principal' },
      409,
      'El slug "principal" ya está en uso.',
    ],
    ['an invalid email', { email: 'nope' }, 400, 'El correo no es válido.'],
    [
      'a weak password',
      { password: 'corta' },
      400,
      'La contraseña debe tener al menos 10 caracteres.',
    ],
    [
      'a country that is not enabled',
      { country: 'AR' },
      400,
      'El país no está disponible.',
    ],
    [
      'a missing business name',
      { businessName: undefined },
      400,
      'El nombre del negocio debe tener de 1 a 80 caracteres.',
    ],
  ])(
    'rejects %s, says why in Spanish and creates nothing',
    async (_n, over, status, message) => {
      const res = await post(body(over));

      expect(res.status).toBe(status);
      expect((res.body as { message: string }).message).toBe(message);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(signup.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
      expect(signup.seeded).toEqual([]);
    },
  );

  it('answers 400 to a body that is not an object', async () => {
    const res = await request(app.getHttpServer() as Server)
      .post('/api/signup')
      .set('Content-Type', 'application/json')
      .send('[1,2]');
    expect(res.status).toBe(400);
    expect(signup.tenants.rows).toHaveLength(1);
  });

  it('limits the signups of one IP to 5 per hour with a 429 in Spanish', async () => {
    for (let i = 0; i < 5; i++) {
      await post(
        body({ slug: `negocio-${i}`, email: `ana${i}@example.com` }),
      ).expect(201);
    }

    const sixth = await post(
      body({ slug: 'negocio-6', email: 'ana6@example.com' }),
    );

    expect(sixth.status).toBe(429);
    expect((sixth.body as { message: string }).message).toBe(
      SIGNUP_RATE_LIMITED_MESSAGE,
    );
    expect(sixth.headers['set-cookie']).toBeUndefined();
    expect(signup.tenants.rows.map((t) => t.slug)).not.toContain('negocio-6');

    now += 60 * 60 * 1000 + 1;
    await post(body({ slug: 'negocio-7', email: 'ana7@example.com' })).expect(
      201,
    );
  });

  it('answers 409 in Spanish when the mailbox already took its trial, even spelled another way (spec 34)', async () => {
    await post(body({ slug: 'uno', email: 'ana.perez@gmail.com' })).expect(201);
    const second = await post(
      body({ slug: 'dos', email: 'AnaPerez+x@gmail.com' }),
    );
    expect(second.status).toBe(409);
    expect((second.body as { message: string }).message).toBe(
      'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
    );
    expect(second.headers['set-cookie']).toBeUndefined();
    expect(signup.tenants.rows.map((t) => t.slug)).not.toContain('dos');
  });

  it('answers 400 for a throwaway mailbox (spec 34)', async () => {
    const res = await post(body({ email: 'x@mailinator.com' }));
    expect(res.status).toBe(400);
    expect((res.body as { message: string }).message).toBe(
      'Usa un correo que sea tuyo: ese servicio no se acepta.',
    );
  });

  it('counts the failed attempts too', async () => {
    for (let i = 0; i < 5; i++) await post(body({ email: 'bad' })).expect(400);
    await post().expect(429);
  });

  it('answers 503 and creates nothing when the attempts cannot be counted (MongoDB down)', async () => {
    limiter = {
      tryConsume: () => Promise.reject(new Error('mongo is down')),
      retryAfter: () => Promise.reject(new Error('mongo is down')),
    };
    const res = await post();
    expect(res.status).toBe(503);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((res.body as { message: string }).message).toBe(
      'No pudimos verificar el inicio de sesión. Probá de nuevo en unos minutos.',
    );
    expect(signup.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
  });

  // Spec 42, S3: types and lengths are checked before the signup, which creates nothing.
  it.each([
    ['{"$gt": ""} as the email', body({ email: { $gt: '' } }), ['email']],
    [
      'a number as the business name',
      body({ businessName: 5 }),
      ['businessName'],
    ],
    [
      'a business name over 80 characters',
      body({ businessName: 'n'.repeat(81) }),
      ['businessName'],
    ],
    [
      'an admin name over 80 characters',
      body({ adminName: 'n'.repeat(81) }),
      ['adminName'],
    ],
    [
      'an email over 254 characters',
      body({ email: `${'a'.repeat(243)}@example.com` }),
      ['email'],
    ],
    [
      'a password over 128 characters',
      body({ password: 'p'.repeat(129) }),
      ['password'],
    ],
    ['an object as the slug', body({ slug: { $ne: null } }), ['slug']],
    ['an object as the plan', body({ planId: { $ne: null } }), ['planId']],
  ])(
    'answers 400 Datos inválidos for %s and creates nothing',
    async (_n, payload, fields) => {
      const res = await post(payload);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        statusCode: 400,
        message: 'Datos inválidos.',
        fields,
      });
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(signup.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
    },
  );

  it('drops unknown keys and still signs up', async () => {
    const res = await post({ ...body(), role: 'platform', $where: '1' });
    expect(res.status).toBe(201);
  });
});
