import { Result, err, ok } from '../../../shared/domain/result';
import { RequestedDuration } from '../../../shared/domain/service-pricing';
import { BookedService, Booking, BookingPlace } from '../../domain/booking';
import {
  SelectedServices,
  checkBlocksFree,
  checkDate,
  checkProfessional,
  checkWorksAtLocation,
  resolveWindow,
  toBookedService,
} from '../../domain/booking.rules';
import { ProfessionalNotTaken } from '../../domain/booking.errors';
import { locationAgenda } from '../../../availability/domain/availability';
import { occupiedSlots } from '../../../availability/domain/occupancy.rules';
import { BookingCatalog } from '../ports/booking-catalog.port';
import { BookingReader } from '../ports/booking.reader';

export interface ScheduleRequest {
  serviceIds: string[];
  /** The time of a service by the hour (spec 56). */
  duration?: RequestedDuration;
  /** Refused by services without professional. */
  professionalId?: string;
  date: string;
  time: string;
  /** The location the booking happens at, already resolved. */
  location: BookingPlace;
}

/** Booking fields derived from the catalog; never trusted from the client. */
export interface ResolvedSchedule {
  services: BookedService[];
  totalPrice: number;
  totalDuration: number;
  professional: Booking['professional'];
  location: BookingPlace;
  slots: string[];
}

/** Who performs the services: a professional that works at the location, or nobody (spec 52). */
async function resolveProfessional(
  catalog: BookingCatalog,
  request: ScheduleRequest,
  selection: SelectedServices,
): Promise<Result<Booking['professional']>> {
  if (selection.mode === 'location') {
    return request.professionalId ? err(new ProfessionalNotTaken()) : ok(null);
  }
  const found = checkProfessional(
    await catalog.findProfessional(request.professionalId ?? ''),
    selection,
  );
  if (!found.ok) return found;
  const { id, name } = found.value;
  const works = checkWorksAtLocation(
    await catalog.worksAtLocation(id, request.location.id),
    name,
    request.location,
  );
  return works.ok ? ok({ id, name }) : works;
}

/**
 * Validates services, professional and start time against the catalog and the
 * existing bookings, returning the catalog values and the blocks the booking
 * takes. The first failure wins, in this order: services, professional, the
 * professional at the location, the date, the start time, the occupied blocks.
 * `excludeId` is the booking being edited, which never blocks itself.
 */
export async function resolveSchedule(
  catalog: BookingCatalog,
  bookings: BookingReader,
  request: ScheduleRequest,
  excludeId?: string,
): Promise<Result<ResolvedSchedule>> {
  const selection = await catalog.resolveServices(
    request.serviceIds,
    request.duration,
  );
  if (!selection.ok) return selection;

  const assigned = await resolveProfessional(catalog, request, selection.value);
  if (!assigned.ok) return assigned;
  const professional = assigned.value;

  const validDate = checkDate(request.date);
  if (!validDate.ok) return validDate;
  const schedule = await catalog.getSchedule(request.location.id);
  if (!schedule.ok) return schedule;
  const window = resolveWindow(
    request.date,
    request.time,
    selection.value.services,
    selection.value.totalDuration,
    schedule.value,
  );
  if (!window.ok) return window;

  const occupied = occupiedSlots(
    await bookings.findOccupiedSlots(
      request.date,
      professional?.id ?? locationAgenda(request.location.id),
      excludeId,
    ),
  );
  const free = checkBlocksFree(
    window.value,
    occupied,
    professional?.name,
    request.date,
    request.time,
  );
  if (!free.ok) return err(free.error);

  return ok({
    services: selection.value.services.map(toBookedService),
    totalPrice: selection.value.totalPrice,
    totalDuration: selection.value.totalDuration,
    professional,
    location: request.location,
    slots: window.value,
  });
}
