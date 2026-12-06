import { PlanPrices } from '../../application/ports/plan-prices.port';
import { PlanId } from '../../domain/plans';

type Env = Record<string, string | undefined>;

/** The variable that holds the monthly price of each paid plan. */
export const PLAN_PRICE_VARIABLES: Partial<Record<PlanId, string>> = {
  pro: 'PLAN_PRICE_PRO',
  negocio: 'PLAN_PRICE_NEGOCIO',
};

export const DEFAULT_PAYMENT_CURRENCY = 'UYU';

const parsePrice = (raw: string | undefined): number | null => {
  const value = Number((raw ?? '').trim());
  return raw !== undefined &&
    raw.trim() !== '' &&
    Number.isFinite(value) &&
    value > 0
    ? value
    : null;
};

/** Prices from `PLAN_PRICE_PRO` and `PLAN_PRICE_NEGOCIO`, in `PAYMENT_CURRENCY` (default UYU). */
export class EnvPlanPrices implements PlanPrices {
  readonly currency: string;

  constructor(private readonly env: Env = process.env) {
    this.currency =
      (env.PAYMENT_CURRENCY ?? '').trim().toUpperCase() ||
      DEFAULT_PAYMENT_CURRENCY;
  }

  priceOf(planId: PlanId): number | null {
    const variable = PLAN_PRICE_VARIABLES[planId];
    return variable ? parsePrice(this.env[variable]) : null;
  }
}

/**
 * The prices, checked when the application starts: a gateway that really charges must not start
 * with a plan that has no price. The fake gateway does not charge, so it needs none.
 */
export function createPlanPrices(env: Env = process.env): EnvPlanPrices {
  const prices = new EnvPlanPrices(env);
  if ((env.PAYMENT_GATEWAY ?? '').trim() === 'mercadopago') {
    for (const [planId, variable] of Object.entries(PLAN_PRICE_VARIABLES)) {
      if (prices.priceOf(planId as PlanId) === null) {
        throw new Error(
          `${variable} must be a positive number when PAYMENT_GATEWAY=mercadopago.`,
        );
      }
    }
  }
  return prices;
}
