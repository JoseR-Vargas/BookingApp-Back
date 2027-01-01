import { z } from 'zod';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  MAX_ENTITY_ID_LENGTH,
  text,
} from '../../../shared/infrastructure/http/input-schemas';
import { checkDate } from '../../domain/day-availability.rules';
import {
  InvalidDate,
  InvalidServiceIds,
} from '../../domain/availability.errors';

export interface AvailabilityQuery {
  date: string;
  serviceIds: string[];
  locationId?: string;
  /** NaN when it is not a number: no service takes it. */
  duration?: number;
}

/** A query string value that is a non-blank string, trimmed; anything else is absent. */
export function cleanQueryValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined;
}

/** Splits `a,b,c` into trimmed ids; anything else is a client error. */
function parseServiceIds(value: unknown): Result<string[], InvalidServiceIds> {
  if (typeof value !== 'string' || value.trim() === '') {
    return err(new InvalidServiceIds('missing'));
  }
  const ids = value.split(',').map((id) => id.trim());
  return ids.some((id) => id === '')
    ? err(new InvalidServiceIds('malformed'))
    : ok(ids);
}

/**
 * The query of `GET /availability`. The date is checked before the service
 * ids, so a request with both wrong answers the date message, as it always did.
 */
export function parseAvailabilityQuery(
  date: unknown,
  serviceIds: unknown,
  locationId: unknown,
  duration?: unknown,
): Result<AvailabilityQuery, InvalidDate | InvalidServiceIds> {
  const checked = checkDate(date);
  if (!checked.ok) return checked;
  const ids = parseServiceIds(serviceIds);
  if (!ids.ok) return ids;
  const minutes = cleanQueryValue(duration);
  return ok({
    date: date as string,
    serviceIds: ids.value,
    locationId: cleanQueryValue(locationId),
    ...(minutes !== undefined && { duration: Number(minutes) }),
  });
}

/** `?serviceIds=a,b,c`: 20 ids of at most 100 characters and their commas. */
const MAX_SERVICE_IDS_LENGTH = 2000;

/** Minutes of a day: '1440'. */
const MAX_DURATION_LENGTH = 4;

/**
 * The query of `GET /availability` as types and caps (spec 42): each value is one text or absent,
 * never a list or an object. The format of the date and of the list stay in the rules below, with
 * their messages.
 */
export const availabilityQuerySchema = z.object({
  date: text('YYYY-MM-DD'.length).optional(),
  serviceIds: text(MAX_SERVICE_IDS_LENGTH).optional(),
  locationId: text(MAX_ENTITY_ID_LENGTH).optional(),
  duration: text(MAX_DURATION_LENGTH).optional(),
});

/** The query of `GET /public-availability` (spec 42). */
export const publicAvailabilityQuerySchema = z.object({
  serviceId: text(MAX_ENTITY_ID_LENGTH).optional(),
  locationId: text(MAX_ENTITY_ID_LENGTH).optional(),
});
