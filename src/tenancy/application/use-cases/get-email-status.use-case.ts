// ===== CASO DE USO: ESTADO DEL CORREO DEL DUEÑO =====
// Whether the owner of the business in force confirmed the email (spec 34). A business created before
// the confirmation existed counts as confirmed.
import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { TenantService } from '../tenant.service';

@Injectable()
export class GetEmailStatusUseCase {
  constructor(
    private readonly tenants: TenantService,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
  ) {}

  async execute(): Promise<
    Result<{ verified: boolean; requiresCard: boolean }>
  > {
    const resolved = await this.tenants.resolve(this.context.current().slug);
    if (!resolved.ok) return err(resolved.error);
    return ok({
      verified: resolved.value.emailVerifiedAt !== null,
      // Born with the trial with a card: it needs a plan to open (spec 35).
      requiresCard: resolved.value.requiresCard === true,
    });
  }
}
