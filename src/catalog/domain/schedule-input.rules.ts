import { Result, err, ok } from '../../shared/domain/result';
import { DayOfWeek, DaySchedule } from '../../shared/domain/schedule/schedule';
import { isOpenAt } from '../../shared/domain/schedule/schedule.rules';
import { isBody } from './field.rules';
import { InvalidSchedule } from './location.errors';

/**
 * Validation of the schedule of a location (week, start interval and per-day
 * starts) from an untrusted body. Every parser answers the normalised value or
 * the first broken rule; the messages are the ones the API has always sent.
 */

type ScheduleResult<T> = Result<T, InvalidSchedule>;
type OpenDay = Extract<DaySchedule, { closed: false }>;
type Week = Record<DayOfWeek, DaySchedule>;

const fail = (message: string): ScheduleResult<never> =>
  err(new InvalidSchedule(message));

/** 'HH:mm' on the 30-minute grid, from 00:00 to 23:30. */
const GRID_TIME = /^([01]\d|2[0-3]):(00|30)$/;
/** Any 'HH:mm' time; the grid check is a separate (range) error. */
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

const DAYS: DayOfWeek[] = [0, 1, 2, 3, 4, 5, 6];

export const SCHEDULE_MESSAGES = {
  blocksList:
    'Las horas que atiende cada día deben ser una lista sin repetidos de bloques de 30 minutos (HH:00 o HH:30), con al menos uno.',
  startsList:
    'Las horas de inicio de cada día deben ser una lista sin repetidos de horas HH:mm.',
  startsRange:
    'Las horas de inicio deben estar dentro del horario del día y ser múltiplos de 30 minutos.',
  invalidStartInterval:
    'El intervalo entre turnos debe ser un múltiplo de 30 minutos, entre 30 y 480.',
} as const;

/** A list without repeats of times that pass `format`, with at least one. */
const isTimeList = (value: unknown, format: RegExp): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((time) => typeof time === 'string' && format.test(time)) &&
  new Set(value).size === value.length;

/** Adds the optional `starts` (undefined/null = none), sorted, all inside the open hours. */
function withStarts(day: OpenDay, starts: unknown): ScheduleResult<OpenDay> {
  if (starts === undefined || starts === null) {
    return ok(day);
  }
  if (!isTimeList(starts, HH_MM)) {
    return fail(SCHEDULE_MESSAGES.startsList);
  }
  if (starts.some((time) => !GRID_TIME.test(time) || !isOpenAt(day, time))) {
    return fail(SCHEDULE_MESSAGES.startsRange);
  }
  return ok({ ...day, starts: [...starts].sort() });
}

function parseDay(value: unknown, day: DayOfWeek): ScheduleResult<DaySchedule> {
  if (!isBody(value)) {
    return fail(`day ${day} must be an object`);
  }
  const { closed, open, close, blocks, starts } = value;
  if (typeof closed !== 'boolean') {
    return fail(`day ${day}: closed must be a boolean`);
  }
  if (closed) {
    return ok({ closed: true });
  }
  if (blocks !== undefined) {
    if (!isTimeList(blocks, GRID_TIME)) {
      return fail(SCHEDULE_MESSAGES.blocksList);
    }
    return withStarts({ closed: false, blocks: [...blocks].sort() }, starts);
  }
  for (const [field, time] of [
    ['open', open],
    ['close', close],
  ] as const) {
    if (typeof time !== 'string' || !GRID_TIME.test(time)) {
      return fail(
        `day ${day}: ${field} must be an HH:mm time on a 30-minute step between 00:00 and 23:30`,
      );
    }
  }
  // Same-width HH:mm strings compare chronologically.
  if ((open as string) >= (close as string)) {
    return fail(`day ${day}: open must be earlier than close`);
  }
  return withStarts(
    { closed: false, open: open as string, close: close as string },
    starts,
  );
}

/** Validates `{ weekly }`; all 7 days are required, the first broken day stops. */
export function parseWeeklySchedule(input: unknown): ScheduleResult<Week> {
  if (!isBody(input)) {
    return fail('body must be a JSON object');
  }
  const { weekly } = input;
  if (weekly === undefined) {
    return fail('weekly is required');
  }
  if (!isBody(weekly)) {
    return fail('weekly must be an object keyed by day of week (0-6)');
  }
  const result = {} as Week;
  for (const day of DAYS) {
    if (weekly[day] === undefined) {
      return fail(`day ${day} is required`);
    }
    const parsed = parseDay(weekly[day], day);
    if (!parsed.ok) return parsed;
    result[day] = parsed.value;
  }
  return ok(result);
}

/**
 * Optional `startIntervalMinutes`: `undefined` when absent (keep the stored
 * value), otherwise an integer multiple of 30 in [30, 480].
 */
export function parseStartInterval(
  input: unknown,
): ScheduleResult<number | undefined> {
  if (!isBody(input)) {
    return fail('body must be a JSON object');
  }
  const value = input.startIntervalMinutes;
  if (value === undefined) {
    return ok(undefined);
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 30 ||
    value > 480 ||
    value % 30 !== 0
  ) {
    return fail(SCHEDULE_MESSAGES.invalidStartInterval);
  }
  return ok(value);
}

/** What a schedule request carries. */
export interface ScheduleInput {
  weekly: Week;
  startIntervalMinutes: number | undefined;
}

/** The week first, then the interval: the order the API has always reported them in. */
export function validateScheduleInput(
  input: unknown,
): ScheduleResult<ScheduleInput> {
  const weekly = parseWeeklySchedule(input);
  if (!weekly.ok) return weekly;
  const startIntervalMinutes = parseStartInterval(input);
  if (!startIntervalMinutes.ok) return startIntervalMinutes;
  return ok({
    weekly: weekly.value,
    startIntervalMinutes: startIntervalMinutes.value,
  });
}
