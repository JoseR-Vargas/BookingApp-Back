import { Inject, Injectable } from '@nestjs/common';
import {
  normalizeEmail,
  validatePassword,
} from '../../../auth/domain/admin-user.rules';
import {
  PASSWORD_HASHER,
  PasswordHasher,
} from '../../../auth/application/ports/password-hasher.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { OwnerUser } from '../../domain/owner-user';
import { OwnerEmailTakenError } from '../../domain/owner.errors';
import { OWNER_USER_WRITER, OwnerUserWriter } from '../ports/owner-user.ports';

/** Creates an owner account. Only the command line calls it: there is no public route. */
@Injectable()
export class CreateOwnerUseCase {
  constructor(
    @Inject(OWNER_USER_WRITER) private readonly users: OwnerUserWriter,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: {
    email: unknown;
    password: unknown;
  }): Promise<Result<OwnerUser>> {
    const email = normalizeEmail(command.email);
    if (!email.ok) return email;
    const password = validatePassword(command.password);
    if (!password.ok) return password;
    const created = await this.users.create({
      email: email.value,
      passwordHash: await this.hasher.hash(password.value),
      createdAt: this.clock.now(),
    });
    return created ? ok(created) : err(new OwnerEmailTakenError());
  }
}
