import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  MAX_TOKEN_LENGTH,
  text,
} from '../../../shared/infrastructure/http/input-schemas';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import { respond } from '../../../shared/infrastructure/http/respond';
import { VerifyEmailUseCase } from '../../application/use-cases/verify-email.use-case';

/**
 * The link of the email of confirmation (spec 34). It has no guard and no `X-Tenant`: the link names
 * the business, and `TenancyModule` exempts the route from the tenant middleware.
 */
/** `?token=...` (spec 42): one text within its cap; a missing one is answered by the use case. */
const verifyQuerySchema = z.object({
  token: text(MAX_TOKEN_LENGTH).optional(),
});

@Controller('signup')
export class VerifyEmailController {
  constructor(private readonly verify: VerifyEmailUseCase) {}

  @Get('verify')
  async confirm(@Query() query: unknown): Promise<{ ok: true; slug: string }> {
    const { token } = parseInput(verifyQuerySchema, query);
    return { ok: true, ...respond(await this.verify.execute(token)) };
  }
}
