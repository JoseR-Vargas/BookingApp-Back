import {
  HttpPort,
  HttpRequest,
  HttpResponse,
} from '../../application/ports/http.port';
import {
  CONTRACT_REQUEST,
  describePaymentGatewayContract,
} from '../../application/ports/payment-gateway.contract';
import { PaymentGatewayError } from '../../domain/gateway.types';
import { MercadoPagoGateway } from './mercadopago.gateway';
import { signMercadoPagoWebhook } from './mercadopago-signature';

const SECRET = 'mp-webhook-secret';
const TOKEN = 'APP_USR-super-secret-token';
const NOW = Date.parse('2026-11-28T12:00:00.000Z');

/** Mercado Pago, pretended: answers by `METHOD /path`, and remembers what it was asked. */
class FakeMercadoPago implements HttpPort {
  requests: HttpRequest[] = [];
  answers = new Map<string, HttpResponse | HttpResponse[]>();

  /** The answers of a call, one after the other. */
  then(key: string, ...answers: HttpResponse[]): this {
    this.answers.set(key, answers);
    return this;
  }

  on(key: string, status: number, body: unknown): this {
    this.answers.set(key, { status, body });
    return this;
  }

  request(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const path = request.url
      .replace('https://api.mercadopago.com', '')
      .split('?')[0];
    const found = this.answers.get(`${request.method} ${path}`);
    // A list answers in order and keeps the last one: Mercado Pago changing between two calls.
    const answer = Array.isArray(found)
      ? found.length > 1
        ? found.shift()
        : found[0]
      : found;
    return Promise.resolve(answer ?? { status: 404, body: { message: 'x' } });
  }
}

const build = (mp = new FakeMercadoPago()) => ({
  mp,
  gateway: new MercadoPagoGateway({
    accessToken: TOKEN,
    webhookSecret: SECRET,
    http: mp,
    now: () => NOW,
  }),
});

const REFERENCE = 'tenant=sur&plan=pro';
const notice = (topic: string, id: string) =>
  JSON.stringify({ id: 1, type: topic, action: 'x', data: { id } });
const webhookFor = (topic: string, id: string, ts = String(NOW)) => {
  const rawBody = notice(topic, id);
  const requestId = 'req-1';
  return {
    rawBody,
    signature: signMercadoPagoWebhook({
      secret: SECRET,
      requestId,
      dataId: id,
      ts,
    }),
    context: {
      headers: { 'x-request-id': requestId },
      query: { 'data.id': id },
    },
  };
};

describePaymentGatewayContract('MercadoPagoGateway', () => {
  const mp = new FakeMercadoPago()
    .on('POST /preapproval_plan', 201, {
      id: 'plan_1',
      init_point:
        'https://www.mercadopago.com.uy/subscriptions/checkout?preapproval_plan_id=plan_1',
    })
    .on('GET /preapproval/pre_1', 200, {
      id: 'pre_1',
      status: 'authorized',
      external_reference: REFERENCE,
      next_payment_date: '2026-12-28T12:00:00.000Z',
    })
    .on('PUT /preapproval/pay_1', 200, {})
    // stop (read, read back), then resume (read, read back)
    .then(
      'GET /preapproval/pay_1',
      ...['authorized', 'paused', 'paused', 'authorized'].map((status) => ({
        status: 200,
        body: { id: 'pay_1', status },
      })),
    );
  return {
    gateway: build(mp).gateway,
    successWebhook: () => webhookFor('subscription_preapproval', 'pre_1'),
  };
});

describe('MercadoPagoGateway', () => {
  describe('createCheckout', () => {
    it('creates a plan of subscription with the amount, the currency and the facts of the caller, and answers its link', async () => {
      const { mp, gateway } = build();
      mp.on('POST /preapproval_plan', 201, {
        id: 'plan_9',
        init_point:
          'https://www.mercadopago.com.uy/subscriptions/checkout?preapproval_plan_id=plan_9',
      });

      const checkout = await gateway.createCheckout(CONTRACT_REQUEST);

      expect(checkout).toEqual({
        externalPaymentId: 'plan_9',
        checkoutUrl:
          'https://www.mercadopago.com.uy/subscriptions/checkout?preapproval_plan_id=plan_9',
      });
      const [sent] = mp.requests;
      expect(sent.method).toBe('POST');
      expect(sent.url).toBe('https://api.mercadopago.com/preapproval_plan');
      expect(sent.headers.Authorization).toBe(`Bearer ${TOKEN}`);
      expect(sent.body).toEqual({
        reason: 'Plan Pro de BookingApp (sur)',
        external_reference: REFERENCE,
        back_url: 'https://app.example.com/n/sur/admin/config',
        auto_recurring: {
          frequency: 1,
          frequency_type: 'months',
          transaction_amount: 190,
          currency_id: 'UYU',
        },
      });
    });

    it('does not tie the subscription to the email of the signup: whoever pays can use any account (spec 35)', async () => {
      const { mp, gateway } = build();
      mp.on('POST /preapproval_plan', 201, {
        id: 'plan_9',
        init_point: 'https://x.test/c',
      });
      await gateway.createCheckout({
        ...CONTRACT_REQUEST,
        payerEmail: 'ana@example.com',
      });
      const body = mp.requests[0].body as Record<string, unknown>;
      expect(body).not.toHaveProperty('payer_email');
      expect(JSON.stringify(body)).not.toContain('ana@example.com');
    });

    it('fails with a message that names the HTTP status and never the token', async () => {
      const { mp, gateway } = build();
      mp.on('POST /preapproval_plan', 400, { message: 'invalid amount' });
      const failure = await gateway
        .createCheckout(CONTRACT_REQUEST)
        .catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(PaymentGatewayError);
      expect((failure as Error).message).toContain('HTTP 400');
      expect((failure as Error).message).not.toContain(TOKEN);
    });

    it('fails when Mercado Pago answers no link', async () => {
      const { mp, gateway } = build();
      mp.on('POST /preapproval_plan', 201, { id: 'plan_9' });
      await expect(
        gateway.createCheckout(CONTRACT_REQUEST),
      ).rejects.toBeInstanceOf(PaymentGatewayError);
    });
  });

  describe('verifySignature', () => {
    it('accepts a notification signed with the secret, now', () => {
      const { gateway } = build();
      const sent = webhookFor('subscription_preapproval', 'pre_1');
      expect(
        gateway.verifySignature(sent.rawBody, sent.signature, sent.context),
      ).toBe(true);
    });

    it('reads the data id from the body when the query string has none, in lowercase', () => {
      const { gateway } = build();
      const rawBody = notice('subscription_preapproval', 'ABC123');
      const signature = signMercadoPagoWebhook({
        secret: SECRET,
        requestId: 'r',
        dataId: 'abc123',
        ts: String(NOW),
      });
      expect(
        gateway.verifySignature(rawBody, signature, {
          headers: { 'x-request-id': 'r' },
          query: {},
        }),
      ).toBe(true);
    });

    it('accepts a ts in seconds (as in the docs example) and refuses one that is too old', () => {
      const { gateway } = build();
      const seconds = webhookFor(
        'subscription_preapproval',
        'pre_1',
        String(Math.floor(NOW / 1000)),
      );
      expect(
        gateway.verifySignature(
          seconds.rawBody,
          seconds.signature,
          seconds.context,
        ),
      ).toBe(true);
      const old = webhookFor(
        'subscription_preapproval',
        'pre_1',
        String(NOW - 60 * 60 * 1000),
      );
      expect(
        gateway.verifySignature(old.rawBody, old.signature, old.context),
      ).toBe(false);
    });

    it('refuses a notification signed with another secret, for another id, or with another request id', () => {
      const { gateway } = build();
      const sent = webhookFor('subscription_preapproval', 'pre_1');
      const other = signMercadoPagoWebhook({
        secret: 'not-the-secret',
        requestId: 'req-1',
        dataId: 'pre_1',
        ts: String(NOW),
      });
      expect(gateway.verifySignature(sent.rawBody, other, sent.context)).toBe(
        false,
      );
      expect(
        gateway.verifySignature(sent.rawBody, sent.signature, {
          headers: { 'x-request-id': 'req-1' },
          query: { 'data.id': 'pre_2' },
        }),
      ).toBe(false);
      expect(
        gateway.verifySignature(sent.rawBody, sent.signature, {
          headers: { 'x-request-id': 'req-2' },
          query: { 'data.id': 'pre_1' },
        }),
      ).toBe(false);
    });

    it.each([
      ['no header', undefined],
      ['a header without v1', `ts=${NOW}`],
      ['a v1 that is not hex', `ts=${NOW},v1=zzzz`],
      ['a ts that is not a number', 'ts=now,v1=abcd'],
    ])('refuses %s', (_name, header) => {
      const { gateway } = build();
      expect(
        gateway.verifySignature(notice('x', '1'), header, {
          headers: {},
          query: {},
        }),
      ).toBe(false);
    });
  });

  describe('parseEvent', () => {
    it('an authorized subscription is a payment: it activates the plan until the next charge', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'authorized',
        external_reference: REFERENCE,
        next_payment_date: '2026-12-28T12:00:00.000Z',
      });
      const event = await gateway.parseEvent(
        notice('subscription_preapproval', 'pre_1'),
      );
      expect(event).toEqual({
        id: 'mp:preapproval:pre_1:authorized:2026-12-28T12:00:00.000Z',
        type: 'payment.succeeded',
        metadata: { tenant: 'sur', plan: 'pro' },
        externalPaymentId: 'pre_1',
        currentPeriodEnd: new Date('2026-12-28T12:00:00.000Z'),
      });
    });

    it('a cancelled subscription ends the plan', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'cancelled',
        external_reference: REFERENCE,
      });
      const event = await gateway.parseEvent(
        notice('subscription_preapproval', 'pre_1'),
      );
      expect(event).toMatchObject({
        type: 'subscription.canceled',
        metadata: { tenant: 'sur', plan: 'pro' },
        externalPaymentId: 'pre_1',
      });
    });

    it.each(['pending', 'paused'])(
      'a %s subscription changes nothing',
      async (status) => {
        const { mp, gateway } = build();
        mp.on('GET /preapproval/pre_1', 200, {
          id: 'pre_1',
          status,
          external_reference: REFERENCE,
        });
        const event = await gateway.parseEvent(
          notice('subscription_preapproval', 'pre_1'),
        );
        expect(event?.type).toBe('ignored');
      },
    );

    it('a subscription that carries no facts of ours is ignored, not an error', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'authorized',
      });
      const event = await gateway.parseEvent(
        notice('subscription_preapproval', 'pre_1'),
      );
      expect(event?.type).toBe('ignored');
    });

    it('an approved charge is a payment, a rejected one is a failure, a pending one is ignored', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'authorized',
        external_reference: REFERENCE,
        next_payment_date: '2027-01-28T12:00:00.000Z',
      });
      mp.on('GET /authorized_payments/7', 200, {
        id: 7,
        preapproval_id: 'pre_1',
        payment: { id: 1, status: 'approved' },
      });
      mp.on('GET /authorized_payments/8', 200, {
        id: 8,
        preapproval_id: 'pre_1',
        payment: { id: 2, status: 'rejected' },
      });
      mp.on('GET /authorized_payments/9', 200, {
        id: 9,
        preapproval_id: 'pre_1',
        payment: { id: 3, status: 'in_process' },
      });

      expect(
        await gateway.parseEvent(
          notice('subscription_authorized_payment', '7'),
        ),
      ).toMatchObject({
        id: 'mp:authpay:7:approved',
        type: 'payment.succeeded',
        metadata: { tenant: 'sur', plan: 'pro' },
        externalPaymentId: 'pre_1',
        currentPeriodEnd: new Date('2027-01-28T12:00:00.000Z'),
      });
      expect(
        await gateway.parseEvent(
          notice('subscription_authorized_payment', '8'),
        ),
      ).toMatchObject({
        id: 'mp:authpay:8:rejected',
        type: 'payment.failed',
      });
      expect(
        (
          await gateway.parseEvent(
            notice('subscription_authorized_payment', '9'),
          )
        )?.type,
      ).toBe('ignored');
    });

    it('acknowledges a topic nobody needs, with no call to Mercado Pago', async () => {
      const { mp, gateway } = build();
      const event = await gateway.parseEvent(notice('payment', '123'));
      expect(event?.type).toBe('ignored');
      expect(mp.requests).toHaveLength(0);
    });

    it('looks up the id that was signed (the query string), not the one the body claims', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/signed', 200, {
        id: 'signed',
        status: 'cancelled',
        external_reference: REFERENCE,
      });
      const event = await gateway.parseEvent(
        notice('subscription_preapproval', 'other'),
        {
          headers: {},
          query: { 'data.id': 'signed' },
        },
      );
      expect(event?.externalPaymentId).toBe('signed');
      expect(mp.requests.map((r) => r.url)).toEqual([
        'https://api.mercadopago.com/preapproval/signed',
      ]);
    });

    it('does not trust the body: the facts come from the API', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'pending',
        external_reference: REFERENCE,
      });
      const lying = JSON.stringify({
        type: 'subscription_preapproval',
        data: { id: 'pre_1' },
        status: 'authorized',
      });
      expect((await gateway.parseEvent(lying))?.type).toBe('ignored');
    });

    it('fails (so Mercado Pago retries) when the API does not answer', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/missing', 503, { message: 'unavailable' });
      await expect(
        gateway.parseEvent(notice('subscription_preapproval', 'missing')),
      ).rejects.toBeInstanceOf(PaymentGatewayError);
    });
  });

  describe('cancelAtPeriodEnd and resume (spec 35: verified, never trusted)', () => {
    const state = (status: string) => ({
      status: 200,
      body: { id: 'pre_1', status },
    });
    const calls = (mp: FakeMercadoPago) =>
      mp.requests.map((r) => [
        r.method,
        r.url.replace('https://api.mercadopago.com', ''),
        r.body,
      ]);

    it('pauses the subscription and reads it back to be sure it stopped charging', async () => {
      const { mp, gateway } = build();
      mp.then('GET /preapproval/pre_1', state('authorized'), state('paused'));
      mp.on('PUT /preapproval/pre_1', 200, {});
      await gateway.cancelAtPeriodEnd('pre_1');
      expect(calls(mp)).toEqual([
        ['GET', '/preapproval/pre_1', undefined],
        ['PUT', '/preapproval/pre_1', { status: 'paused' }],
        ['GET', '/preapproval/pre_1', undefined],
      ]);
    });

    it.each(['paused', 'cancelled'])(
      'does nothing when it is already %s (a second click must not fail)',
      async (status) => {
        const { mp, gateway } = build();
        mp.on('GET /preapproval/pre_1', 200, { id: 'pre_1', status });
        await gateway.cancelAtPeriodEnd('pre_1');
        expect(mp.requests.map((r) => r.method)).toEqual(['GET']);
      },
    );

    it('fails when Mercado Pago says yes but the subscription is still charging', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'authorized',
      });
      mp.on('PUT /preapproval/pre_1', 200, {});
      await expect(gateway.cancelAtPeriodEnd('pre_1')).rejects.toBeInstanceOf(
        PaymentGatewayError,
      );
    });

    it('fails when Mercado Pago refuses', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'authorized',
      });
      mp.on('PUT /preapproval/pre_1', 400, {});
      await expect(gateway.cancelAtPeriodEnd('pre_1')).rejects.toBeInstanceOf(
        PaymentGatewayError,
      );
    });

    it('authorizes a paused subscription again and reads it back', async () => {
      const { mp, gateway } = build();
      mp.then('GET /preapproval/pre_1', state('paused'), state('authorized'));
      mp.on('PUT /preapproval/pre_1', 200, {});
      await gateway.resume('pre_1');
      expect(calls(mp)[1]).toEqual([
        'PUT',
        '/preapproval/pre_1',
        { status: 'authorized' },
      ]);
    });

    it('does nothing when it already charges', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'authorized',
      });
      await gateway.resume('pre_1');
      expect(mp.requests.map((r) => r.method)).toEqual(['GET']);
    });

    it('cannot resume a cancelled subscription (Mercado Pago does not allow it) and says so', async () => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status: 'cancelled',
      });
      mp.on('PUT /preapproval/pre_1', 400, {
        message: 'Invalid transition from cancelled to authorized',
      });
      await expect(gateway.resume('pre_1')).rejects.toBeInstanceOf(
        PaymentGatewayError,
      );
    });
  });
});

describe('MercadoPagoGateway.statusOf (spec 31)', () => {
  it.each([
    ['authorized', 'active'],
    ['paused', 'paused'],
    ['cancelled', 'canceled'],
    ['pending', 'pending'],
    ['something new', 'pending'],
  ])(
    'reads a %s subscription as %s, with the facts of the caller and the next charge',
    async (status, expected) => {
      const { mp, gateway } = build();
      mp.on('GET /preapproval/pre_1', 200, {
        id: 'pre_1',
        status,
        external_reference: REFERENCE,
        next_payment_date: '2026-12-28T12:00:00.000Z',
      });
      await expect(gateway.statusOf('pre_1')).resolves.toEqual({
        status: expected,
        metadata: { tenant: 'sur', plan: 'pro' },
        nextPaymentDate: new Date('2026-12-28T12:00:00.000Z'),
        // The gateway sent no summary: it is not assumed.
        chargedCount: null,
      });
    },
  );

  it('answers empty facts for a subscription that is not ours, and fails when Mercado Pago does not know it', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_2', 200, { id: 'pre_2', status: 'authorized' });
    await expect(gateway.statusOf('pre_2')).resolves.toMatchObject({
      metadata: {},
      nextPaymentDate: null,
    });
    await expect(gateway.statusOf('missing')).rejects.toBeInstanceOf(
      PaymentGatewayError,
    );
  });
});

describe('MercadoPagoGateway and the free trial of the gateway (spec 35)', () => {
  it('asks for a subscription with the days of free trial when the caller wants them', async () => {
    const { mp, gateway } = build();
    mp.on('POST /preapproval_plan', 201, {
      id: 'plan_9',
      init_point:
        'https://www.mercadopago.com.uy/subscriptions/checkout?preapproval_plan_id=plan_9',
    });
    await gateway.createCheckout({ ...CONTRACT_REQUEST, trialDays: 21 });
    const body = mp.requests[0].body as {
      auto_recurring: Record<string, unknown>;
    };
    expect(body.auto_recurring.free_trial).toEqual({
      frequency: 21,
      frequency_type: 'days',
    });
    expect(body.auto_recurring.transaction_amount).toBe(190);
  });

  it('asks for no free trial when the caller wants none', async () => {
    const { mp, gateway } = build();
    mp.on('POST /preapproval_plan', 201, {
      id: 'plan_9',
      init_point: 'https://x.test/c',
    });
    await gateway.createCheckout(CONTRACT_REQUEST);
    expect(
      (mp.requests[0].body as { auto_recurring: Record<string, unknown> })
        .auto_recurring,
    ).not.toHaveProperty('free_trial');
  });

  it('reads an authorized subscription that has charged nothing yet as the start of the trial, until its first charge', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_1', 200, {
      id: 'pre_1',
      status: 'authorized',
      external_reference: REFERENCE,
      next_payment_date: '2026-12-22T12:00:00.000Z',
      summarized: { charged_quantity: 0 },
    });
    expect(
      await gateway.parseEvent(notice('subscription_preapproval', 'pre_1')),
    ).toEqual({
      id: 'mp:preapproval:pre_1:authorized:2026-12-22T12:00:00.000Z',
      type: 'subscription.trial_started',
      metadata: { tenant: 'sur', plan: 'pro' },
      externalPaymentId: 'pre_1',
      currentPeriodEnd: new Date('2026-12-22T12:00:00.000Z'),
    });
  });

  it('reads an authorized subscription that already charged as a payment', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_1', 200, {
      id: 'pre_1',
      status: 'authorized',
      external_reference: REFERENCE,
      next_payment_date: '2027-01-22T12:00:00.000Z',
      summarized: { charged_quantity: 1 },
    });
    expect(
      (await gateway.parseEvent(notice('subscription_preapproval', 'pre_1')))
        ?.type,
    ).toBe('payment.succeeded');
  });

  it('keeps reading a subscription with no summary as a payment (the behavior of before)', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_1', 200, {
      id: 'pre_1',
      status: 'authorized',
      external_reference: REFERENCE,
      next_payment_date: '2026-12-28T12:00:00.000Z',
    });
    expect(
      (await gateway.parseEvent(notice('subscription_preapproval', 'pre_1')))
        ?.type,
    ).toBe('payment.succeeded');
  });
});

describe('MercadoPagoGateway and the subscriptions of a plan (spec 35)', () => {
  const planSubscription = (over: Record<string, unknown> = {}) => ({
    id: 'pre_7',
    status: 'authorized',
    preapproval_plan_id: 'plan_9',
    // A subscription made from a plan carries no reference of ours.
    external_reference: '',
    next_payment_date: '2026-12-28T12:00:00.000Z',
    summarized: { charged_quantity: 0 },
    ...over,
  });

  it('finds the business of a subscription in the plan it was made from', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_7', 200, planSubscription());
    mp.on('GET /preapproval_plan/plan_9', 200, {
      id: 'plan_9',
      external_reference: REFERENCE,
    });
    const event = await gateway.parseEvent(
      notice('subscription_preapproval', 'pre_7'),
    );
    expect(event).toMatchObject({
      type: 'subscription.trial_started',
      metadata: { tenant: 'sur', plan: 'pro' },
      externalPaymentId: 'pre_7',
    });
  });

  it('prefers the reference of the subscription itself when it has one', async () => {
    const { mp, gateway } = build();
    mp.on(
      'GET /preapproval/pre_7',
      200,
      planSubscription({ external_reference: 'tenant=norte&plan=negocio' }),
    );
    const event = await gateway.parseEvent(
      notice('subscription_preapproval', 'pre_7'),
    );
    expect(event?.metadata).toEqual({ tenant: 'norte', plan: 'negocio' });
    expect(mp.requests.map((r) => r.url)).not.toContain(
      'https://api.mercadopago.com/preapproval_plan/plan_9',
    );
  });

  it('ignores a subscription whose plan is not ours (no reference anywhere), and one whose plan cannot be read', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_7', 200, planSubscription());
    mp.on('GET /preapproval_plan/plan_9', 200, { id: 'plan_9' });
    expect(
      (await gateway.parseEvent(notice('subscription_preapproval', 'pre_7')))
        ?.type,
    ).toBe('ignored');

    mp.on('GET /preapproval_plan/plan_9', 404, { message: 'not found' });
    expect(
      (await gateway.parseEvent(notice('subscription_preapproval', 'pre_7')))
        ?.type,
    ).toBe('ignored');
  });

  it('finds the business of a charge through the plan of its subscription', async () => {
    const { mp, gateway } = build();
    mp.on('GET /authorized_payments/7', 200, {
      id: 7,
      preapproval_id: 'pre_7',
      payment: { id: 1, status: 'approved' },
    });
    mp.on(
      'GET /preapproval/pre_7',
      200,
      planSubscription({ summarized: { charged_quantity: 1 } }),
    );
    mp.on('GET /preapproval_plan/plan_9', 200, {
      id: 'plan_9',
      external_reference: REFERENCE,
    });
    expect(
      await gateway.parseEvent(notice('subscription_authorized_payment', '7')),
    ).toMatchObject({
      type: 'payment.succeeded',
      metadata: { tenant: 'sur', plan: 'pro' },
      externalPaymentId: 'pre_7',
    });
  });

  it('reads the state and the business of a subscription of a plan for the daily check', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_7', 200, planSubscription());
    mp.on('GET /preapproval_plan/plan_9', 200, {
      id: 'plan_9',
      external_reference: REFERENCE,
    });
    await expect(gateway.statusOf('pre_7')).resolves.toMatchObject({
      status: 'active',
      metadata: { tenant: 'sur', plan: 'pro' },
    });
  });

  it('says how many periods the gateway already charged (0 = still in the free trial)', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/pre_1', 200, {
      id: 'pre_1',
      status: 'authorized',
      external_reference: REFERENCE,
      summarized: { charged_quantity: 0 },
    });
    expect((await gateway.statusOf('pre_1')).chargedCount).toBe(0);
    mp.on('GET /preapproval/pre_1', 200, {
      id: 'pre_1',
      status: 'authorized',
      external_reference: REFERENCE,
      summarized: { charged_quantity: 2 },
    });
    expect((await gateway.statusOf('pre_1')).chargedCount).toBe(2);
  });
});

describe('MercadoPagoGateway and a notice about something it does not know (spec 35)', () => {
  it('acknowledges a notice about a subscription Mercado Pago does not find, instead of failing', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/123456', 404, { message: 'not found' });
    const event = await gateway.parseEvent(
      notice('subscription_preapproval', '123456'),
    );
    expect(event?.type).toBe('ignored');
  });

  it('acknowledges a notice about a charge Mercado Pago does not find', async () => {
    const { mp, gateway } = build();
    mp.on('GET /authorized_payments/9', 404, { message: 'not found' });
    const event = await gateway.parseEvent(
      notice('subscription_authorized_payment', '9'),
    );
    expect(event?.type).toBe('ignored');
  });

  it('still fails when Mercado Pago is down, so it retries the notice', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/123456', 500, { message: 'boom' });
    await expect(
      gateway.parseEvent(notice('subscription_preapproval', '123456')),
    ).rejects.toBeInstanceOf(PaymentGatewayError);
  });
});

describe('MercadoPagoGateway.findSubscriptionOf (spec 35)', () => {
  const found = (over: Record<string, unknown>) => ({
    id: 'pre_1',
    status: 'authorized',
    external_reference: '',
    preapproval_plan_id: 'plan_9',
    date_created: '2026-12-06T12:00:00.000Z',
    ...over,
  });

  it('finds the subscription made from the plan of that business, without knowing its id', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/search', 200, {
      results: [
        found({ id: 'pre_other', preapproval_plan_id: 'plan_x' }),
        found({ id: 'pre_mine' }),
      ],
    });
    mp.on('GET /preapproval_plan/plan_x', 200, {
      external_reference: 'tenant=norte&plan=pro',
    });
    mp.on('GET /preapproval_plan/plan_9', 200, {
      external_reference: REFERENCE,
    });
    await expect(gateway.findSubscriptionOf('sur')).resolves.toBe('pre_mine');
  });

  it('finds a subscription that carries the reference itself', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/search', 200, {
      results: [
        found({
          id: 'pre_own',
          preapproval_plan_id: null,
          external_reference: REFERENCE,
        }),
      ],
    });
    await expect(gateway.findSubscriptionOf('sur')).resolves.toBe('pre_own');
  });

  it('answers null when the business has none, or when the search fails', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/search', 200, { results: [] });
    await expect(gateway.findSubscriptionOf('sur')).resolves.toBeNull();
    mp.on('GET /preapproval/search', 500, { message: 'boom' });
    await expect(gateway.findSubscriptionOf('sur')).rejects.toBeInstanceOf(
      PaymentGatewayError,
    );
  });

  it('asks only for authorized subscriptions, the newest first', async () => {
    const { mp, gateway } = build();
    mp.on('GET /preapproval/search', 200, { results: [] });
    await gateway.findSubscriptionOf('sur');
    const url = mp.requests[0].url;
    expect(url).toContain('status=authorized');
    expect(url).toContain('sort=date_created');
  });
});
