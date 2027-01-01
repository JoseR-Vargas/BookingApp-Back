// ===== ESQUEMAS DE ENTRADA DE RESERVAS =====
// The public doors of the bookings (spec 42): types and lengths are checked here, before the use
// cases. Whether a field is present stays a rule of the domain (`requireBookingFields`), so its
// messages ("Fecha y hora son requeridas") keep answering a missing field.
import { z } from 'zod';
import {
  MAX_TOKEN_LENGTH,
  clockTime,
  emailAddress,
  entityId,
  isoDate,
  text,
} from '../../../shared/infrastructure/http/input-schemas';

/** The caps of the public booking. */
export const BOOKING_LIMITS = {
  name: 80,
  email: 254,
  phone: 30,
  notes: 500,
} as const;

/** The document number the client may type. */
const MAX_CLIENT_ID_LENGTH = 30;
/** The most services one booking may chain. */
const MAX_SERVICES = 20;

/** `POST /bookings`. Unknown keys (`status`, `$where`...) are dropped. */
export const createBookingSchema = z.object({
  client: z
    .object({
      name: z.string().min(1).max(BOOKING_LIMITS.name).optional(),
      id: text(MAX_CLIENT_ID_LENGTH).optional(),
      // The form sends an empty email when the client gives none.
      email: z.union([z.literal(''), emailAddress]).optional(),
      phone: text(BOOKING_LIMITS.phone).optional(),
    })
    .optional(),
  services: z
    .array(z.object({ id: entityId, duration: z.number().optional() }))
    .max(MAX_SERVICES)
    .optional(),
  professional: z
    .object({
      id: entityId.optional(),
      name: text(BOOKING_LIMITS.name).optional(),
    })
    // Null or absent for services without professional (spec 52).
    .nullish(),
  location: z.object({ id: entityId }).optional(),
  date: isoDate.optional(),
  time: clockTime.optional(),
  notes: text(BOOKING_LIMITS.notes).optional(),
});

/** `POST /bookings/availability`: the last-second check of the booking modal. */
export const checkSlotSchema = z.object({
  date: isoDate,
  time: clockTime,
  professionalId: entityId.optional(),
  serviceIds: z.array(entityId).max(MAX_SERVICES),
  duration: z.number().optional(),
  locationId: entityId.optional(),
});

/** `GET|POST /bookings/cancel/:token`: an unknown token of normal length is still a 404. */
export const cancelTokenSchema = z.object({
  token: text(MAX_TOKEN_LENGTH),
});
