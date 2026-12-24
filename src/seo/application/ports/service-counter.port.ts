// ===== PUERTO: SERVICIOS DEL CATÁLOGO (spec 45) =====
// How many services the public catalog of the business in force offers. It
// runs INSIDE the scope of the business.

export interface ServiceCounter {
  /** The active services the booking page of the business shows. */
  countOffered(): Promise<number>;
}

export const SEO_SERVICE_COUNTER = Symbol('SEO_SERVICE_COUNTER');
