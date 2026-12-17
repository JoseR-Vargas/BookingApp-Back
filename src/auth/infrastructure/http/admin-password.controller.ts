import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { RateLimiter } from '../../../shared/application/rate-limiter.port';
import {
  MAX_EMAIL_LENGTH,
  MAX_TOKEN_LENGTH,
  text,
} from '../../../shared/infrastructure/http/input-schemas';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import {
  consumeOrUnavailable,
  retryAfterOrUnavailable,
} from '../../../shared/infrastructure/http/rate-limit.edge';
import { respond } from '../../../shared/infrastructure/http/respond';
import { PASSWORD_FORGOT_LIMITER } from '../../application/ports/password-forgot-limiter.port';
import { RequestPasswordResetUseCase } from '../../application/use-cases/request-password-reset.use-case';
import { ResetAdminPasswordUseCase } from '../../application/use-cases/reset-admin-password.use-case';
import { MAX_PASSWORD_LENGTH } from '../../domain/admin-user.rules';

/** The 202 of every request for a link, whether the account exists or not. */
export const PASSWORD_FORGOT_ACCEPTED_MESSAGE =
  'Si el email tiene una cuenta, te enviamos un enlace para cambiar la contraseña.';

/** The 200 of a changed password. */
export const PASSWORD_RESET_DONE_MESSAGE =
  'Listo. Ya podés entrar con tu contraseña nueva.';

/** The 429 of an email that asked for too many links. */
export const PASSWORD_FORGOT_LIMITED_MESSAGE =
  'Demasiados intentos. Probá de nuevo en unos minutos.';

const forgotSchema = z.object({ email: text(MAX_EMAIL_LENGTH) });

const resetSchema = z.object({
  token: text(MAX_TOKEN_LENGTH),
  // The minimum length is a rule of the domain, with its own message.
  password: text(MAX_PASSWORD_LENGTH),
});

/**
 * "I forgot my password" of the business accounts (spec 42). Both routes are outside the admin
 * guard and run in the business of `X-Tenant`, like the login. The requests for a link count per
 * normalized email in the shared counter and fail closed (503) when it cannot be reached.
 */
@Controller('admin/password')
export class AdminPasswordController {
  private readonly logger = new Logger(AdminPasswordController.name);

  constructor(
    private readonly requestReset: RequestPasswordResetUseCase,
    private readonly resetPassword: ResetAdminPasswordUseCase,
    @Inject(PASSWORD_FORGOT_LIMITER) private readonly limiter: RateLimiter,
  ) {}

  @Post('forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  async forgot(
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ message: string }> {
    const { email } = parseInput(forgotSchema, body);
    const key = email.trim().toLowerCase();
    if (!(await consumeOrUnavailable(this.limiter, key, this.logger))) {
      const wait = await retryAfterOrUnavailable(
        this.limiter,
        key,
        this.logger,
      );
      response.setHeader('Retry-After', String(Math.max(1, wait)));
      throw new HttpException(
        PASSWORD_FORGOT_LIMITED_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    respond(await this.requestReset.execute(email));
    return { message: PASSWORD_FORGOT_ACCEPTED_MESSAGE };
  }

  @Post('reset')
  @HttpCode(HttpStatus.OK)
  async reset(@Body() body: unknown): Promise<{ message: string }> {
    const input = parseInput(resetSchema, body);
    respond(await this.resetPassword.execute(input));
    return { message: PASSWORD_RESET_DONE_MESSAGE };
  }
}
