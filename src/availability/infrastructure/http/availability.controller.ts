import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import { PublicRateLimitGuard } from '../../../shared/infrastructure/http/public-rate-limit.guard';
import { respond } from '../../../shared/infrastructure/http/respond';
import { GetAvailabilityUseCase } from '../../application/use-cases/get-availability.use-case';
import { LocatedAvailability } from '../../domain/availability';
import {
  availabilityQuerySchema,
  parseAvailabilityQuery,
} from './availability.input';

/** Bookable start times of a day (public: the booking modal reads it). */
@Controller('availability')
@UseGuards(PublicRateLimitGuard)
export class AvailabilityController {
  constructor(private readonly getAvailability: GetAvailabilityUseCase) {}

  @Get()
  async get(@Query() raw: unknown): Promise<LocatedAvailability> {
    const { date, serviceIds, locationId, duration } = parseInput(
      availabilityQuerySchema,
      raw,
    );
    const query = respond(
      parseAvailabilityQuery(date, serviceIds, locationId, duration),
    );
    return respond(await this.getAvailability.execute(query));
  }
}
