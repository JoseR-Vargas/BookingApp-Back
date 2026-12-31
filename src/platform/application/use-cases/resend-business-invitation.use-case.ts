// "Reenviar invitación" of the detail of a business (spec 51): a new link of 7 days for its admin; the
// earlier ones stop serving. The action leaves a trace in the log.
import { Inject, Injectable } from '@nestjs/common';
import { Result, err, ok } from '../../../shared/domain/result';
import { findBusiness } from '../../domain/platform-business';
import { PlatformBusinessNotFound } from '../../domain/platform.errors';
import { PlatformBusinessReader } from '../platform-business-reader';
import {
  BUSINESS_INVITATIONS,
  BusinessInvitations,
  SentInvitation,
} from '../ports/business-invitations.port';
import { PLATFORM_AUDIT, PlatformAudit } from '../ports/platform-audit.port';

@Injectable()
export class ResendBusinessInvitationUseCase {
  constructor(
    private readonly reader: PlatformBusinessReader,
    @Inject(BUSINESS_INVITATIONS)
    private readonly invitations: BusinessInvitations,
    @Inject(PLATFORM_AUDIT) private readonly audit: PlatformAudit,
  ) {}

  async execute(id: string): Promise<Result<SentInvitation>> {
    const business = findBusiness(await this.reader.list(), id);
    if (!business) return err(new PlatformBusinessNotFound());
    const resent = await this.invitations.resend({
      id: business.id,
      slug: business.slug,
      name: business.name,
    });
    if (!resent.ok) return resent;
    await this.audit.record({
      businessId: business.id,
      action: 'resend-invitation',
      from: null,
      to: null,
      detail: null,
    });
    return ok(resent.value);
  }
}
