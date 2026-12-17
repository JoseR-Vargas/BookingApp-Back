// ===== PIEZAS DE LOS ESQUEMAS DE ENTRADA =====
// The shapes several doors share (spec 42). `z.object` drops unknown keys and `z.string` never
// accepts an object, so no `$` operator reaches MongoDB through these values.
import { z } from 'zod';

/** A text of at most `max` characters. */
export const text = (max: number) => z.string().max(max);

/** A calendar date as `YYYY-MM-DD` (whether it exists is a rule of the domain). */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** A time of day as `HH:MM`. */
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const MAX_ENTITY_ID_LENGTH = 100;

/**
 * The id of a catalog item (service, professional, location). The catalog ids are slugs
 * (`corte-clasico`) and the documents' ids are ObjectIds: both fit this shape, an operator does not.
 */
export const entityId = z
  .string()
  .regex(new RegExp(`^[A-Za-z0-9_-]{1,${MAX_ENTITY_ID_LENGTH}}$`));

export const MAX_EMAIL_LENGTH = 254;

/** An email address of at most 254 characters. */
export const emailAddress = z
  .string()
  .max(MAX_EMAIL_LENGTH)
  .regex(/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/);

/** The longest secret token a link carries (they are 43 characters today). */
export const MAX_TOKEN_LENGTH = 128;
