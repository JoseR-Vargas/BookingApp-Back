// ===== PORT: THE PAYMENT PAGE OF A NEW BUSINESS =====
// A business born with the trial with a card (spec 35) is sent to the gateway to authorize it. The signup
// does not know about plans or gateways: it asks for the address. It runs INSIDE the scope of the new business.

export interface SignupCheckoutStarter {
  /**
   * Where the owner authorizes the card for `planId`, or null when it could not be created. NEVER
   * rejects: the business exists anyway and the owner chooses the plan from the panel.
   */
  start(input: { planId: string; email: string }): Promise<string | null>;
}

export const SIGNUP_CHECKOUT_STARTER = Symbol('SIGNUP_CHECKOUT_STARTER');
