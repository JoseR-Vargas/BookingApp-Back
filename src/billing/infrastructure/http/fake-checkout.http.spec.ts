import { Server } from 'node:http';
import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import { configureApp } from '../../../main';
import { PAYMENT_GATEWAY } from '../../../payments/application/ports/payment-gateway.port';
import { PaymentsModule } from '../../../payments/payments.module';
import { TENANT_CONTEXT } from '../../../shared/application/tenant-context.port';
import { HandlePaymentWebhookUseCase } from '../../application/use-cases/handle-payment-webhook.use-case';
import { buildBilling } from '../../billing.testing';
import { fakeCheckoutControllers } from './fake-checkout.registration';

type Env = Record<string, string | undefined>;

/**
 * The simulated checkout (spec 41, S1): it exists only with the fake gateway outside production,
 * and it activates the plan of the business of the session, never the one of the body.
 */
describe('POST /api/admin/subscription/fake-checkout', () => {
  let app: NestExpressApplication | undefined;
  let b: ReturnType<typeof buildBilling>;

  async function start(env: Env) {
    b = buildBilling();
    const moduleRef = await Test.createTestingModule({
      controllers: fakeCheckoutControllers(env),
      providers: [
        { provide: PAYMENT_GATEWAY, useValue: b.gateway },
        { provide: HandlePaymentWebhookUseCase, useValue: b.webhook },
        { provide: TENANT_CONTEXT, useValue: b.context },
      ],
    })
      .overrideGuard(AdminAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      rawBody: true,
    });
    configureApp(app);
    // The guard validated a session of "sur": the request runs as that business.
    app.use((_req: unknown, _res: unknown, next: () => void) =>
      b.inBusiness('sur', next),
    );
    await app.init();
    return request(app.getHttpServer() as Server);
  }

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it.each([
    ['fake', 'production'],
    ['mercadopago', 'production'],
    ['', 'production'],
  ])(
    'answers 404 in production (PAYMENT_GATEWAY=%j)',
    async (gateway, nodeEnv) => {
      const http = await start({
        PAYMENT_GATEWAY: gateway,
        NODE_ENV: nodeEnv,
      });
      await http
        .post('/api/admin/subscription/fake-checkout')
        .send({ plan: 'pro' })
        .expect(404);
      expect(
        await b.inBusiness('sur', () => b.subscriptions.find()),
      ).toBeNull();
    },
  );

  it('answers 404 with mercadopago outside production', async () => {
    const http = await start({
      PAYMENT_GATEWAY: 'mercadopago',
      NODE_ENV: 'development',
    });
    await http
      .post('/api/admin/subscription/fake-checkout')
      .send({ plan: 'pro' })
      .expect(404);
  });

  it('activates the plan of the business of the session and ignores the tenant of the body', async () => {
    const http = await start({ PAYMENT_GATEWAY: 'fake', NODE_ENV: 'test' });
    const res = await http
      .post('/api/admin/subscription/fake-checkout')
      .send({ plan: 'pro', tenant: 'norte' })
      .expect(200);
    expect(res.body).toEqual({ ok: true, outcome: 'processed' });
    const sur = await b.inBusiness('sur', () => b.subscriptions.find());
    const norte = await b.inBusiness('norte', () => b.subscriptions.find());
    expect(sur?.planId).toBe('pro');
    expect(norte).toBeNull();
  });

  it('works without a tenant in the body', async () => {
    const http = await start({ PAYMENT_GATEWAY: 'fake', NODE_ENV: 'test' });
    await http
      .post('/api/admin/subscription/fake-checkout')
      .send({ plan: 'pro' })
      .expect(200);
    const sur = await b.inBusiness('sur', () => b.subscriptions.find());
    expect(sur?.planId).toBe('pro');
  });
});

describe('fakeCheckoutControllers', () => {
  it.each<[Env, number]>([
    [{ PAYMENT_GATEWAY: 'fake', NODE_ENV: 'development' }, 1],
    [{ PAYMENT_GATEWAY: ' fake ', NODE_ENV: 'test' }, 1],
    [{ NODE_ENV: 'development' }, 1], // unset is the default fake gateway
    [{ PAYMENT_GATEWAY: 'fake', NODE_ENV: 'production' }, 0],
    [{ PAYMENT_GATEWAY: 'mercadopago', NODE_ENV: 'development' }, 0],
    [{ PAYMENT_GATEWAY: 'mercadopago', NODE_ENV: 'production' }, 0],
  ])('%j registers %i controller(s)', (env, count) => {
    expect(fakeCheckoutControllers(env)).toHaveLength(count);
  });
});

describe('payment gateway startup warning in production', () => {
  const WARNING =
    'PAYMENT_GATEWAY is not "mercadopago" in production: paid plans cannot be charged';
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  async function boot(env: Env) {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      imports: [PaymentsModule],
    }).compile();
    await moduleRef.close();
    return warn.mock.calls.map((call) => call[0] as string);
  }

  it('logs the warning when production runs the fake gateway', async () => {
    const logged = await boot({
      NODE_ENV: 'production',
      PAYMENT_GATEWAY: 'fake',
      PAYMENT_WEBHOOK_SECRET: 's',
    });
    expect(logged).toContain(WARNING);
  });

  it('logs the warning when production leaves PAYMENT_GATEWAY unset', async () => {
    const logged = await boot({
      NODE_ENV: 'production',
      PAYMENT_GATEWAY: undefined,
      PAYMENT_WEBHOOK_SECRET: 's',
    });
    expect(logged).toContain(WARNING);
  });

  it('does not log it with mercadopago in production', async () => {
    const logged = await boot({
      NODE_ENV: 'production',
      PAYMENT_GATEWAY: 'mercadopago',
      MERCADOPAGO_ACCESS_TOKEN: 'token',
      MERCADOPAGO_WEBHOOK_SECRET: 'secret',
    });
    expect(logged).not.toContain(WARNING);
  });

  it('does not log it outside production', async () => {
    const logged = await boot({
      NODE_ENV: 'development',
      PAYMENT_GATEWAY: 'fake',
    });
    expect(logged).not.toContain(WARNING);
  });
});
