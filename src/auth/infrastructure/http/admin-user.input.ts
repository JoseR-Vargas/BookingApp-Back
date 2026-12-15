import { z } from 'zod';
import {
  MAX_EMAIL_LENGTH,
  text,
} from '../../../shared/infrastructure/http/input-schemas';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import { MAX_PASSWORD_LENGTH } from '../../domain/admin-user.rules';
import {
  ADMIN_MESSAGES,
  InvalidAdminUserError,
} from '../../domain/admin-user.errors';

/**
 * Input shape of the admin account endpoints (the project does not use
 * class-validator): the body must be an object. The values stay untrusted and
 * go to the use cases, which apply the rules.
 */
const bodyOf = (body: unknown): Record<string, unknown> => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new InvalidAdminUserError(ADMIN_MESSAGES.invalidBody);
  }
  return body as Record<string, unknown>;
};

/** `POST /admin/users`: `{ email, name, password, role }`. */
export function parseCreateUserInput(body: unknown) {
  const { email, name, password, role } = bodyOf(body);
  return { email, name, password, role };
}

/** `PATCH /admin/users/:id/role`: `{ role }`. */
export const parseRoleInput = (body: unknown): unknown => bodyOf(body).role;

/** `PUT /admin/users/:id/password`: `{ password }`. */
export const parsePasswordInput = (body: unknown): unknown =>
  bodyOf(body).password;

/** `POST /admin/session` and `POST /owner/session` (spec 42): one text each, within its cap. */
export const loginSchema = z.object({
  email: text(MAX_EMAIL_LENGTH).optional(),
  password: text(MAX_PASSWORD_LENGTH).optional(),
});

/**
 * `POST /admin/session`: a value of another type or over its cap is a 400 (spec 42). A body that
 * is not an object, or a missing field, is still a failed login (401), the same as a wrong
 * password, so the answer never says which.
 */
export function parseLoginInput(body: unknown): {
  email: unknown;
  password: unknown;
} {
  const fields =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? body
      : {};
  const { email, password } = parseInput(loginSchema, fields);
  return { email, password };
}
