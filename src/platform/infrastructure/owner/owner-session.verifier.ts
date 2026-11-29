import { Injectable } from '@nestjs/common';
import { AuthenticateOwnerSessionUseCase } from '../../../owner/application/use-cases/authenticate-owner-session.use-case';
import { OwnerSessionVerifier } from '../../application/ports/owner-session-verifier.port';

/** Answers the platform's question with the owner module's use case. */
@Injectable()
export class OwnerModuleSessionVerifier implements OwnerSessionVerifier {
  constructor(private readonly authenticate: AuthenticateOwnerSessionUseCase) {}

  async isOwnerSession(sessionToken: string | undefined): Promise<boolean> {
    return (await this.authenticate.execute(sessionToken)).ok;
  }
}
