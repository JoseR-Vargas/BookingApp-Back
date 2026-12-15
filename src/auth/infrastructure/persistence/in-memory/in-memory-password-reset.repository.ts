import { randomUUID } from 'node:crypto';
import {
  PasswordResetIssuer,
  PasswordResetRedeemer,
} from '../../../application/ports/password-reset.ports';
import {
  NewPasswordReset,
  PasswordReset,
} from '../../../domain/password-reset';
import { TenantRows } from '../../../../shared/infrastructure/tenancy/tenant-partition';

const copy = (reset: PasswordReset): PasswordReset => ({
  ...reset,
  createdAt: new Date(reset.createdAt),
  expiresAt: new Date(reset.expiresAt),
  usedAt: reset.usedAt ? new Date(reset.usedAt) : null,
});

/** Keeps the links to change a password in memory, one partition per business. */
export class InMemoryPasswordResetRepository
  implements PasswordResetIssuer, PasswordResetRedeemer
{
  private readonly rows = new TenantRows<PasswordReset>();

  /** Test-only: every link of the business in force, as stored. */
  all(): Promise<PasswordReset[]> {
    return Promise.resolve(this.rows.all().map(copy));
  }

  create(reset: NewPasswordReset): Promise<void> {
    this.rows.add(copy({ ...reset, id: randomUUID(), usedAt: null }));
    return Promise.resolve();
  }

  invalidateAllOfUser(userId: string): Promise<void> {
    this.rows.remove((reset) => reset.userId === userId);
    return Promise.resolve();
  }

  findByTokenHash(tokenHash: string): Promise<PasswordReset | null> {
    const found = this.rows.find((reset) => reset.tokenHash === tokenHash);
    return Promise.resolve(found ? copy(found) : null);
  }

  markUsed(id: string, at: Date): Promise<boolean> {
    const found = this.rows.find((reset) => reset.id === id);
    if (!found || found.usedAt !== null) return Promise.resolve(false);
    found.usedAt = new Date(at);
    return Promise.resolve(true);
  }
}
