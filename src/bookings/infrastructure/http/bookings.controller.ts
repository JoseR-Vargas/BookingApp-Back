// ===== CONTROLADOR DE RESERVAS =====
// The HTTP edge of the bookings module: same routes, same guards, same messages. The status now
// comes from the `kind` of the error (validation 400, not-found 404, conflict 409, unavailable
// 503) instead of looking for words inside the message.

import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import { Roles } from '../../../auth/infrastructure/http/roles.decorator';
import { DomainError } from '../../../shared/domain/domain-error';
import { Result } from '../../../shared/domain/result';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import { PublicRateLimitGuard } from '../../../shared/infrastructure/http/public-rate-limit.guard';
import { CancelBookingByTokenUseCase } from '../../application/use-cases/cancel-booking-by-token.use-case';
import { CheckSlotUseCase } from '../../application/use-cases/check-slot.use-case';
import { CreateBookingUseCase } from '../../application/use-cases/create-booking.use-case';
import { DeleteBookingUseCase } from '../../application/use-cases/delete-booking.use-case';
import { GetBookingUseCase } from '../../application/use-cases/get-booking.use-case';
import { GetCancellationUseCase } from '../../application/use-cases/get-cancellation.use-case';
import { GetStatisticsUseCase } from '../../application/use-cases/get-statistics.use-case';
import { ListBookingsUseCase } from '../../application/use-cases/list-bookings.use-case';
import { ListRecentBookingIdsUseCase } from '../../application/use-cases/list-recent-booking-ids.use-case';
import { UpdateBookingUseCase } from '../../application/use-cases/update-booking.use-case';
import {
  cancelTokenSchema,
  checkSlotSchema,
  createBookingSchema,
} from './booking.input';
import { toBookingJson, toCreatedBookingJson } from './booking.presenter';

/** The 500 of the bookings (spec 42): the detail goes to the log, never to the client. */
export const BOOKING_INTERNAL_ERROR_MESSAGE =
  'Error interno. Probá de nuevo en unos minutos.';

const logger = new Logger('BookingsController');

/** The Nest exception each kind means: the body is the one the API has always sent. */
const BY_KIND = {
  validation: (message: string) => new BadRequestException(message),
  'not-found': (message: string) => new NotFoundException(message),
  conflict: (message: string) => new ConflictException(message),
  forbidden: (message: string) => new ForbiddenException(message),
  unavailable: (message: string) => new ServiceUnavailableException(message),
} as const;

/** A domain failure keeps its message and gets the status its kind means. */
function toHttpException(error: unknown): HttpException {
  if (error instanceof DomainError) {
    const build = BY_KIND[error.kind] ?? BY_KIND.validation;
    return build(error.message);
  }
  if (error instanceof HttpException) {
    return error;
  }
  logger.error(
    `Unexpected booking error: ${
      error instanceof Error ? (error.stack ?? error.message) : String(error)
    }`,
  );
  return new InternalServerErrorException({
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    message: BOOKING_INTERNAL_ERROR_MESSAGE,
  });
}

/** Runs a use case and unwraps its Result, or fails with the matching HTTP error. */
async function unwrap<T>(run: () => Promise<Result<T>>): Promise<T> {
  try {
    const result = await run();
    if (!result.ok) throw toHttpException(result.error);
    return result.value;
  } catch (error) {
    if (error instanceof HttpException) throw error;
    throw toHttpException(error);
  }
}

// Use 'bookings' because a global prefix 'api' is set in main.ts.
// Public: creating a booking, checking availability and the token-based cancel
// routes. Everything that reads or changes bookings in general is admin only.
@Controller('bookings')
export class BookingsController {
  constructor(
    private readonly createBooking: CreateBookingUseCase,
    private readonly listBookings: ListBookingsUseCase,
    private readonly listRecentIds: ListRecentBookingIdsUseCase,
    private readonly getBooking: GetBookingUseCase,
    private readonly updateBooking: UpdateBookingUseCase,
    private readonly deleteBooking: DeleteBookingUseCase,
    private readonly getCancellationUseCase: GetCancellationUseCase,
    private readonly cancelBookingUseCase: CancelBookingByTokenUseCase,
    private readonly checkSlot: CheckSlotUseCase,
    private readonly getStatisticsUseCase: GetStatisticsUseCase,
  ) {}

  @Post()
  @UseGuards(PublicRateLimitGuard)
  async create(@Body() body: unknown) {
    const input = parseInput(createBookingSchema, body);
    const created = await unwrap(() => this.createBooking.execute(input));
    return toCreatedBookingJson(created.booking, created.cancelToken);
  }

  /**
   * Public cancel page for the client. Authorised by the secret token in the
   * URL alone, so these two routes stay outside the admin guard.
   */
  @Get('cancel/:token')
  getCancellation(@Param('token') token: string) {
    const input = parseInput(cancelTokenSchema, { token });
    return unwrap(() => this.getCancellationUseCase.execute(input.token));
  }

  @Post('cancel/:token')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('token') token: string) {
    const input = parseInput(cancelTokenSchema, { token });
    return unwrap(() => this.cancelBookingUseCase.execute(input.token));
  }

  @UseGuards(AdminAuthGuard)
  @Get('statistics')
  getStatistics() {
    return unwrap(() => this.getStatisticsUseCase.execute());
  }

  @Post('availability')
  checkAvailability(@Body() body: unknown) {
    const input = parseInput(checkSlotSchema, body);
    return unwrap(() => this.checkSlot.execute(input));
  }

  @UseGuards(AdminAuthGuard)
  @Get()
  async findAll() {
    const bookings = await unwrap(() => this.listBookings.execute());
    return bookings.map(toBookingJson);
  }

  /**
   * The ids of the latest bookings: what the panel polls to know that a
   * booking arrived (there is no live socket in a serverless deployment).
   * It carries no data of the client.
   */
  @UseGuards(AdminAuthGuard)
  @Get('ids')
  async findRecentIds() {
    const ids = await unwrap(() => this.listRecentIds.execute());
    return { ids };
  }

  @UseGuards(AdminAuthGuard)
  @Get(':id')
  async findOne(@Param('id') id: string) {
    // A malformed id fails inside the store: the error escapes to Nest, as it always did.
    const booking = await this.getBooking.execute(id).then((result) => {
      if (!result.ok) throw toHttpException(result.error);
      return result.value;
    });
    return booking ? toBookingJson(booking) : null;
  }

  @UseGuards(AdminAuthGuard)
  @Roles('staff', 'owner')
  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: unknown) {
    const booking = await unwrap(() =>
      this.updateBooking.execute(id, body as never),
    );
    return booking ? toBookingJson(booking) : null;
  }

  @UseGuards(AdminAuthGuard)
  @Roles('staff', 'owner')
  @Delete(':id')
  async remove(@Param('id') id: string) {
    const booking = await this.deleteBooking.execute(id).then((result) => {
      if (!result.ok) throw toHttpException(result.error);
      return result.value;
    });
    return booking ? toBookingJson(booking) : null;
  }
}
