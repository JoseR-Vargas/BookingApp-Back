import { clientIp } from './client-ip';
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  PUBLIC_RATE_LIMITER,
  RateLimiter,
} from '../../application/rate-limiter.port';
import { consumeOrAllow } from './rate-limit.edge';

/** The message of a client that asks too often (spec 22). */
export const PUBLIC_RATE_LIMITED_MESSAGE =
  'Demasiadas peticiones. Intenta más tarde.';

/**
 * Limits the requests per IP on the public routes it decorates
 * (`/availability`, `/public-availability`, `POST /bookings`). Admin routes
 * and the WhatsApp webhook do not use it. The limiter is `@Optional` so a
 * module tested in isolation does not need it; `PublicRateLimitModule` binds
 * it in the application. The key is `clientIp` (checked behind the Vercel
 * proxy, spec 41). When the shared counter (MongoDB) cannot
 * be reached the request passes and the failure is logged (spec 41): a
 * business whose agenda is down loses bookings.
 */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private readonly logger = new Logger(PublicRateLimitGuard.name);

  constructor(
    @Optional()
    @Inject(PUBLIC_RATE_LIMITER)
    private readonly limiter?: RateLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.limiter) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const allowed = await consumeOrAllow(
      this.limiter,
      clientIp(request),
      this.logger,
    );
    if (!allowed) {
      throw new HttpException(
        PUBLIC_RATE_LIMITED_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
