// ===== VALIDACIÓN DE ENTRADA EN EL BORDE HTTP =====
// Every public, login and signup door checks types and lengths with a zod schema before the use
// case (spec 42). The schemas live in `infrastructure/http` of each module; `domain/` and
// `application/` never import zod (the architecture test checks it).
import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** The one message of a validation 400: it never carries the detail of zod. */
export const INVALID_INPUT_MESSAGE = 'Datos inválidos.';

/** The body of a validation 400. */
export interface InvalidInputBody {
  statusCode: 400;
  message: typeof INVALID_INPUT_MESSAGE;
  fields: string[];
}

/** The name of the field an issue is about: its own key (`phone` inside `client`), or none. */
const fieldOf = (path: readonly PropertyKey[]): string | null => {
  for (let i = path.length - 1; i >= 0; i--) {
    if (typeof path[i] === 'string') return path[i] as string;
  }
  return null;
};

/**
 * The input as the schema types it (unknown keys dropped), or a 400
 * `{ statusCode: 400, message: 'Datos inválidos.', fields }` with the names of the fields that broke it.
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): z.output<S> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const fields = [
    ...new Set(
      parsed.error.issues
        .map((issue) => fieldOf(issue.path))
        .filter((field): field is string => field !== null),
    ),
  ];
  const body: InvalidInputBody = {
    statusCode: 400,
    message: INVALID_INPUT_MESSAGE,
    fields,
  };
  throw new BadRequestException(body);
}
