// ===== ADAPTADOR: LOS NEGOCIOS QUE CREA EL DUEÑO, CON EL ALTA =====
// The panel asks for a business and the signup provisions it (spec 51): the same use cases as the
// public signup, behind the port of the panel.
import { Injectable } from '@nestjs/common';
import { Result, ok } from '../../../shared/domain/result';
import { GetInvitationStatusUseCase } from '../../../signup/application/use-cases/get-invitation-status.use-case';
import { InviteBusinessUseCase } from '../../../signup/application/use-cases/invite-business.use-case';
import { ResendInvitationUseCase } from '../../../signup/application/use-cases/resend-invitation.use-case';
import {
  BusinessInvitations,
  NewBusinessDraft,
  SentInvitation,
} from '../../application/ports/business-invitations.port';
import { PlatformInvitation } from '../../domain/platform-business';

@Injectable()
export class SignupBusinessInvitations implements BusinessInvitations {
  constructor(
    private readonly inviteBusiness: InviteBusinessUseCase,
    private readonly resendInvitation: ResendInvitationUseCase,
    private readonly invitationStatus: GetInvitationStatusUseCase,
  ) {}

  async invite(
    draft: NewBusinessDraft,
  ): Promise<Result<SentInvitation & { businessId: string }>> {
    const invited = await this.inviteBusiness.execute(draft);
    if (!invited.ok) return invited;
    return ok({
      businessId: invited.value.tenant.id,
      invitation: {
        pending: true,
        expiresAt: invited.value.invitation.expiresAt,
      },
      invitationSent: invited.value.invitationSent,
    });
  }

  async resend(business: {
    id: string;
    slug: string;
    name: string;
  }): Promise<Result<SentInvitation>> {
    const resent = await this.resendInvitation.execute(business);
    if (!resent.ok) return resent;
    return ok({
      invitation: {
        pending: true,
        expiresAt: resent.value.invitation.expiresAt,
      },
      invitationSent: resent.value.invitationSent,
    });
  }

  statusOf(business: {
    id: string;
    slug: string;
  }): Promise<PlatformInvitation> {
    return this.invitationStatus.execute(business);
  }
}
