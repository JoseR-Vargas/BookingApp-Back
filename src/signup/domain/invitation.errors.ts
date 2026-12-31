// The failures of the invitation of the admin of a business (spec 51). The messages are in Spanish:
// the admin and the owner of the system read them.
import { DomainError } from '../../shared/domain/domain-error';

export const INVITATION_MESSAGES = {
  invalidLink:
    'El enlace no es válido o ya venció. Pide uno nuevo al administrador de BookingApp.',
  accepted: 'La invitación ya fue aceptada.',
  none: 'Este negocio no tiene una invitación pendiente.',
  done: 'Listo. Ya puedes entrar a tu negocio.',
} as const;

/** The link is unknown, expired, used, revoked or of another business. One message for every cause. */
export class InvalidInvitationLink extends DomainError {
  constructor() {
    super('validation', INVITATION_MESSAGES.invalidLink);
  }
}

/** The admin already chose the password: there is nothing to send again. */
export class InvitationAlreadyAccepted extends DomainError {
  constructor() {
    super('conflict', INVITATION_MESSAGES.accepted);
  }
}

/** The business was not created by the owner of the system: it has no invitation. */
export class NoPendingInvitation extends DomainError {
  constructor() {
    super('conflict', INVITATION_MESSAGES.none);
  }
}
