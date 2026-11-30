import { DomainError } from '../../shared/domain/domain-error';

export const VERIFICATION_MESSAGES = {
  emailUsed:
    'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
  disposable: 'Usa un correo que sea tuyo: ese servicio no se acepta.',
  invalidLink:
    'El enlace no es válido o ya venció. Pide uno nuevo desde tu panel.',
  alreadyVerified: 'Tu correo ya está confirmado.',
  tooManyResends: 'Pediste demasiados enlaces. Inténtalo de nuevo en una hora.',
} as const;

/** The mailbox already took its trial: a second business with it is refused. */
export class TrialEmailAlreadyUsed extends DomainError {
  constructor() {
    super('conflict', VERIFICATION_MESSAGES.emailUsed);
  }
}

/** The address belongs to a service of throwaway mailboxes. */
export class DisposableEmail extends DomainError {
  constructor() {
    super('validation', VERIFICATION_MESSAGES.disposable);
  }
}

/** The link does not exist, expired or was already used. */
export class InvalidVerificationLink extends DomainError {
  constructor() {
    super('validation', VERIFICATION_MESSAGES.invalidLink);
  }
}

export class EmailAlreadyVerified extends DomainError {
  constructor() {
    super('conflict', VERIFICATION_MESSAGES.alreadyVerified);
  }
}
