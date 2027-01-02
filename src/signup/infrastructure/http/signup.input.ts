import { z } from 'zod';
import { MAX_PASSWORD_LENGTH } from '../../../auth/domain/admin-user.rules';
import {
  MAX_EMAIL_LENGTH,
  text,
} from '../../../shared/infrastructure/http/input-schemas';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import {
  MAX_NAME_LENGTH,
  MAX_SLUG_LENGTH,
} from '../../../tenancy/domain/tenant.rules';
import { SignupDraft } from '../../domain/signup.rules';

/** The longest id of a plan the person may choose. */
const MAX_PLAN_ID_LENGTH = 40;

/** Room for an unknown country, which the domain refuses with its own message. */
const MAX_COUNTRY_LENGTH = 40;

/**
 * `POST /signup` (spec 42): every value is a text within its cap; unknown keys are dropped. A
 * missing field stays a rule of the domain, which answers its own message.
 */
export const signupSchema = z.object({
  businessName: text(MAX_NAME_LENGTH).optional(),
  adminName: text(MAX_NAME_LENGTH).optional(),
  email: text(MAX_EMAIL_LENGTH).optional(),
  password: text(MAX_PASSWORD_LENGTH).optional(),
  // The slug the person typed is normalized by the domain (spaces, capitals), so it gets room.
  slug: text(MAX_SLUG_LENGTH * 2).optional(),
  planId: text(MAX_PLAN_ID_LENGTH).optional(),
  country: text(MAX_COUNTRY_LENGTH).optional(),
});

/** `POST /signup`: `{ businessName, adminName, email, password, slug?, planId?, country? }`, or a 400. */
export function parseSignupInput(
  body: unknown,
): SignupDraft & { planId?: string; country?: string } {
  const input = parseInput(signupSchema, body);
  return {
    businessName: input.businessName,
    adminName: input.adminName,
    email: input.email,
    password: input.password,
    slug: input.slug,
    planId: input.planId,
    country: input.country,
  };
}
