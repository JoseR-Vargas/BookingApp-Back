// ===== ERRORES DE PLANES Y COBRO =====
import { DomainError } from '../../shared/domain/domain-error';

/** A plan limit was reached; the message names the limit and the plan that solves it. */
export class PlanLimitReached extends DomainError {
  constructor(message: string) {
    super('forbidden', message);
  }
}

/** The subscription ended (canceled): the business takes no new bookings. */
export const SUBSCRIPTION_ENDED_MESSAGE =
  'La suscripción de este negocio terminó: no se aceptan reservas nuevas hasta que contrates un plan.';

export class SubscriptionEnded extends DomainError {
  constructor() {
    super('forbidden', SUBSCRIPTION_ENDED_MESSAGE);
  }
}

/** The business has no subscription to change. */
export class SubscriptionNotFound extends DomainError {
  constructor() {
    super('not-found', 'Este negocio no tiene una suscripción.');
  }
}

/** The requested change does not apply to the state of the subscription. */
export class InvalidSubscriptionTransition extends DomainError {
  constructor(message: string) {
    super('conflict', message);
  }
}

/** The plan does not exist or cannot be bought. */
export class InvalidPlan extends DomainError {
  constructor(message: string) {
    super('validation', message);
  }
}

/** A webhook arrived without a valid signature. */
export class InvalidWebhookSignature extends DomainError {
  constructor() {
    super('unauthorized', 'Firma de webhook inválida.');
  }
}

/** A webhook arrived with a valid signature but a body that cannot be understood. */
/** The subscription the owner brings back from the gateway is not one of this business. */
export class ForeignSubscription extends DomainError {
  constructor() {
    super('forbidden', 'Esa suscripción no pertenece a este negocio.');
  }
}

/** The owner already used the resume of this subscription: only the administrator can give another one (spec 36). */
export class ResumeLimitReached extends DomainError {
  constructor() {
    super(
      'forbidden',
      'Ya usaste tu reanudación. Si quieres seguir, contacta al administrador.',
    );
  }
}

/** The gateway did not do what the owner asked (stop or resume the charging): nothing changed here either. */
export class SubscriptionNotUpdated extends DomainError {
  constructor() {
    super(
      'unavailable',
      'No pudimos actualizar tu suscripción en Mercado Pago. No se cambió nada: inténtalo de nuevo en un momento. Si el problema sigue, puedes cancelarla desde tu cuenta de Mercado Pago, en Suscripciones.',
    );
  }
}

/** The gateway could not be asked right now: the owner can try again in a moment. */
export class GatewayUnavailable extends DomainError {
  constructor() {
    super(
      'unavailable',
      'No pudimos consultar a Mercado Pago ahora. Inténtalo de nuevo en un momento.',
    );
  }
}

export class InvalidPaymentEvent extends DomainError {
  constructor(message: string) {
    super('validation', message);
  }
}
