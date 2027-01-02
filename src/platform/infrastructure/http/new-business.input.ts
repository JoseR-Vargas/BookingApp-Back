import { signupSchema } from '../../../signup/infrastructure/http/signup.input';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import { NewBusinessDraft } from '../../application/ports/business-invitations.port';

/**
 * `POST /platform/tenants` (spec 51): the schema of the public signup without password nor plan, so
 * both doors check the same types and lengths; unknown keys are dropped. A missing field stays a rule
 * of the domain, which answers its own message.
 */
const newBusinessSchema = signupSchema.pick({
  businessName: true,
  adminName: true,
  email: true,
  slug: true,
  country: true,
});

/** `{ businessName, adminName, email, country, slug? }`, or a 400. */
export function parseNewBusinessInput(body: unknown): NewBusinessDraft {
  const input = parseInput(newBusinessSchema, body ?? {});
  return {
    businessName: input.businessName,
    adminName: input.adminName,
    email: input.email,
    country: input.country,
    ...(input.slug !== undefined ? { slug: input.slug } : {}),
  };
}
