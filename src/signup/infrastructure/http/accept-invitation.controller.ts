import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from '../../../auth/domain/admin-user.rules';
import {
  MAX_TOKEN_LENGTH,
  text,
} from '../../../shared/infrastructure/http/input-schemas';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import { respond } from '../../../shared/infrastructure/http/respond';
import { AcceptInvitationUseCase } from '../../application/use-cases/accept-invitation.use-case';
import { INVITATION_MESSAGES } from '../../domain/invitation.errors';

/** `{ token, password }`: a token within its cap and a password of 10 to 128 characters (spec 51). */
const acceptSchema = z.object({
  token: text(MAX_TOKEN_LENGTH),
  password: text(MAX_PASSWORD_LENGTH).min(MIN_PASSWORD_LENGTH),
});

/**
 * The page `/n/<slug>/activar` of the admin of a business created by the owner of the system (spec
 * 51). Outside the admin guard (the admin has no password yet), in the business of `X-Tenant` like the
 * login: the tenant middleware lets `/api/admin/*` through even while the business is closed.
 */
@Controller('admin/invitation')
export class AcceptInvitationController {
  constructor(private readonly accept: AcceptInvitationUseCase) {}

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  async acceptInvitation(@Body() body: unknown): Promise<{ message: string }> {
    const input = parseInput(acceptSchema, body);
    respond(
      await this.accept.execute({
        token: input.token,
        password: input.password,
      }),
    );
    return { message: INVITATION_MESSAGES.done };
  }
}
