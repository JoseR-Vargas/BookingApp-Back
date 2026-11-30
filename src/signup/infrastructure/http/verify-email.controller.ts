import { Controller, Get, Query } from '@nestjs/common';
import { respond } from '../../../shared/infrastructure/http/respond';
import { VerifyEmailUseCase } from '../../application/use-cases/verify-email.use-case';

/**
 * The link of the email of confirmation (spec 34). It has no guard and no `X-Tenant`: the link names
 * the business, and `TenancyModule` exempts the route from the tenant middleware.
 */
@Controller('signup')
export class VerifyEmailController {
  constructor(private readonly verify: VerifyEmailUseCase) {}

  @Get('verify')
  async confirm(
    @Query('token') token: unknown,
  ): Promise<{ ok: true; slug: string }> {
    return { ok: true, ...respond(await this.verify.execute(token)) };
  }
}
