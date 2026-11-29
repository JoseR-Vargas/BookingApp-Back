// The public webhook with Mercado Pago as the gateway (spec 29): the real use case, the real
// adapter, Mercado Pago pretended over the HTTP port, and the in-memory billing adapters.
import { Server } from 'node:http';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../../../main';
import {
  HttpPort,
  HttpRequest,
  HttpResponse,
} from '../../../payments/application/ports/http.port';
import { MercadoPagoGateway } from '../../../payments/infrastructure/mercadopago/mercadopago.gateway';
import { signMercadoPagoWebhook } from '../../../payments/infrastructure/mercadopago/mercadopago-signature';
import { HandlePaymentWebhookUseCase } from '../../application/use-cases/handle-payment-webhook.use-case';
import { buildBilling } from '../../billing.testing';
import { PaymentWebhookController } from './payment-webhook.controller';

const SECRET = 'mp-webhook-secret';

class FakeMercadoPago implements HttpPort {
  preapproval: Record<string, unknown> = {};
  calls = 0;
  request(req: HttpRequest): Promise<HttpResponse> {
    this.calls++;
    return Promise.resolve(
      req.url.endsWith('/preapproval/pre_1')
        ? { status: 200, body: this.preapproval }
        : { status: 404, body: null },
    );
  }
}

describe('POST /api/webhooks/payments with Mercado Pago', () => {
  let app: NestExpressApplication;
  let b: ReturnType<typeof buildBilling>;
  let mp: FakeMercadoPago;

  beforeEach(async () => {
    b = buildBilling();
    mp = new FakeMercadoPago();
    mp.preapproval = {
      id: 'pre_1',
      status: 'authorized',
      external_reference: 'tenant=sur&plan=pro',
      next_payment_date: '2026-12-26T10:00:00.000Z',
    };
    const gateway = new MercadoPagoGateway({
      accessToken: 'APP_USR-token',
      webhookSecret: SECRET,
      http: mp,
      now: () => Date.now(),
    });
    const webhook = new HandlePaymentWebhookUseCase(
      gateway,
      b.tenants,
      b.context,
      b.apply,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentWebhookController],
      providers: [{ provide: HandlePaymentWebhookUseCase, useValue: webhook }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      rawBody: true,
    });
    configureApp(app);
    await app.init();
  });

  afterEach(() => app.close());

  const notify = (
    over: { signature?: string; ts?: string; topic?: string } = {},
  ) => {
    const body = JSON.stringify({
      id: 77,
      type: over.topic ?? 'subscription_preapproval',
      data: { id: 'pre_1' },
    });
    const signature =
      over.signature ??
      signMercadoPagoWebhook({
        secret: SECRET,
        requestId: 'req-1',
        dataId: 'pre_1',
        ts: over.ts ?? String(Date.now()),
      });
    return request(app.getHttpServer() as Server)
      .post(
        '/api/webhooks/payments?data.id=pre_1&type=subscription_preapproval',
      )
      .set('Content-Type', 'application/json')
      .set('x-request-id', 'req-1')
      .set('x-signature', signature)
      .send(body);
  };

  const subscriptionOfSur = () =>
    b.inBusiness('sur', () => b.subscriptions.find());

  it('activates the plan of the business named by the subscription, until its next charge', async () => {
    const res = await notify();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, outcome: 'processed' });
    await expect(subscriptionOfSur()).resolves.toMatchObject({
      planId: 'pro',
      status: 'active',
      externalPaymentId: 'pre_1',
      currentPeriodEnd: new Date('2026-12-26T10:00:00.000Z'),
    });
  });

  it('changes the subscription once when the same notification arrives twice', async () => {
    expect((await notify()).body).toEqual({ ok: true, outcome: 'processed' });
    expect((await notify()).body).toEqual({ ok: true, outcome: 'duplicate' });
  });

  it.each([
    [
      'a signature of another secret',
      {
        signature: signMercadoPagoWebhook({
          secret: 'other',
          requestId: 'req-1',
          dataId: 'pre_1',
          ts: String(Date.now()),
        }),
      },
    ],
    [
      'a signature that is too old',
      { ts: String(Date.now() - 60 * 60 * 1000) },
    ],
    ['a made-up signature', { signature: 'ts=1,v1=00' }],
  ])('answers 401 and records nothing with %s', async (_name, over) => {
    const res = await notify(over);
    expect(res.status).toBe(401);
    await expect(subscriptionOfSur()).resolves.toBeNull();
    // It never even asked Mercado Pago: an unauthenticated caller cannot make the server call out.
    expect(mp.calls).toBe(0);
  });

  it('answers 401 with no signature header at all', async () => {
    const res = await request(app.getHttpServer() as Server)
      .post('/api/webhooks/payments?data.id=pre_1')
      .set('Content-Type', 'application/json')
      .send('{}');
    expect(res.status).toBe(401);
  });

  it('acknowledges a signed notification of a topic nobody needs, changing nothing', async () => {
    const res = await notify({ topic: 'payment' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, outcome: 'ignored' });
    await expect(subscriptionOfSur()).resolves.toBeNull();
  });

  it('a cancelled subscription ends the plan', async () => {
    await notify();
    mp.preapproval = { ...mp.preapproval, status: 'cancelled' };
    const res = await notify({ ts: String(Date.now() + 1) });
    expect(res.body).toEqual({ ok: true, outcome: 'processed' });
    await expect(subscriptionOfSur()).resolves.toMatchObject({
      status: 'canceled',
    });
  });
});
