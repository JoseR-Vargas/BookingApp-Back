// ===== CASO DE USO: PAÍS DEL NEGOCIO =====
// The country of the business in force, which fixes its currency (spec 60).

import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { Country } from '../../../shared/domain/country';
import { Result, ok } from '../../../shared/domain/result';
import { TenantService } from '../tenant.service';

@Injectable()
export class GetCountryUseCase {
  constructor(
    private readonly tenants: TenantService,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
  ) {}

  async execute(): Promise<Result<Country>> {
    const tenant = await this.tenants.resolve(this.context.current().slug);
    return tenant.ok ? ok(tenant.value.country) : tenant;
  }
}
