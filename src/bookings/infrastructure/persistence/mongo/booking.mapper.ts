import { Booking as BookingRecord } from './booking.entity';
import {
  isLocationAgenda,
  locationAgenda,
} from '../../../../availability/domain/availability';
import { blocksOf } from '../../../../availability/domain/occupancy.rules';
import {
  Booking,
  BookingChanges,
  BookingPlace,
  NewBooking,
} from '../../../domain/booking';

type Plain = Record<string, any>;

/** A stored document (or a lean object) as a plain object. */
const plainOf = (record: BookingRecord | Plain): Plain =>
  typeof (record as BookingRecord).toObject === 'function'
    ? (record as BookingRecord).toObject()
    : { ...record };

const keyOf = (value: unknown): string | undefined =>
  value === undefined || value === null
    ? undefined
    : String(value as string | number | boolean);

/**
 * A stored booking as a domain booking. The cancel-token hash is dropped here
 * (a saved document carries it even though queries hide it), and the store's
 * own bookkeeping (revision counter, ids of the embedded client and
 * professional) goes to `storage`, so the JSON the admin panel gets is the
 * one it always got.
 */
export function toDomain(record: BookingRecord | Plain): Booking {
  const plain = plainOf(record);
  const { _id: clientKey, ...client } = plain.client ?? {};
  const { _id: professionalKey, ...professional } = plain.professional ?? {};
  const isAlone = isLocationAgenda(professional.id);
  return {
    id: String(plain._id),
    client: plain.client ? (client as Booking['client']) : plain.client,
    services: plain.services,
    totalPrice: plain.totalPrice,
    totalDuration: plain.totalDuration,
    professional:
      plain.professional && !isAlone
        ? (professional as Booking['professional'])
        : isAlone
          ? null
          : plain.professional,
    location: plain.location,
    date: plain.date,
    time: plain.time,
    slots: plain.slots,
    notes: plain.notes,
    status: plain.status,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
    reminders: plain.reminders as Booking['reminders'],
    storage: {
      version: plain.__v,
      clientKey: keyOf(clientKey),
      professionalKey: isAlone ? undefined : keyOf(professionalKey),
    },
  };
}

/**
 * The unique index is on `professional.id`, so a booking without professional
 * stores the agenda of its location there (spec 52): the store refuses two at
 * the same time in a location, and `toDomain` reads it back as null.
 */
function toStoredProfessional(
  professional: Booking['professional'],
  location: BookingPlace | undefined,
): Booking['professional'] {
  if (professional) return professional;
  if (!location) {
    throw new Error('A booking without professional needs its location');
  }
  const agenda = locationAgenda(location.id);
  return { id: agenda, name: agenda };
}

/**
 * The changes of an update, as they are stored. `blocks` follows the slots and
 * never comes from outside.
 */
export function toStoredChanges(changes: BookingChanges): BookingChanges {
  const stored: BookingChanges = { ...changes };
  delete stored.blocks;
  if (changes.slots) {
    if (!changes.date) {
      throw new Error('The slots of a booking change together with its date');
    }
    stored.blocks = blocksOf({
      date: changes.date as string,
      slots: changes.slots as string[],
    });
  }
  if (changes.professional === null) {
    stored.professional = toStoredProfessional(
      null,
      changes.location as BookingPlace | undefined,
    );
  }
  return stored;
}

/** The document to store for a new booking, with the hash of its cancel token. */
export function toRecord(booking: NewBooking, cancelTokenHash: string): Plain {
  return {
    client: booking.client,
    date: booking.date,
    time: booking.time,
    notes: booking.notes,
    services: booking.services,
    totalPrice: booking.totalPrice,
    totalDuration: booking.totalDuration,
    professional: toStoredProfessional(booking.professional, booking.location),
    location: booking.location,
    slots: booking.slots,
    blocks: blocksOf(booking),
    status: booking.status,
    cancelTokenHash,
  };
}
