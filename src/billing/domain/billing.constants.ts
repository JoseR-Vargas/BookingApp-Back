/** How long a payment covers when the gateway does not say (monthly billing, spec 23). */
export const BILLING_PERIOD_DAYS = 30;

/**
 * An `active` subscription whose period ended this many days ago reads `past_due` (spec 31): the
 * charge of the gateway and its notice take a few hours.
 */
export const LATE_AFTER_DAYS = 1;

/**
 * ... and this many days after, `canceled`: the gateway retries a rejected charge up to 4 times in a
 * window of 10 days, and the day of margin comes first.
 */
export const CANCEL_AFTER_DAYS = 11;
