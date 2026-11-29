// ===== PLATFORM ACCESS GUARD =====
// Opens the routes of the owner of the system (`/api/platform/*`) with the
// session cookie of the owner account (spec 27) OR the platform key (scripts,
// spec 25). A session of a business never opens them: it is another cookie.
// Fails closed, and every failure answers the same 401.

import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { readCookie } from '../../../auth/infrastructure/http/session-cookie';
import {
  OWNER_SESSION_VERIFIER,
  OwnerSessionVerifier,
} from '../../application/ports/owner-session-verifier.port';
import {
  PLATFORM_CREDENTIALS,
  PlatformCredentials,
} from '../../application/ports/platform-credentials.port';
import {
  PLATFORM_UNAUTHORIZED_MESSAGE,
  readPlatformKey,
} from './platform-key.guard';

/** The cookie of the owner account (the owner module sets it). */
export const OWNER_SESSION_COOKIE = 'owner_session';

@Injectable()
export class PlatformAccessGuard implements CanActivate {
  constructor(
    @Inject(PLATFORM_CREDENTIALS)
    private readonly credentials: PlatformCredentials,
    @Inject(OWNER_SESSION_VERIFIER)
    private readonly owner: OwnerSessionVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, unknown>;
    }>();
    const headers = request.headers ?? {};
    if (this.credentials.isValid(readPlatformKey(headers))) return true;
    const cookie = headers.cookie;
    const token = readCookie(
      typeof cookie === 'string' ? cookie : undefined,
      OWNER_SESSION_COOKIE,
    );
    if (await this.owner.isOwnerSession(token)) return true;
    throw new UnauthorizedException(PLATFORM_UNAUTHORIZED_MESSAGE);
  }
}
