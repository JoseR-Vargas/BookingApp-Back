// ===== GATEWAY CHOICE =====
// The gateway is chosen by configuration when the application starts (spec 23, 29). An unknown
// value fails at startup with a clear message: a typo must not silently run the fake gateway in
// production, and a real gateway without its credentials must not start half configured.
import { randomBytes } from 'node:crypto';
import { HttpPort } from '../application/ports/http.port';
import { PaymentGateway } from '../application/ports/payment-gateway.port';
import { FakePaymentGateway } from './fake/fake-payment.gateway';
import { FetchHttpClient } from './mercadopago/fetch-http.client';
import { MercadoPagoGateway } from './mercadopago/mercadopago.gateway';

type Env = Record<string, string | undefined>;

/** The values `PAYMENT_GATEWAY` accepts. A new provider adds its adapter and one entry here. */
export const SUPPORTED_PAYMENT_GATEWAYS = ['fake', 'mercadopago'] as const;

const DEV_WEBHOOK_SECRET = 'dev-only-fake-webhook-secret';
const DEFAULT_FAKE_CHECKOUT_URL = 'http://localhost:5173/plan/fake-checkout';

/** Logged at startup when production runs anything but Mercado Pago (spec 41). */
export const PRODUCTION_WITHOUT_MERCADOPAGO =
  'PAYMENT_GATEWAY is not "mercadopago" in production: paid plans cannot be charged';

export interface GatewayDependencies {
  /** The network; the tests pass a fake. */
  http?: HttpPort;
  /** Where the startup warnings go. */
  warn?: (message: string) => void;
}

const value = (env: Env, name: string): string => (env[name] ?? '').trim();

function required(env: Env, name: string): string {
  const found = value(env, name);
  if (!found) {
    throw new Error(`${name} is required when PAYMENT_GATEWAY=mercadopago.`);
  }
  return found;
}

/** Builds the gateway named by `PAYMENT_GATEWAY` (default `fake`). */
export function selectPaymentGateway(
  env: Env,
  deps: GatewayDependencies = {},
): PaymentGateway {
  const chosen = value(env, 'PAYMENT_GATEWAY') || 'fake';
  if (env.NODE_ENV === 'production' && chosen !== 'mercadopago') {
    deps.warn?.(PRODUCTION_WITHOUT_MERCADOPAGO);
  }
  if (chosen === 'mercadopago') {
    return new MercadoPagoGateway({
      accessToken: required(env, 'MERCADOPAGO_ACCESS_TOKEN'),
      webhookSecret: required(env, 'MERCADOPAGO_WEBHOOK_SECRET'),
      notificationUrl: value(env, 'MERCADOPAGO_NOTIFICATION_URL') || undefined,
      http: deps.http ?? new FetchHttpClient(),
    });
  }
  if (chosen !== 'fake') {
    throw new Error(
      `PAYMENT_GATEWAY="${chosen}" is not supported. Supported values: ${SUPPORTED_PAYMENT_GATEWAYS.join(', ')}.`,
    );
  }
  let secret = value(env, 'PAYMENT_WEBHOOK_SECRET');
  if (!secret && env.NODE_ENV === 'production') {
    // Never the public dev secret in production: anyone could sign a "payment". A random secret
    // nobody knows keeps the webhook closed; the simulated checkout simply cannot pay.
    deps.warn?.(
      'PAYMENT_GATEWAY is "fake" in production: no payment can be collected. Set PAYMENT_GATEWAY=mercadopago to charge for the plans.',
    );
    secret = randomBytes(32).toString('hex');
  }
  return new FakePaymentGateway({
    secret: secret || DEV_WEBHOOK_SECRET,
    checkoutBaseUrl:
      value(env, 'PAYMENT_FAKE_CHECKOUT_URL') || DEFAULT_FAKE_CHECKOUT_URL,
  });
}
