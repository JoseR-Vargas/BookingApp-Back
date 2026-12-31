import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  EMAIL_SENDER,
  EmailSender,
} from '../../../email/application/ports/email-sender.port';
import { invitationEmail } from '../../../email/domain/invitation-email.template';
import { EnvPublicAppUrl } from '../../../email/infrastructure/env-public-app-url';
import {
  InvitationMailer,
  InvitationMessage,
} from '../../application/ports/invitation-mailer.port';

/**
 * Emails the invitation of the admin of a new business (spec 51). It never rejects: without mail
 * configured, without a public address or when the server fails it warns and answers false.
 */
@Injectable()
export class EmailInvitationMailer implements InvitationMailer {
  private readonly logger = new Logger(EmailInvitationMailer.name);
  private readonly appUrl = new EnvPublicAppUrl();

  constructor(@Inject(EMAIL_SENDER) private readonly sender: EmailSender) {}

  async send(message: InvitationMessage): Promise<boolean> {
    const base = this.appUrl.read();
    if (!base) {
      this.logger.warn(
        'PUBLIC_APP_URL is not set: the link of the invitation cannot be built.',
      );
      return false;
    }
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      this.logger.warn(
        `Mail is not configured: the invitation for "${message.businessName}" was not sent.`,
      );
      return false;
    }
    const { subject, html } = invitationEmail({
      adminName: message.adminName,
      businessName: message.businessName,
      activateUrl: `${base}/n/${encodeURIComponent(message.tenantSlug)}/activar?token=${encodeURIComponent(message.token)}`,
    });
    try {
      await this.sender.send({ to: message.to, subject, html });
      return true;
    } catch (error) {
      this.logger.warn(
        `The invitation for "${message.businessName}" could not be sent: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }
}
