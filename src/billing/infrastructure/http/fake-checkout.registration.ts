// ===== REGISTRO DEL PAGO SIMULADO =====
// Whether the simulated checkout exists (spec 41): only with the fake gateway and never in
// production. Anywhere else its route is not registered, so it answers 404.
import { Type } from '@nestjs/common';
import { FakeCheckoutController } from './fake-checkout.controller';

type Env = Record<string, string | undefined>;

/** True with `PAYMENT_GATEWAY=fake` (or unset, its default) outside production. */
export function isFakeCheckoutEnabled(env: Env): boolean {
  const gateway = (env.PAYMENT_GATEWAY ?? '').trim() || 'fake';
  return gateway === 'fake' && env.NODE_ENV !== 'production';
}

/** The controllers of the simulated checkout for `env`: none unless it is enabled. */
export function fakeCheckoutControllers(env: Env): Type[] {
  return isFakeCheckoutEnabled(env) ? [FakeCheckoutController] : [];
}
