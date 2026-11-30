// ===== PORT: DOES THE PUBLIC SIDE OF THE BUSINESS ANSWER? =====
// A business whose trial is over, or whose plan stopped being paid, does not answer the public (spec
// 32). The tenancy does not know about plans: it asks. It runs INSIDE the scope of the business.
import { Tenant } from '../../domain/tenant';

export interface TenantAccessGate {
  /** Whether the public routes of the business answer. */
  isOpen(tenant: Tenant): Promise<boolean>;
}

export const TENANT_ACCESS_GATE = Symbol('TENANT_ACCESS_GATE');
