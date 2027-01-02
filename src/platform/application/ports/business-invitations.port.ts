// ===== PUERTO: LOS NEGOCIOS QUE CREA EL DUEÑO =====
// The owner of the system creates a business and invites its admin by email (spec 51). The panel does
// not know how a business is provisioned: it asks. `invite` and `resend` run outside any business;
// the adapter opens the scope of each business itself.
import { Result } from '../../../shared/domain/result';
import { PlatformInvitation } from '../../domain/platform-business';

/** What the owner typed (untrusted): the fields of the public signup without password nor plan. */
export interface NewBusinessDraft {
  businessName: unknown;
  adminName: unknown;
  email: unknown;
  slug?: unknown;
  /** Required by the rules, whatever the public signup accepts (spec 60). */
  country?: unknown;
}

/** An invitation that was issued, and whether its email left. */
export interface SentInvitation {
  invitation: PlatformInvitation;
  invitationSent: boolean;
}

export interface BusinessInvitations {
  /** Creates the business with the provisioning of the signup and emails the invitation. */
  invite(
    draft: NewBusinessDraft,
  ): Promise<Result<SentInvitation & { businessId: string }>>;
  /** A new link for the admin; the earlier ones stop serving. */
  resend(business: {
    id: string;
    slug: string;
    name: string;
  }): Promise<Result<SentInvitation>>;
  /** Whether the invitation of the business is pending, and until when. */
  statusOf(business: { id: string; slug: string }): Promise<PlatformInvitation>;
}

export const BUSINESS_INVITATIONS = Symbol('BUSINESS_INVITATIONS');
