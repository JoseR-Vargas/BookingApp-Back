// ===== CASO DE USO: LA BASE Y EL DUEÑO DE UN NEGOCIO NUEVO =====
// What every new business is born with, whoever creates it: its base (location and schedule) and its
// first owner (specs 21 and 51). It must run inside the scope of the new business.

import { Injectable, Inject } from '@nestjs/common';
import { CreateAdminUserUseCase } from '../../../auth/application/use-cases/create-admin-user.use-case';
import { AdminUser } from '../../../auth/domain/admin-user';
import { Result } from '../../../shared/domain/result';
import { BUSINESS_SEEDER, BusinessSeeder } from '../ports/business-seeder.port';

export interface BusinessOwnerDraft {
  email: string;
  adminName: string;
  password: string;
  /** False for the admin of a business the owner of the system creates (spec 51). */
  active?: boolean;
}

@Injectable()
export class PrepareBusinessUseCase {
  constructor(
    @Inject(BUSINESS_SEEDER) private readonly seeder: BusinessSeeder,
    private readonly createUser: CreateAdminUserUseCase,
  ) {}

  async execute(owner: BusinessOwnerDraft): Promise<Result<AdminUser>> {
    await this.seeder.seedBase();
    return this.createUser.execute(
      {
        email: owner.email,
        name: owner.adminName,
        password: owner.password,
        role: 'owner',
      },
      { active: owner.active },
    );
  }
}
