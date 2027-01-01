import { Result, err, ok } from '../../shared/domain/result';
import {
  RequestedDuration,
  ServicePricing,
} from '../../shared/domain/service-pricing';
import {
  InvalidCatalogDataError,
  ServiceSelectionFailedError,
} from './catalog.errors';

/** The hours of a service go in steps of half an hour (spec 56). */
const STEP_MINUTES = 30;
const DAY_MINUTES = 1440;
const MAX_FIXED_MINUTES = 480;

export const FIXED_DURATION_MESSAGE =
  'duration must be an integer between 5 and 480';

interface DurationRange {
  duration: number;
  pricing?: ServicePricing;
  maxDuration?: number | null;
}

const isHourly = (service: DurationRange): boolean =>
  service.pricing === 'hourly';

const isHalfHourStep = (minutes: unknown): minutes is number =>
  typeof minutes === 'number' &&
  Number.isInteger(minutes) &&
  minutes % STEP_MINUTES === 0;

/** The duration, maximum and way of charging of a whole service agree. */
export function checkPricing(
  service: DurationRange,
): Result<void, InvalidCatalogDataError> {
  const invalid = (message: string) =>
    err(new InvalidCatalogDataError(message));
  const { duration, maxDuration } = service;
  if (!isHourly(service)) {
    if (duration > MAX_FIXED_MINUTES) return invalid(FIXED_DURATION_MESSAGE);
    return maxDuration == null
      ? ok(undefined)
      : invalid('Un servicio de precio fijo no lleva un máximo de horas.');
  }
  if (maxDuration == null) return invalid('Ingresa el máximo de horas.');
  const inRange = [duration, maxDuration].every(
    (minutes) =>
      isHalfHourStep(minutes) &&
      minutes >= STEP_MINUTES &&
      minutes <= DAY_MINUTES,
  );
  if (!inRange) {
    return invalid('Las horas van de a media hora, entre 0,5 y 24.');
  }
  return maxDuration < duration
    ? invalid('El máximo de horas no puede ser menor que el mínimo.')
    : ok(undefined);
}

/** 150 -> '2 h 30 min'. */
function hoursLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} h`, rest && `${rest} min`]
    .filter(Boolean)
    .join(' ');
}

/**
 * The services with the time the client asked for. A service by the hour comes
 * back with the chosen duration and the price of those hours, and is always
 * booked alone; the ones of fixed price do not change.
 */
export function chooseDuration<
  T extends DurationRange & { name: string; price: number },
>(
  services: T[],
  requested: RequestedDuration,
): Result<T[], ServiceSelectionFailedError> {
  const fail = (message: string) =>
    err(new ServiceSelectionFailedError('duration', undefined, message));
  const service = services.find(isHourly);
  if (!service) {
    return requested === undefined ||
      requested === 'minimum' ||
      isKept(requested)
      ? ok(services)
      : fail(`${services[0].name} tiene una duración fija`);
  }
  if (services.length > 1) {
    return fail(
      'Este servicio se reserva por horas: no se combina con otros servicios.',
    );
  }

  const minimum = service.duration;
  const maximum = service.maxDuration ?? minimum;
  const asked = isKept(requested) ? requested.kept : requested;
  const minutes = asked === 'minimum' ? minimum : asked;
  if (minutes === undefined) {
    return fail('debes elegir cuántas horas quieres reservar');
  }
  if (!isHalfHourStep(minutes) || minutes < minimum || minutes > maximum) {
    return fail(
      `${service.name} se reserva de ${hoursLabel(minimum)} a ${hoursLabel(maximum)}, de a media hora`,
    );
  }
  return ok([
    {
      ...service,
      duration: minutes,
      price: Math.round((service.price * minutes) / 60),
    },
  ]);
}

const isKept = (
  requested: RequestedDuration,
): requested is { kept: number | undefined } =>
  typeof requested === 'object' && requested !== null;
