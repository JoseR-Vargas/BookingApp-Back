/** Test-only doubles of the password reset (spec 42). */
import {
  PasswordResetMailer,
  PasswordResetMessage,
} from './application/ports/password-reset.ports';

/** A mailer that records what it would send. */
export class RecordingPasswordResetMailer implements PasswordResetMailer {
  readonly sent: PasswordResetMessage[] = [];

  send(message: PasswordResetMessage): void {
    this.sent.push({ ...message });
  }
}
