// ===== PORT: WHERE THE PAYER COMES BACK TO =====
export interface CheckoutReturn {
  /** The page of the panel of the business the gateway sends the payer back to, or undefined. */
  backUrl(tenant: { slug: string; isDefault?: boolean }): string | undefined;
}

export const CHECKOUT_RETURN = Symbol('CHECKOUT_RETURN');
