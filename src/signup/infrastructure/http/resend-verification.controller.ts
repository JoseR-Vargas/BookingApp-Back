import {
  BadRequestException,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import type { AdminRequest } from '../../../auth/infrastructure/http/admin-actor';
import { Roles } from '../../../auth/infrastructure/http/roles.decorator';
import { respond } from '../../../shared/infrastructure/http/respond';
import {
  ResendVerificationUseCase,
  TooManyVerificationLinks,
} from '../../application/use-cases/resend-verification.use-case';

/** "Send me the link again" of the panel (spec 34). Owner only; the link goes to the email of the account. */
@Controller('admin/email')
@UseGuards(AdminAuthGuard)
@Roles('owner')
export class ResendVerificationController {
  constructor(private readonly resend: ResendVerificationUseCase) {}

  @Post('resend')
  @HttpCode(200)
  async send(@Req() request: AdminRequest): Promise<{ ok: true }> {
    const actor = request.adminActor;
    if (actor?.kind !== 'session') {
      throw new BadRequestException(
        'Entra con tu cuenta para pedir el enlace.',
      );
    }
    const result = await this.resend.execute({
      email: actor.user.email,
      adminName: actor.user.name,
    });
    if (!result.ok && result.error instanceof TooManyVerificationLinks) {
      throw new HttpException(
        result.error.message,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    respond(result);
    return { ok: true };
  }
}
