// ===== LECTOR DE ACTIVIDAD DE RESERVAS =====
// What the rest of the system asks about the bookings of a professional or a service: how many
// confirmed bookings are coming, and whether any booking points at them. The store is the
// bookings collection, read through the same entity the repository uses.

import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, trusted } from 'mongoose';
import {
  DatedBooking,
  datesSharingBlocks,
  slotsFrom,
} from '../../../../availability/domain/occupancy.rules';
import { Booking } from './booking.entity';
import { BookingActivityReader } from '../../../application/ports/booking-activity.reader';

@Injectable()
export class MongoBookingActivityReader implements BookingActivityReader {
  constructor(
    @InjectModel(Booking.name)
    private readonly model: Model<Booking>,
  ) {}

  async findOccupied(
    date: string,
    professionalIds: string[],
  ): Promise<{ professionalId: string; slots: string[] }[]> {
    const bookings = await this.model
      .find({
        date: trusted({ $in: datesSharingBlocks(date) }),
        status: trusted({ $ne: 'cancelled' }),
        'professional.id': trusted({ $in: professionalIds }),
      })
      .select('date professional.id slots')
      .lean<(DatedBooking & { professional: { id: string } })[]>()
      .exec();
    return bookings
      .map((booking) => ({
        professionalId: booking.professional.id,
        slots: slotsFrom(date, booking),
      }))
      .filter(({ slots }) => slots.length > 0);
  }

  countUpcomingConfirmedOfProfessional(
    professionalId: string,
    today: string,
  ): Promise<number> {
    return this.model
      .countDocuments({
        'professional.id': professionalId,
        status: 'confirmed',
        date: trusted({ $gte: today }),
      })
      .exec();
  }

  async hasAnyOfProfessional(professionalId: string): Promise<boolean> {
    const found = await this.model
      .exists({ 'professional.id': professionalId })
      .exec();
    return found !== null;
  }

  countUpcomingConfirmedOfService(
    serviceId: string,
    today: string,
  ): Promise<number> {
    return this.model
      .countDocuments({
        'services.id': serviceId,
        status: 'confirmed',
        date: trusted({ $gte: today }),
      })
      .exec();
  }

  async hasAnyOfService(serviceId: string): Promise<boolean> {
    const found = await this.model.exists({ 'services.id': serviceId }).exec();
    return found !== null;
  }
}
