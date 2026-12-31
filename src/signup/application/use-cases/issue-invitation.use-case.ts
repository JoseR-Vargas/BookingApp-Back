// ===== CASO DE USO: ENVIAR LA INVITACIÓN =====
// A new link of 7 days for the admin of a business, revoking the ones it had, and the email that
// carries it (spec 51). Used when the business is created and by "Reenviar invitación". It runs INSIDE
// the scope of the business.
import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { newAdminInvitation } from '../../domain/admin-invitation';
import {
  ADMIN_INVITATION_STORE,
  AdminInvitationStore,
} from '../ports/admin-invitation-store.port';
import {
  INVITATION_MAILER,
  InvitationMailer,
} from '../ports/invitation-mailer.port';

export interface InvitationRecipient {
  adminUserId: string;
  to: string;
  adminName: string;
  businessName: string;
  tenantSlug: string;
}

/** The link that was issued, and whether its email left. */
export interface IssuedInvitation {
  invitation: { expiresAt: Date };
  invitationSent: boolean;
}

@Injectable()
export class IssueInvitationUseCase {
  constructor(
    @Inject(ADMIN_INVITATION_STORE)
    private readonly store: AdminInvitationStore,
    @Inject(INVITATION_MAILER) private readonly mailer: InvitationMailer,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(recipient: InvitationRecipient): Promise<IssuedInvitation> {
    const now = this.clock.now();
    await this.store.revokeAllOfUser(recipient.adminUserId, now);
    const { token, tokenHash } = this.tokens.issue();
    const invitation = newAdminInvitation(
      recipient.adminUserId,
      tokenHash,
      now,
    );
    await this.store.create(invitation);
    const invitationSent = await this.mailer.send({
      to: recipient.to,
      adminName: recipient.adminName,
      businessName: recipient.businessName,
      tenantSlug: recipient.tenantSlug,
      token,
    });
    return { invitation: { expiresAt: invitation.expiresAt }, invitationSent };
  }
}
