// ===== CASO DE USO: CANJEAR EL ENLACE DE LA INVITACIÓN =====
// The link of the invitation serves once, for 7 days, in its own business, until a new one revokes it
// (spec 51). It is claimed atomically: of two requests with the same link, one wins. It runs INSIDE the
// scope of the business of the request.
import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  AdminInvitation,
  isInvitationUsable,
} from '../../domain/admin-invitation';
import { InvalidInvitationLink } from '../../domain/invitation.errors';
import {
  ADMIN_INVITATION_STORE,
  AdminInvitationStore,
} from '../ports/admin-invitation-store.port';

@Injectable()
export class ClaimInvitationUseCase {
  constructor(
    @Inject(ADMIN_INVITATION_STORE)
    private readonly store: AdminInvitationStore,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(token: string): Promise<Result<AdminInvitation>> {
    const now = this.clock.now();
    const invitation =
      token === ''
        ? null
        : await this.store.findByTokenHash(this.tokens.hash(token));
    if (!invitation || !isInvitationUsable(invitation, now)) {
      return err(new InvalidInvitationLink());
    }
    if (!(await this.store.markUsed(invitation.id, now))) {
      return err(new InvalidInvitationLink());
    }
    return ok({ ...invitation, usedAt: now });
  }
}
