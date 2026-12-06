// The owner of the system lets a business undo one more cancellation (spec 36). A business can resume a
// cancellation once by itself; for more it contacts the administrator, who grants it here. The grant adds one
// to what was left and leaves a trace in the log of the system. It never touches the payment gateway.
import { Inject, Injectable } from '@nestjs/common';
import {
  SUBSCRIPTION_ADMINISTRATOR,
  SubscriptionAdministrator,
} from '../../../billing/application/ports/subscription-administrator.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { PlatformBusiness, findBusiness } from '../../domain/platform-business';
import {
  BusinessHasNoSubscription,
  PlatformBusinessNotFound,
} from '../../domain/platform.errors';
import { PlatformBusinessReader } from '../platform-business-reader';
import { PLATFORM_AUDIT, PlatformAudit } from '../ports/platform-audit.port';

@Injectable()
export class AllowResumeUseCase {
  constructor(
    private readonly reader: PlatformBusinessReader,
    @Inject(SUBSCRIPTION_ADMINISTRATOR)
    private readonly subscriptions: SubscriptionAdministrator,
    @Inject(PLATFORM_AUDIT) private readonly audit: PlatformAudit,
  ) {}

  async execute(id: string): Promise<Result<PlatformBusiness>> {
    const business = findBusiness(await this.reader.list(), id);
    if (!business) return err(new PlatformBusinessNotFound());
    const left = await this.subscriptions.grantResume(business.id);
    if (left === null) return err(new BusinessHasNoSubscription());
    await this.audit.record({
      businessId: business.id,
      action: 'allow-resume',
      from: null,
      to: null,
      detail: `ahora puede reanudar ${left} ${left === 1 ? 'vez' : 'veces'}`,
    });
    const updated = findBusiness(await this.reader.list(), business.id);
    return updated ? ok(updated) : err(new PlatformBusinessNotFound());
  }
}
