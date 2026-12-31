/**
 * Whose agenda a booking takes (spec 52): the one of a professional, or the
 * one of the location for services without professionals.
 */
export type BookingMode = 'professional' | 'location';

/** A service without professionals is booked against the location. */
export const bookingModeOf = (service: {
  professionals: readonly string[];
}): BookingMode =>
  service.professionals.length === 0 ? 'location' : 'professional';
