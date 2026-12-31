import {
  DayOfWeek,
  DaySchedule,
  OpenHours,
  OpenInterval,
  WeeklySchedule,
} from './schedule';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{1,2}):(\d{2})$/;

/** Day of week (0 = Sunday) of a real calendar date 'YYYY-MM-DD', or null. */
export function dayOfWeekFromIsoDate(value: string): DayOfWeek | null {
  const match = ISO_DATE.exec(value ?? '');
  if (!match) {
    return null;
  }
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.getUTCDay() as DayOfWeek;
}

/** Minutes since midnight of an 'H:mm' / 'HH:mm' time, or null if invalid. */
export function toMinutes(time: string): number | null {
  const match = TIME.exec(time ?? '');
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

function toTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/** What a block of `blocks` lasts. */
const BLOCK_MINUTES = 30;

/**
 * The stretches a day is open, whatever variant it is stored in: the only
 * reader of `open`, `close` and `blocks`. Blocks in a row are one stretch.
 * Hours that cannot be read give none.
 */
export function intervalsOf(day: DaySchedule): OpenInterval[] {
  if (day.closed) {
    return [];
  }
  if (!('blocks' in day)) {
    const start = toMinutes(day.open);
    const end = toMinutes(day.close);
    return start === null || end === null || start >= end
      ? []
      : [{ start, end }];
  }
  const intervals: OpenInterval[] = [];
  for (const block of day.blocks) {
    const start = toMinutes(block);
    if (start === null) continue;
    const last = intervals[intervals.length - 1];
    if (last?.end === start) last.end += BLOCK_MINUTES;
    else intervals.push({ start, end: start + BLOCK_MINUTES });
  }
  return intervals;
}

/** The stretches of a day, to show. */
export const openHours = (day: DaySchedule): OpenHours[] =>
  intervalsOf(day).map(({ start, end }) => ({
    open: toTime(start),
    close: toTime(end),
  }));

/** Whether the day is open at that time (its closing time is not). */
export function isOpenAt(day: DaySchedule, time: string): boolean {
  const minutes = toMinutes(time);
  return (
    minutes !== null &&
    intervalsOf(day).some(({ start, end }) => minutes >= start && minutes < end)
  );
}

/** The slots of each stretch, every `stepMinutes` from its beginning. */
const slotsEvery = (day: DaySchedule, stepMinutes: number): string[] =>
  intervalsOf(day).flatMap(({ start, end }) => {
    const slots: string[] = [];
    for (let slot = start; slot < end; slot += stepMinutes) {
      slots.push(toTime(slot));
    }
    return slots;
  });

/** The slots of a day that a booking may occupy. */
export function buildDaySlots(
  dayOfWeek: DayOfWeek,
  schedule: WeeklySchedule,
): string[] {
  return slotsEvery(schedule.weekly[dayOfWeek], schedule.slotIntervalMinutes);
}

/**
 * Single source of the start times offered to the public on a day: the day's
 * own `starts` list when the admin set one, otherwise the grid slots every
 * `startIntervalMinutes` from the beginning of each stretch.
 * Occupancy stays on the 30-minute grid; this only chooses which starts exist.
 */
export function offeredStarts(
  dayOfWeek: DayOfWeek,
  schedule: WeeklySchedule,
): string[] {
  const day = schedule.weekly[dayOfWeek];
  const grid = new Set(buildDaySlots(dayOfWeek, schedule));
  const starts =
    (day.closed ? undefined : day.starts) ??
    slotsEvery(day, schedule.startIntervalMinutes);
  return starts.filter((time) => grid.has(time));
}

/** Consecutive slots a duration occupies; invalid durations count as one. */
export function slotsRequired(
  durationMinutes: number,
  intervalMinutes: number,
): number {
  if (
    typeof durationMinutes !== 'number' ||
    !Number.isFinite(durationMinutes) ||
    durationMinutes <= 0
  ) {
    return 1;
  }
  return Math.ceil(durationMinutes / intervalMinutes);
}
