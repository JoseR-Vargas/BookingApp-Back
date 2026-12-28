// ===== GUARD OF THE SCHEDULED JOBS =====
// Vercel calls a scheduled job with `Authorization: Bearer <CRON_SECRET>` when that variable is set.
// The guard fails closed: with no `CRON_SECRET` configured it never opens, and every failure
// answers the same 401.
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string): Buffer =>
  createHash('sha256').update(value).digest();

@Injectable()
export class CronSecretGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const secret = (process.env.CRON_SECRET ?? '').trim();
    const header = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, unknown> }>()
      .headers?.authorization;
    const given =
      typeof header === 'string'
        ? (/^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? '')
        : '';
    // The comparison always runs, so the answer does not tell whether a secret is configured.
    const equal = timingSafeEqual(digest(given), digest(secret));
    if (!equal || secret === '') {
      throw new UnauthorizedException('Credencial inválida.');
    }
    return true;
  }
}
