import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthenticateAdminSessionUseCase } from './application/use-cases/authenticate-admin-session.use-case';
import { ADMIN_MESSAGES } from './domain/admin-user.errors';
import { AdminRequest } from './infrastructure/http/admin-actor';
import { allowedRoles } from './infrastructure/http/roles.decorator';
import { readSessionToken } from './infrastructure/http/session-cookie';

/**
 * Protects admin routes. The only way in is the session cookie of an account
 * of the business of the request (spec 20); the shared admin key is gone
 * (spec 41), so an `Authorization` header never authenticates. The route's
 * roles (`@Roles`, or the default of its method) must include the account's
 * role, else 403. Every authentication failure gives the same 401. The use
 * case is `@Optional` so a module tested in isolation compiles without the auth
 * module; without it the guard never opens.
 */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    @Optional()
    private readonly authenticateSession?: AuthenticateAdminSessionUseCase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const token = readSessionToken(request.headers.cookie);
    if (!token || !this.authenticateSession) throw unauthorized();
    const result = await this.authenticateSession.execute(token);
    if (!result.ok) throw unauthorized();
    const roles = allowedRoles(
      context.getHandler(),
      context.getClass(),
      request.method ?? 'GET',
    );
    if (!roles.includes(result.value.role)) {
      throw new ForbiddenException(ADMIN_MESSAGES.forbiddenRole);
    }
    request.adminActor = { kind: 'session', user: result.value };
    return true;
  }
}

/** The 401 body predates spec 41; it is kept as it was so no client sees a contract change. */
const unauthorized = () =>
  new UnauthorizedException('Invalid or missing admin key');
