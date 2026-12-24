// ===== NEGOCIO INDEXABLE (spec 45) =====
// A business goes into the sitemap only when its page can take bookings: a
// page that does not let the visitor book is useless to who comes from Google.

/** What the sitemap knows about a business to decide whether it is listed. */
export interface BusinessIndexFacts {
  slug: string;
  /** `tenant.status === 'active'` (not suspended). */
  active: boolean;
  /** The default business (`principal`) stays out of Google. */
  isDefault: boolean;
  /** `TenantAccessGate.isOpen(tenant)`: verified email, trial in force or paid plan. */
  accessOpen: boolean;
  /** `trialStatusOf(...).blocked`: the trial ran out of time or bookings. */
  trialBlocked: boolean;
  /** How many services the public catalog offers. */
  serviceCount: number;
}

/** Whether the page of the business is listed in the sitemap. */
export const isIndexable = (facts: BusinessIndexFacts): boolean =>
  facts.active &&
  !facts.isDefault &&
  facts.accessOpen &&
  !facts.trialBlocked &&
  facts.serviceCount > 0;
