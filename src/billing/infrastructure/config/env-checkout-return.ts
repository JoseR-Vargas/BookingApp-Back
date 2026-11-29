import { CheckoutReturn } from '../../application/ports/checkout-return.port';

type Env = Record<string, string | undefined>;

/**
 * The panel of the business, under `PAYMENT_BACK_URL` (or `PUBLIC_APP_URL`). Nothing when neither is
 * set: the gateway then keeps the payer on its own page.
 */
export class EnvCheckoutReturn implements CheckoutReturn {
  constructor(private readonly env: Env = process.env) {}

  backUrl(tenant: { slug: string; isDefault?: boolean }): string | undefined {
    const base = (this.env.PAYMENT_BACK_URL ?? this.env.PUBLIC_APP_URL ?? '')
      .trim()
      .replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) return undefined;
    return tenant.isDefault
      ? `${base}/admin/config`
      : `${base}/n/${tenant.slug}/admin/config`;
  }
}
