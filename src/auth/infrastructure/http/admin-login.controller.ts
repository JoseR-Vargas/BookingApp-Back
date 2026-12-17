import {
  Req,
  Body,
  Controller,
  Delete,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Post,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  RateLimiter,
  RefundableRateLimiter,
} from '../../../shared/application/rate-limiter.port';
import { clientIp } from '../../../shared/infrastructure/http/client-ip';
import {
  consumeOrUnavailable,
  refundOrLog,
  retryAfterOrUnavailable,
} from '../../../shared/infrastructure/http/rate-limit.edge';
import {
  ADMIN_LOGIN_EMAIL_LIMITER,
  ADMIN_LOGIN_IP_LIMITER,
} from '../../application/ports/admin-login-limiter.port';
import { InvalidCredentialsError } from '../../domain/admin-user.errors';
import { LoginAdminUseCase } from '../../application/use-cases/login-admin.use-case';
import { LogoutAdminUseCase } from '../../application/use-cases/logout-admin.use-case';
import { PublicAdminUser, toPublicAdminUser } from './admin-user.presenter';
import { parseLoginInput } from './admin-user.input';
import { respondAuth } from './respond-auth';
import { isSecureRequest } from './session-cookie';
import {
  SESSION_COOKIE,
  readSessionToken,
  sessionCookieOptions,
} from './session-cookie';

const MAX_USER_AGENT = 200;

/** The 429 of an email or an IP with too many logins (spec 41). It never says whether it exists. */
export const ADMIN_LOGIN_LIMITED_MESSAGE =
  'Demasiados intentos. Probá de nuevo en unos minutos.';

/** The key of the per-email counter: the email trimmed and in lowercase. */
const emailKey = (email: unknown): string | null =>
  typeof email === 'string' ? email.trim().toLowerCase() : null;

/**
 * Login and logout. They are the only admin routes without the guard: the
 * first one is how a session starts, and the second works with whatever
 * cookie the browser holds.
 *
 * The login counts, in the shared counter (spec 41), every attempt of each
 * client IP (20 per 15 minutes) and the failed attempts of each email (5 per
 * 15 minutes). Past either limit it answers 429 with `Retry-After` BEFORE
 * checking the password, the same for an email that exists and one that does
 * not. The IP is checked first, so a blocked IP never counts a failure for an
 * email. When a counter cannot be reached it fails closed with 503.
 * Every attempt is reserved atomically before the password is checked and
 * given back when it did not fail: reading the count first and adding after a
 * failure let concurrent requests through (independent verification, spec 41).
 */
@Controller('admin/session')
export class AdminLoginController {
  private readonly logger = new Logger(AdminLoginController.name);

  constructor(
    private readonly login: LoginAdminUseCase,
    private readonly logout: LogoutAdminUseCase,
    @Inject(ADMIN_LOGIN_EMAIL_LIMITER)
    private readonly emailLimiter: RefundableRateLimiter,
    @Inject(ADMIN_LOGIN_IP_LIMITER) private readonly ipLimiter: RateLimiter,
  ) {}

  /** 429 with the wait of the counter that refused; 503 when it cannot be read. */
  private async tooMany(
    limiter: RateLimiter,
    key: string,
    response: Response,
  ): Promise<never> {
    const wait = await retryAfterOrUnavailable(limiter, key, this.logger);
    response.setHeader('Retry-After', String(Math.max(1, wait)));
    throw new HttpException(
      ADMIN_LOGIN_LIMITED_MESSAGE,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  @Post()
  @HttpCode(200)
  async enter(
    @Body() body: unknown,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ ok: true; user: PublicAdminUser }> {
    const ip = clientIp(request);
    if (!(await consumeOrUnavailable(this.ipLimiter, ip, this.logger))) {
      await this.tooMany(this.ipLimiter, ip, response);
    }
    const input = parseLoginInput(body);
    const key = emailKey(input.email);
    if (
      key !== null &&
      !(await consumeOrUnavailable(this.emailLimiter, key, this.logger))
    ) {
      await this.tooMany(this.emailLimiter, key, response);
    }
    const result = await this.login.execute({
      ...input,
      userAgent: userAgent?.slice(0, MAX_USER_AGENT),
    });
    const failed =
      !result.ok && result.error instanceof InvalidCredentialsError;
    if (key !== null && !failed) {
      await refundOrLog(this.emailLimiter, key, this.logger);
    }
    const outcome = respondAuth(result);
    response.cookie(
      SESSION_COOKIE,
      outcome.token,
      sessionCookieOptions(outcome.expiresAt, isSecureRequest(request)),
    );
    return { ok: true, user: toPublicAdminUser(outcome.user) };
  }

  @Delete()
  async leave(
    @Headers('cookie') cookie: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ ok: true }> {
    const token = readSessionToken(cookie);
    if (token) await this.logout.execute(token);
    response.clearCookie(
      SESSION_COOKIE,
      sessionCookieOptions(undefined, isSecureRequest(request)),
    );
    return { ok: true };
  }
}
