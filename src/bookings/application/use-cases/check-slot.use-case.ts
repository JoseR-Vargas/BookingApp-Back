import { Inject, Injectable } from '@nestjs/common';
import { Result, err, ok } from '../../../shared/domain/result';
import { locationAgenda } from '../../../availability/domain/availability';
import { occupiedSlots } from '../../../availability/domain/occupancy.rules';
import { MissingBookingData } from '../../domain/booking.errors';
import { windowSlotsFor } from '../../domain/booking.rules';
import { BOOKING_CATALOG, BookingCatalog } from '../ports/booking-catalog.port';
import { BOOKING_READER, BookingReader } from '../ports/booking.reader';

export interface CheckSlotInput {
  date: string;
  time: string;
  /** Services without professional are not available with one. */
  professionalId?: string;
  serviceIds: string[];
  /** Minutes of a service by the hour (spec 56). */
  duration?: number;
  /** Without it the default location is used. */
  locationId?: string;
}

/** Whether the professional (or the location) can take all the services starting at `time`. */
@Injectable()
export class CheckSlotUseCase {
  constructor(
    @Inject(BOOKING_CATALOG) private readonly catalog: BookingCatalog,
    @Inject(BOOKING_READER) private readonly reader: BookingReader,
  ) {}

  async execute(
    input: CheckSlotInput,
  ): Promise<Result<{ available: boolean }>> {
    const selection = await this.catalog.resolveServices(
      Array.isArray(input.serviceIds) ? input.serviceIds : [],
      input.duration,
    );
    if (!selection.ok) return selection;

    // An unknown or inactive location is simply not available.
    const location = await this.catalog.getLocation(
      typeof input.locationId === 'string' ? input.locationId : undefined,
    );
    if (!location.ok) return ok({ available: false });

    const schedule = await this.catalog.getSchedule(location.value.id);
    if (!schedule.ok) return schedule;
    const slots = windowSlotsFor(
      input.date,
      input.time,
      selection.value.totalDuration,
      schedule.value,
    );

    let agenda = locationAgenda(location.value.id);
    if (selection.value.mode === 'professional') {
      const { professionalId } = input;
      if (!professionalId) {
        return err(new MissingBookingData('Profesional es requerido'));
      }
      if (
        !selection.value.professionals.includes(professionalId) ||
        !(await this.catalog.worksAtLocation(professionalId, location.value.id))
      ) {
        return ok({ available: false });
      }
      agenda = professionalId;
    }

    if (selection.value.mode === 'location' && input.professionalId) {
      return ok({ available: false });
    }
    if (!slots) return ok({ available: false });

    const occupied = occupiedSlots(
      await this.reader.findOccupiedSlots(input.date, agenda),
    );
    return ok({ available: slots.every((slot) => !occupied.has(slot)) });
  }
}
