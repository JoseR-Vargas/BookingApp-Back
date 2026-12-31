// ===== CASO DE USO: PREPARAR UN NEGOCIO NUEVO =====
// Everything a new business needs once it exists: its base (local and
// schedule), its first owner, the session of that owner and the welcome. It
// must run inside the scope of the new business.

import { Inject, Injectable } from '@nestjs/common';
import {
  LoginAdminUseCase,
  LoginOutcome,
} from '../../../auth/application/use-cases/login-admin.use-case';
import { Result } from '../../../shared/domain/result';
import { ValidSignup } from '../../domain/signup.rules';
import {
  WELCOME_NOTIFIER,
  WelcomeNotifier,
} from '../ports/welcome-notifier.port';
import { PrepareBusinessUseCase } from './prepare-business.use-case';

@Injectable()
export class ProvisionBusinessUseCase {
  constructor(
    private readonly prepare: PrepareBusinessUseCase,
    private readonly login: LoginAdminUseCase,
    @Inject(WELCOME_NOTIFIER) private readonly welcome: WelcomeNotifier,
  ) {}

  async execute(
    signup: ValidSignup,
    userAgent?: string,
  ): Promise<Result<LoginOutcome>> {
    const owner = await this.prepare.execute(signup);
    if (!owner.ok) return owner;
    const session = await this.login.execute({
      email: signup.email,
      password: signup.password,
      userAgent,
    });
    if (!session.ok) return session;
    await this.welcome.send({
      to: signup.email,
      adminName: signup.adminName,
      businessName: signup.businessName,
    });
    return session;
  }
}
