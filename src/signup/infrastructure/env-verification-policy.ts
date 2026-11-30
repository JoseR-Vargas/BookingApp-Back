import { Injectable } from '@nestjs/common';
import { VerificationPolicy } from '../application/ports/verification-policy.port';

/**
 * On unless `EMAIL_VERIFICATION=off` (development and tests, where there is no mail to confirm).
 * Read at every call so a test can flip it.
 */
@Injectable()
export class EnvVerificationPolicy implements VerificationPolicy {
  enforced(): boolean {
    return (
      (process.env.EMAIL_VERIFICATION ?? '').trim().toLowerCase() !== 'off'
    );
  }
}
