import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ADMIN_USER_READER,
  AdminUserReader,
} from '../../../auth/application/ports/admin-user.reader';
import {
  EMAIL_SENDER,
  EmailSender,
} from '../../../email/application/ports/email-sender.port';
import {
  PUBLIC_APP_URL,
  PublicAppUrl,
} from '../../../email/application/ports/public-app-url.port';
import { paymentFailedEmail } from '../../../email/domain/payment-failed-email.template';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { PaymentFailureNotifier } from '../../application/ports/payment-failure-notifier.port';
import { PlanId, planById } from '../../domain/plans';

/** Emails the active owners of the business (inside its scope) that the charge of its plan failed. */
@Injectable()
export class EmailPaymentFailureNotifier implements PaymentFailureNotifier {
  private readonly logger = new Logger(EmailPaymentFailureNotifier.name);

  constructor(
    @Inject(ADMIN_USER_READER) private readonly users: AdminUserReader,
    @Inject(EMAIL_SENDER) private readonly sender: EmailSender,
    @Inject(PUBLIC_APP_URL) private readonly appUrl: PublicAppUrl,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
    private readonly tenants: TenantService,
  ) {}

  async notify(failure: { planId: PlanId }): Promise<void> {
    const slug = this.context.current().slug;
    const resolved = await this.tenants.resolve(slug);
    const businessName = resolved.ok ? resolved.value.name : slug;
    const base = this.appUrl.read();
    const owners = (await this.users.list()).filter(
      (user) => user.role === 'owner' && user.active,
    );
    for (const owner of owners) {
      const { subject, html } = paymentFailedEmail({
        adminName: owner.name,
        businessName,
        planName: planById(failure.planId).name,
        planUrl: base ? `${base}/admin/config` : null,
      });
      try {
        await this.sender.send({ to: owner.email, subject, html });
      } catch (error) {
        // One mailbox that fails must not stop the others, nor undo the payment event.
        this.logger.warn(
          `Could not tell an owner that the charge failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      }
    }
  }
}
