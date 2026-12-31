// The owner of the system adds a business from `/owner/negocios` (spec 51): it is created with the
// provisioning of the signup and its admin is invited by email. The action leaves a trace in the log.
import { Inject, Injectable } from '@nestjs/common';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  PlatformBusiness,
  PlatformInvitation,
  findBusiness,
} from '../../domain/platform-business';
import { PlatformBusinessNotFound } from '../../domain/platform.errors';
import { PlatformBusinessReader } from '../platform-business-reader';
import {
  BUSINESS_INVITATIONS,
  BusinessInvitations,
  NewBusinessDraft,
} from '../ports/business-invitations.port';
import { PLATFORM_AUDIT, PlatformAudit } from '../ports/platform-audit.port';

export interface AddedBusiness {
  business: PlatformBusiness;
  invitation: PlatformInvitation;
  invitationSent: boolean;
}

@Injectable()
export class AddBusinessUseCase {
  constructor(
    @Inject(BUSINESS_INVITATIONS)
    private readonly invitations: BusinessInvitations,
    private readonly reader: PlatformBusinessReader,
    @Inject(PLATFORM_AUDIT) private readonly audit: PlatformAudit,
  ) {}

  async execute(draft: NewBusinessDraft): Promise<Result<AddedBusiness>> {
    const invited = await this.invitations.invite(draft);
    if (!invited.ok) return invited;
    const business = findBusiness(
      await this.reader.list(),
      invited.value.businessId,
    );
    if (!business) return err(new PlatformBusinessNotFound());
    await this.audit.record({
      businessId: business.id,
      action: 'add-business',
      from: null,
      to: null,
      detail: business.slug,
    });
    return ok({
      business,
      invitation: invited.value.invitation,
      invitationSent: invited.value.invitationSent,
    });
  }
}
