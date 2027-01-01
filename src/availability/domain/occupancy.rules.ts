import {
  DAY_MINUTES,
  addDays,
  slotMinutes,
  toTime,
} from '../../shared/domain/schedule/schedule.rules';

/** The part of a booking that blocks the agenda: the slots it occupies. */
export interface OccupyingBooking {
  slots: string[];
}

/** Slot start times blocked by the given (non-cancelled) bookings. */
export function occupiedSlots(bookings: OccupyingBooking[]): Set<string> {
  return new Set(bookings.flatMap((booking) => booking.slots));
}

/** A booking on the calendar: its date and the slots it occupies from there. */
export interface DatedBooking {
  date: string;
  /** '24:00' and later belong to the next day (spec 57). */
  slots: string[];
}

/** The dates whose bookings may share a block with one of `date`. */
export const datesSharingBlocks = (date: string): string[] =>
  [-1, 0, 1].map((offset) => addDays(date, offset));

/**
 * The slots of a booking counted from the midnight of `date`, without the ones
 * before it. `booking.date` is one of `datesSharingBlocks(date)`.
 */
export function slotsFrom(date: string, booking: DatedBooking): string[] {
  const shift =
    (datesSharingBlocks(date).indexOf(booking.date) - 1) * DAY_MINUTES;
  return (booking.slots ?? [])
    .map((slot) => slotMinutes(slot) + shift)
    .filter((minutes) => minutes >= 0)
    .map(toTime);
}

/** Each block of a booking with its real date: 'YYYY-MM-DDTHH:mm'. */
export const blocksOf = ({ date, slots }: DatedBooking): string[] =>
  slots.map((slot) => {
    const minutes = slotMinutes(slot);
    const day = addDays(date, Math.floor(minutes / DAY_MINUTES));
    return `${day}T${toTime(minutes % DAY_MINUTES)}`;
  });

/**
 * Start times where `required` contiguous day slots exist and are all free.
 * Contiguity prevents a window from running past the closing time.
 */
export function freeStartTimes(
  daySlots: string[],
  occupied: Set<string>,
  required: number,
  intervalMinutes: number,
): string[] {
  const minutes = daySlots.map((slot) => slotMinutes(slot));
  return daySlots.filter((_, index) => {
    for (let offset = 0; offset < required; offset++) {
      const current = index + offset;
      if (current >= daySlots.length || occupied.has(daySlots[current])) {
        return false;
      }
      if (
        offset > 0 &&
        minutes[current] - minutes[current - 1] !== intervalMinutes
      ) {
        return false;
      }
    }
    return true;
  });
}

/**
 * The `required` consecutive day slots a window starting at `time` occupies,
 * or null when it does not fit (off the slot grid, crossing the closing time,
 * or a closed day).
 */
export function windowSlots(
  daySlots: string[],
  time: string,
  required: number,
  intervalMinutes: number,
): string[] | null {
  const validStarts = freeStartTimes(
    daySlots,
    new Set(),
    required,
    intervalMinutes,
  );
  if (!validStarts.includes(time)) {
    return null;
  }
  const start = daySlots.indexOf(time);
  return daySlots.slice(start, start + required);
}
