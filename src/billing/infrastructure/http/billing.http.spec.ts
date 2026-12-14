import { Server } from 'node:http';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import { configureApp } from '../../../main';
import { CancelSubscriptionUseCase } from '../../application/use-cases/cancel-subscription.use-case';
import { GetSubscriptionStatusUseCase } from '../../application/use-cases/get-subscription-status.use-case';
import { HandlePaymentWebhookUseCase } from '../../application/use-cases/handle-payment-webhook.use-case';
import { ResumeSubscriptionUseCase } from '../../application/use-cases/resume-subscription.use-case';
import { StartCheckoutUseCase } from '../../application/use-cases/start-checkout.use-case';
import { buildBilling, signedEvent } from '../../billing.testing';
import { signFakeWebhook } from '../../../payments/infrastructure/fake/fake-payment.gateway';
import { PLAN_PRICES } from '../../application/ports/plan-prices.port';
import { EnvPlanPrices } from '../config/env-plan-prices';
import { PaymentGatewayError } from '../../../payments/domain/gateway.types';
import { ConfirmCheckoutUseCase } from '../../application/use-cases/confirm-checkout.use-case';
import { PaymentWebhookController } from './payment-webhook.controller';
import { SubscriptionController } from './subscription.controller';

/** The controllers over in-memory adapters; the admin guard is replaced by a pass-through. */
describe('billing HTTP (in-memory adapters)', () => {
  let app: NestExpressApplication;
  let b: ReturnType<typeof buildBilling>;

  beforeEach(async () => {
    b = buildBilling();
    const confirm = new ConfirmCheckoutUseCase(
      b.gateway,
      b.context,
      b.applyGateway,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [SubscriptionController, PaymentWebhookController],
      providers: [
        { provide: GetSubscriptionStatusUseCase, useValue: b.status },
        { provide: StartCheckoutUseCase, useValue: b.checkout },
        { provide: CancelSubscriptionUseCase, useValue: b.cancel },
        { provide: ResumeSubscriptionUseCase, useValue: b.resume },
        { provide: HandlePaymentWebhookUseCase, useValue: b.webhook },
        { provide: ConfirmCheckoutUseCase, useValue: confirm },
        {
          provide: PLAN_PRICES,
          useValue: new EnvPlanPrices({
            PLAN_PRICE_PRO: '390',
            PLAN_PRICE_NEGOCIO: '990',
          }),
        },
      ],
    })
      .overrideGuard(AdminAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      rawBody: true,
    });
    configureApp(app);
    // Every request runs as the business "sur", like the tenant middleware would.
    app.use((_req: unknown, _res: unknown, next: () => void) =>
      b.inBusiness('sur', next),
    );
    await app.init();
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer() as Server);

  const pay = (event: Record<string, unknown>, signature?: string) => {
    const { rawBody, signature: signed } = signedEvent(event);
    const req = http()
      .post('/api/webhooks/payments')
      .set('Content-Type', 'application/json');
    if (signature !== '') req.set('x-payment-signature', signature ?? signed);
    return req.send(rawBody);
  };

  const succeeded = (over: Record<string, unknown> = {}) => ({
    id: 'evt_1',
    type: 'payment.succeeded',
    tenantSlug: 'sur',
    planId: 'pro',
    externalPaymentId: 'fake_pay_sur_pro',
    ...over,
  });

  describe('GET /api/admin/subscription', () => {
    it('answers the catalog of plans and no subscription for a business without one', async () => {
      const res = await http().get('/api/admin/subscription');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        plans: [
          {
            id: 'gratis',
            name: 'Gratis',
            limits: {
              professionals: 1,
              locations: 1,
              bookingsPerMonth: 50,
              publicPage: false,
              reminders: false,
            },
            price: null,
          },
          {
            id: 'pro',
            name: 'Pro',
            limits: {
              professionals: 12,
              locations: 2,
              bookingsPerMonth: 500,
              publicPage: true,
              reminders: true,
            },
            price: { amount: 390, currency: 'UYU' },
          },
          {
            id: 'negocio',
            name: 'Negocio',
            limits: {
              professionals: 20,
              locations: 5,
              bookingsPerMonth: 2000,
              publicPage: true,
              reminders: true,
            },
            price: { amount: 990, currency: 'UYU' },
          },
        ],
        subscription: null,
      });
    });
  });

  describe('POST /api/admin/subscription/checkout', () => {
    it('answers 200 with the checkout link', async () => {
      const res = await http()
        .post('/api/admin/subscription/checkout')
        .send({ planId: 'pro' });
      expect(res.status).toBe(200);
      expect(Object.keys(res.body as object)).toEqual(['checkoutUrl']);
      expect((res.body as { checkoutUrl: string }).checkoutUrl).toContain(
        'http://localhost:5173/plan/fake-checkout?',
      );
    });

    it.each([[{ planId: 'x' }], [{}], [undefined]])(
      'answers 400 for %j',
      async (body) => {
        const res = await http()
          .post('/api/admin/subscription/checkout')
          .send(body);
        expect(res.status).toBe(400);
        expect((res.body as { message: string }).message).toBe(
          'El plan elegido no existe.',
        );
      },
    );

    it('answers 400 for the free plan', async () => {
      const res = await http()
        .post('/api/admin/subscription/checkout')
        .send({ planId: 'gratis' });
      expect(res.status).toBe(400);
    });
  });

  describe('when the gateway does not confirm the cancellation (spec 35)', () => {
    it('answers 503 with a message the owner can act on, never 500, and keeps the plan as it was', async () => {
      await pay(succeeded());
      jest
        .spyOn(b.gateway, 'cancelAtPeriodEnd')
        .mockRejectedValue(new PaymentGatewayError('down'));
      const res = await http().post('/api/admin/subscription/cancel');
      expect(res.status).toBe(503);
      expect((res.body as { message: string }).message).toContain(
        'No se cambió nada',
      );
      const state = await http().get('/api/admin/subscription');
      expect(state.body).toMatchObject({
        subscription: { cancelAtPeriodEnd: false },
      });
    });
  });

  describe('the limit of resumes (spec 36)', () => {
    it('answers 403 with what to do the second time the owner resumes, and the plan shows 0 left', async () => {
      await pay(succeeded());
      await http().post('/api/admin/subscription/cancel').expect(200);
      const first = await http().post('/api/admin/subscription/resume');
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ subscription: { resumesLeft: 0 } });
      await http().post('/api/admin/subscription/cancel').expect(200);
      const second = await http().post('/api/admin/subscription/resume');
      expect(second.status).toBe(403);
      expect((second.body as { message: string }).message).toBe(
        'Ya usaste tu reanudación. Si quieres seguir, contacta al administrador.',
      );
    });
  });

  describe('the flow: pay, cancel, resume', () => {
    it('after the signed webhook the subscription is active; cancel and resume change cancelAtPeriodEnd', async () => {
      const paid = await pay(succeeded());
      expect(paid.status).toBe(200);
      expect(paid.body).toEqual({ ok: true, outcome: 'processed' });

      const got = await http().get('/api/admin/subscription');
      expect((got.body as { subscription: unknown }).subscription).toEqual({
        planId: 'pro',
        status: 'active',
        currentPeriodEnd: '2026-12-25T10:00:00.000Z',
        cancelAtPeriodEnd: false,
        resumesLeft: 1,
        autoRenew: true,
        limits: {
          professionals: 12,
          locations: 2,
          bookingsPerMonth: 500,
          publicPage: true,
          reminders: true,
        },
        usage: { professionals: 0, locations: 0, bookingsThisMonth: 0 },
      });

      const canceled = await http().post('/api/admin/subscription/cancel');
      expect(canceled.status).toBe(200);
      expect(canceled.body).toMatchObject({
        subscription: { status: 'active', cancelAtPeriodEnd: true },
      });

      const resumed = await http().post('/api/admin/subscription/resume');
      expect(resumed.status).toBe(200);
      expect(resumed.body).toMatchObject({
        subscription: { cancelAtPeriodEnd: false },
      });
    });

    it('cancel and resume without a subscription: 404; resume with nothing pending: 409', async () => {
      expect((await http().post('/api/admin/subscription/cancel')).status).toBe(
        404,
      );
      expect((await http().post('/api/admin/subscription/resume')).status).toBe(
        404,
      );
      await pay(succeeded());
      const res = await http().post('/api/admin/subscription/resume');
      expect(res.status).toBe(409);
      expect((res.body as { message: string }).message).toBe(
        'La suscripción no tiene una cancelación pendiente.',
      );
    });
  });

  describe('POST /api/webhooks/payments', () => {
    it.each([
      ['no signature', ''],
      ['a wrong signature', 'deadbeef'],
      [
        'the signature of another secret',
        signFakeWebhook('other', JSON.stringify(succeeded())),
      ],
    ])('rejects %s with 401 and changes nothing', async (_name, signature) => {
      const res = await pay(succeeded(), signature);
      expect(res.status).toBe(401);
      const got = await http().get('/api/admin/subscription');
      expect((got.body as { subscription: unknown }).subscription).toBeNull();
      await expect(b.events.has('evt_1')).resolves.toBe(false);
    });

    it('rejects a body altered after signing', async () => {
      const { rawBody, signature } = signedEvent(succeeded());
      const res = await http()
        .post('/api/webhooks/payments')
        .set('Content-Type', 'application/json')
        .set('x-payment-signature', signature)
        .send(rawBody.replace('"pro"', '"negocio"'));
      expect(res.status).toBe(401);
    });

    it('answers 200 duplicate for the same event twice and changes nothing', async () => {
      await pay(succeeded());
      const again = await pay(succeeded({ planId: 'negocio' }));
      // Different body, same id: it must be signed again, which `pay` does.
      expect(again.status).toBe(200);
      expect(again.body).toEqual({ ok: true, outcome: 'duplicate' });
      const got = await http().get('/api/admin/subscription');
      expect(
        (got.body as { subscription: { planId: string } }).subscription.planId,
      ).toBe('pro');
    });

    it('answers 400 for a signed body that is not an event', async () => {
      const res = await pay({ hello: 'world' });
      expect(res.status).toBe(400);
    });

    it('answers 404 for an unknown business', async () => {
      const res = await pay(succeeded({ tenantSlug: 'nadie' }));
      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/admin/subscription/confirm (spec 35)', () => {
    const later = new Date(Date.now() + 21 * 86_400_000);
    const gatewayKnows = (over: Record<string, unknown> = {}) =>
      b.gateway.states.set('pre_1', {
        status: 'active',
        metadata: { tenant: 'sur', plan: 'pro' },
        nextPaymentDate: later,
        chargedCount: 0,
        ...over,
      } as never);

    it('confirms the subscription the owner brings back, and answers the state of the plan', async () => {
      gatewayKnows();
      const res = await http()
        .post('/api/admin/subscription/confirm')
        .send({ preapprovalId: 'pre_1' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        confirmed: true,
        subscription: { planId: 'pro', status: 'trialing', autoRenew: true },
      });
    });

    it('answers confirmed: false while the gateway has not authorized it', async () => {
      gatewayKnows({ status: 'pending' });
      const res = await http()
        .post('/api/admin/subscription/confirm')
        .send({ preapprovalId: 'pre_1' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ confirmed: false, subscription: null });
    });

    it('answers 403 for a subscription of another business', async () => {
      gatewayKnows({ metadata: { tenant: 'norte', plan: 'pro' } });
      const res = await http()
        .post('/api/admin/subscription/confirm')
        .send({ preapprovalId: 'pre_1' });
      expect(res.status).toBe(403);
      expect((res.body as { message: string }).message).toBe(
        'Esa suscripción no pertenece a este negocio.',
      );
    });

    it.each([[{ preapprovalId: '../x' }], [{ preapprovalId: 42 }]])(
      'answers 400 for %j',
      async (body) => {
        const res = await http()
          .post('/api/admin/subscription/confirm')
          .send(body);
        expect(res.status).toBe(400);
      },
    );

    it.each([[{}], [undefined]])(
      'looks for the subscription of the business by itself when it gets no id (%j)',
      async (body) => {
        const res = await http()
          .post('/api/admin/subscription/confirm')
          .send(body);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ confirmed: false });
      },
    );
  });
});
