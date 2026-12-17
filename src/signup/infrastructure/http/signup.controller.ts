import {
  Body,
  Controller,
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
import {
  PublicAdminUser,
  toPublicAdminUser,
} from '../../../auth/infrastructure/http/admin-user.presenter';
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  isSecureRequest,
} from '../../../auth/infrastructure/http/session-cookie';
import { respond } from '../../../shared/infrastructure/http/respond';
import { consumeOrUnavailable } from '../../../shared/infrastructure/http/rate-limit.edge';
import {
  SIGNUP_RATE_LIMITER,
  SignupRateLimiter,
} from '../../application/ports/signup-rate-limiter.port';
import { SignUpBusinessUseCase } from '../../application/use-cases/sign-up-business.use-case';
import { parseSignupInput } from './signup.input';

const MAX_USER_AGENT = 200;

/** The message of a client that signs up too often. */
export const SIGNUP_RATE_LIMITED_MESSAGE =
  'Demasiados intentos de alta desde esta conexión. Inténtalo de nuevo más tarde.';

/**
 * The public door of the self-service signup (spec 21). It has no guard and
 * no `X-Tenant`: the business does not exist until this request creates it
 * (`TenancyModule` exempts the route from the tenant middleware).
 */
@Controller('signup')
export class SignupController {
  private readonly logger = new Logger(SignupController.name);

  constructor(
    private readonly signUp: SignUpBusinessUseCase,
    @Inject(SIGNUP_RATE_LIMITER) private readonly limiter: SignupRateLimiter,
  ) {}

  @Post()
  @HttpCode(201)
  async create(
    @Body() body: unknown,
    @Req() request: Request,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{
    ok: true;
    tenant: { slug: string; name: string };
    user: PublicAdminUser;
    checkoutUrl?: string;
  }> {
    // A signup whose attempts cannot be counted fails closed with 503 (spec 41).
    if (
      !(await consumeOrUnavailable(
        this.limiter,
        clientIp(request),
        this.logger,
      ))
    ) {
      throw new HttpException(
        SIGNUP_RATE_LIMITED_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const outcome = respond(
      await this.signUp.execute({
        ...parseSignupInput(body),
        userAgent: userAgent?.slice(0, MAX_USER_AGENT),
      }),
    );
    response.cookie(
      SESSION_COOKIE,
      outcome.token,
      sessionCookieOptions(outcome.expiresAt, isSecureRequest(request)),
    );
    return {
      ok: true,
      tenant: outcome.tenant,
      user: toPublicAdminUser(outcome.user),
      // Where the owner authorizes the card for the free trial of the gateway (spec 35).
      ...(outcome.checkoutUrl ? { checkoutUrl: outcome.checkoutUrl } : {}),
    };
  }
}
