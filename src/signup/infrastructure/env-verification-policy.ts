import { Injectable } from '@nestjs/common';
import {
  SignupTrialMode,
  VerificationPolicy,
} from '../application/ports/verification-policy.port';

/**
 * `SIGNUP_TRIAL` = email (the default, spec 51) | card | off. `EMAIL_VERIFICATION=off` of the spec 34
 * still means off. Read at every call so a test can flip it.
 */
@Injectable()
export class EnvVerificationPolicy implements VerificationPolicy {
  mode(): SignupTrialMode {
    const chosen = (process.env.SIGNUP_TRIAL ?? '').trim().toLowerCase();
    if (chosen === 'card' || chosen === 'email' || chosen === 'off') {
      return chosen;
    }
    const legacy = (process.env.EMAIL_VERIFICATION ?? '').trim().toLowerCase();
    return legacy === 'off' ? 'off' : 'email';
  }
}
