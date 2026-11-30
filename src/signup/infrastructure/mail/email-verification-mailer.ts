import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  EMAIL_SENDER,
  EmailSender,
} from '../../../email/application/ports/email-sender.port';
import { verifyEmailEmail } from '../../../email/domain/verify-email.template';
import { EnvPublicAppUrl } from '../../../email/infrastructure/env-public-app-url';
import {
  VerificationMailer,
  VerificationMessage,
} from '../../application/ports/verification-mailer.port';

/**
 * Emails the link of confirmation (spec 34). It never rejects: without mail configured or a public
 * address it only warns, and the owner can ask for the link again from the panel.
 */
@Injectable()
export class EmailVerificationMailer implements VerificationMailer {
  private readonly logger = new Logger(EmailVerificationMailer.name);
  private readonly appUrl = new EnvPublicAppUrl();

  constructor(@Inject(EMAIL_SENDER) private readonly sender: EmailSender) {}

  async send(message: VerificationMessage): Promise<void> {
    const base = this.appUrl.read();
    if (!base) {
      this.logger.warn(
        'PUBLIC_APP_URL is not set: the link to confirm the email cannot be built.',
      );
      return;
    }
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      this.logger.warn(
        `Mail is not configured: the confirmation for "${message.businessName}" was not sent.`,
      );
      return;
    }
    const { subject, html } = verifyEmailEmail({
      adminName: message.adminName,
      businessName: message.businessName,
      verifyUrl: `${base}/verificar?token=${encodeURIComponent(message.token)}`,
    });
    try {
      await this.sender.send({ to: message.to, subject, html });
    } catch (error) {
      this.logger.warn(
        `The confirmation for "${message.businessName}" could not be sent: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
