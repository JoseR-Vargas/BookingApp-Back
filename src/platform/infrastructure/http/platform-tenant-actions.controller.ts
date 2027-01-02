// The actions of the owner of the system on a business (spec 25): suspend it,
// reactivate it, extend its trial or change its plan or country by hand. Every action
// leaves a trace in the log of the system.

import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { respond } from '../../../shared/infrastructure/http/respond';
import { AllowResumeUseCase } from '../../application/use-cases/allow-resume.use-case';
import { ChangeCountryUseCase } from '../../application/use-cases/change-country.use-case';
import { ChangePlanUseCase } from '../../application/use-cases/change-plan.use-case';
import { DeleteBusinessUseCase } from '../../application/use-cases/delete-business.use-case';
import { ExtendTrialUseCase } from '../../application/use-cases/extend-trial.use-case';
import { ReactivateBusinessUseCase } from '../../application/use-cases/reactivate-business.use-case';
import { SuspendBusinessUseCase } from '../../application/use-cases/suspend-business.use-case';
import { ResendBusinessInvitationUseCase } from '../../application/use-cases/resend-business-invitation.use-case';
import { PlatformAccessGuard } from './platform-access.guard';
import {
  PlatformBusinessJson,
  PlatformInvitationJson,
  toBusinessJson,
  toInvitationJson,
} from './platform.presenter';

@Controller('platform/tenants')
@UseGuards(PlatformAccessGuard)
export class PlatformTenantActionsController {
  constructor(
    private readonly suspend: SuspendBusinessUseCase,
    private readonly reactivate: ReactivateBusinessUseCase,
    private readonly extendTrial: ExtendTrialUseCase,
    private readonly changePlan: ChangePlanUseCase,
    private readonly changeCountry: ChangeCountryUseCase,
    private readonly allowResume: AllowResumeUseCase,
    private readonly deleteBusiness: DeleteBusinessUseCase,
    private readonly resendInvitation: ResendBusinessInvitationUseCase,
  ) {}

  /** "Reenviar invitación" (spec 51): a new link of 7 days; the earlier ones stop serving. */
  @Post(':id/invitation')
  @HttpCode(200)
  async resendInvitationOfBusiness(@Param('id') id: string): Promise<{
    invitation: PlatformInvitationJson;
    invitationSent: boolean;
  }> {
    const resent = respond(await this.resendInvitation.execute(id));
    return {
      invitation: toInvitationJson(resent.invitation),
      invitationSent: resent.invitationSent,
    };
  }

  /** Suspends the business: its own routes answer 403 and nothing is deleted. */
  @Post(':id/suspend')
  @HttpCode(200)
  async suspendBusiness(
    @Param('id') id: string,
  ): Promise<{ business: PlatformBusinessJson }> {
    return {
      business: toBusinessJson(respond(await this.suspend.execute(id))),
    };
  }

  /** Reactivates the business: it answers requests again. */
  @Post(':id/reactivate')
  @HttpCode(200)
  async reactivateBusiness(
    @Param('id') id: string,
  ): Promise<{ business: PlatformBusinessJson }> {
    return {
      business: toBusinessJson(respond(await this.reactivate.execute(id))),
    };
  }

  /** Extends the trial of the business with the days of the body. */
  @Post(':id/trial')
  @HttpCode(200)
  async extendTrialOfBusiness(
    @Param('id') id: string,
    @Body() body: { days?: unknown } | undefined,
  ): Promise<{ business: PlatformBusinessJson }> {
    return {
      business: toBusinessJson(
        respond(await this.extendTrial.execute(id, body?.days)),
      ),
    };
  }

  /** Lets the business undo one more cancellation (spec 36): its owner used the resume and asked for another. */
  @Post(':id/resume')
  @HttpCode(200)
  async allowResumeOfBusiness(
    @Param('id') id: string,
  ): Promise<{ business: PlatformBusinessJson }> {
    return {
      business: toBusinessJson(respond(await this.allowResume.execute(id))),
    };
  }

  /** Changes the plan of the business by hand: no gateway, no charge. */
  @Post(':id/plan')
  @HttpCode(200)
  async changePlanOfBusiness(
    @Param('id') id: string,
    @Body() body: { planId?: unknown } | undefined,
  ): Promise<{ business: PlatformBusinessJson }> {
    return {
      business: toBusinessJson(
        respond(await this.changePlan.execute(id, body?.planId)),
      ),
    };
  }

  /** Corrects the country of a business without bookings (spec 60). */
  @Patch(':id/country')
  async changeCountryOfBusiness(
    @Param('id') id: string,
    @Body() body: { country?: unknown } | undefined,
  ): Promise<{ business: PlatformBusinessJson }> {
    return {
      business: toBusinessJson(
        respond(await this.changeCountry.execute(id, body?.country)),
      ),
    };
  }

  /**
   * Deletes the business and everything of it: its bookings, the data of its
   * clients, its catalog, its users and its subscription. The body must carry
   * the slug of the business, so a slip of the mouse does not erase a year of
   * bookings.
   */
  @Delete(':id')
  @HttpCode(200)
  async deleteBusinessOfBusiness(
    @Param('id') id: string,
    @Body() body: { confirm?: unknown } | undefined,
  ): Promise<{ deleted: { id: string; slug: string; name: string } }> {
    return {
      deleted: respond(await this.deleteBusiness.execute(id, body?.confirm)),
    };
  }
}
