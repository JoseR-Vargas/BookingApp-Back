import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Req,
  Post,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { clientIp } from '../../../shared/infrastructure/http/client-ip';
import { parseLoginInput } from '../../../auth/infrastructure/http/admin-user.input';
import { respondAuth } from '../../../auth/infrastructure/http/respond-auth';
import {
  isSecureRequest,
  readCookie,
  sessionCookieOptions,
} from '../../../auth/infrastructure/http/session-cookie';
import { RateLimiter } from '../../../shared/application/rate-limiter.port';
import { consumeOrUnavailable } from '../../../shared/infrastructure/http/rate-limit.edge';
import { AuthenticateOwnerSessionUseCase } from '../../application/use-cases/authenticate-owner-session.use-case';
import { LoginOwnerUseCase } from '../../application/use-cases/login-owner.use-case';
import { LogoutOwnerUseCase } from '../../application/use-cases/logout-owner.use-case';
import { OWNER_LOGIN_LIMITER } from '../../application/ports/owner-session.ports';
import { OWNER_MESSAGES } from '../../domain/owner.errors';
import { OwnerUser } from '../../domain/owner-user';

/** The cookie of the owner. It is not the cookie of a business: they never open each other's routes. */
export const OWNER_COOKIE = 'owner_session';

interface PublicOwner {
  id: string;
  email: string;
}

const toPublic = (owner: OwnerUser): PublicOwner => ({
  id: owner.id,
  email: owner.email,
});

/** Login, session and logout of the owner of the platform (spec 27). */
@Controller('owner/session')
export class OwnerSessionController {
  private readonly logger = new Logger(OwnerSessionController.name);

  constructor(
    private readonly login: LoginOwnerUseCase,
    private readonly logout: LogoutOwnerUseCase,
    private readonly authenticate: AuthenticateOwnerSessionUseCase,
    @Inject(OWNER_LOGIN_LIMITER) private readonly limiter: RateLimiter,
  ) {}

  @Post()
  @HttpCode(200)
  async enter(
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ ok: true; owner: PublicOwner }> {
    // A login whose attempts cannot be counted fails closed with 503 (spec 41).
    if (
      !(await consumeOrUnavailable(
        this.limiter,
        clientIp(request),
        this.logger,
      ))
    ) {
      throw new HttpException(
        OWNER_MESSAGES.tooManyAttempts,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const outcome = respondAuth(
      await this.login.execute(parseLoginInput(body)),
    );
    response.cookie(
      OWNER_COOKIE,
      outcome.token,
      sessionCookieOptions(outcome.expiresAt, isSecureRequest(request)),
    );
    return { ok: true, owner: toPublic(outcome.user) };
  }

  @Get()
  async current(
    @Headers('cookie') cookie: string | undefined,
  ): Promise<{ ok: true; owner: PublicOwner }> {
    const owner = respondAuth(
      await this.authenticate.execute(readCookie(cookie, OWNER_COOKIE)),
    );
    return { ok: true, owner: toPublic(owner) };
  }

  @Delete()
  async leave(
    @Headers('cookie') cookie: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ ok: true }> {
    const token = readCookie(cookie, OWNER_COOKIE);
    if (token) await this.logout.execute(token);
    response.clearCookie(
      OWNER_COOKIE,
      sessionCookieOptions(undefined, isSecureRequest(request)),
    );
    return { ok: true };
  }
}
