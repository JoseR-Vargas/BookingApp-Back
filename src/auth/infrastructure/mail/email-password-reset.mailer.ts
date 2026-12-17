import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  EMAIL_SENDER,
  EmailSender,
} from '../../../email/application/ports/email-sender.port';
import {
  PUBLIC_APP_URL,
  PublicAppUrl,
} from '../../../email/application/ports/public-app-url.port';
import { passwordResetEmail } from '../../../email/domain/password-reset-email.template';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { TenantService } from '../../../tenancy/application/tenant.service';
import {
  PasswordResetMailer,
  PasswordResetMessage,
} from '../../application/ports/password-reset.ports';

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Mails the link to change the password (spec 42) through the existing mailer. The link goes to
 * the public address of the business (`<url>/n/<slug>/restablecer?token=...`). It is sent in the
 * background: the request does not wait for it, and a failure is only logged.
 */
@Injectable()
export class EmailPasswordResetMailer implements PasswordResetMailer {
  private readonly logger = new Logger(EmailPasswordResetMailer.name);

  constructor(
    @Inject(EMAIL_SENDER) private readonly sender: EmailSender,
    @Inject(PUBLIC_APP_URL) private readonly appUrl: PublicAppUrl,
    private readonly tenants: TenantService,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
  ) {}

  send(message: PasswordResetMessage): void {
    // The address and the business are read now, inside the request; the mail leaves later.
    const base = this.appUrl.read();
    const slug = this.context.current().slug;
    void this.deliver(message, base, slug).catch((error: unknown) =>
      this.logger.error(
        `The password reset link for "${slug}" could not be sent: ${reasonOf(error)}`,
      ),
    );
  }

  private async deliver(
    message: PasswordResetMessage,
    base: string | null,
    slug: string,
  ): Promise<void> {
    // Yield first, so not even the lookup of the business runs inside the request.
    await Promise.resolve();
    if (!base) {
      this.logger.warn(
        'PUBLIC_APP_URL is not set: the link to change the password cannot be built.',
      );
      return;
    }
    const tenant = await this.tenants.resolve(slug);
    const { subject, html } = passwordResetEmail({
      adminName: message.adminName,
      businessName: tenant.ok ? tenant.value.name : slug,
      resetUrl: `${base}/restablecer?token=${encodeURIComponent(message.token)}`,
    });
    await this.sender.send({ to: message.to, subject, html });
  }
}
