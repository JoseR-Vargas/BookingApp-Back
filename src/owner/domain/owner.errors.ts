import { DomainError } from '../../shared/domain/domain-error';

export const OWNER_MESSAGES = {
  emailTaken: 'Ya existe una cuenta de dueño con ese correo.',
  tooManyAttempts: 'Demasiados intentos. Espera unos minutos.',
} as const;

/** The email already belongs to an owner account. */
export class OwnerEmailTakenError extends DomainError {
  constructor() {
    super('conflict', OWNER_MESSAGES.emailTaken);
  }
}
