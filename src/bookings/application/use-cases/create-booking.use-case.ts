import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  PLAN_GATE,
  PlanGate,
} from '../../../shared/application/plan-gate.port';
import {
  STORAGE_GATE,
  StorageGate,
} from '../../../shared/application/storage-gate.port';
import { BookingMode } from '../../../shared/domain/booking-mode';
import { Result, err, ok } from '../../../shared/domain/result';
import { StorageLimitReached } from '../../../shared/domain/storage-limit.error';
import { BookingPlace, CreatedBooking } from '../../domain/booking';
import {
  BlockAlreadyTaken,
  InvalidBooking,
  InvalidDuration,
  MixedServices,
  ProfessionalNotTaken,
  TrialLimitReached,
} from '../../domain/booking.errors';
import {
  BookingRequest,
  durationOf,
  requireBookingFields,
  serviceIdsOf,
} from '../../domain/booking.rules';
import { BOOKING_CATALOG, BookingCatalog } from '../ports/booking-catalog.port';
import {
  BOOKING_NOTIFIER,
  BookingNotifier,
} from '../ports/booking-notifier.port';
import { BOOKING_READER, BookingReader } from '../ports/booking.reader';
import { BOOKING_WRITER, BookingWriter } from '../ports/booking.writer';
import { CANCEL_TOKENS, CancelTokens } from '../ports/cancel-tokens.port';
import { TRIAL_GATE, TrialGate } from '../ports/trial-gate.port';
import { resolveSchedule } from './resolve-schedule';

export interface CreateBookingInput extends BookingRequest {
  client?: {
    name?: string;
    id?: string;
    email?: string;
    phone?: string;
  } | null;
  /** `duration`: minutes, only for a service by the hour (spec 56). */
  services?: { id?: string; duration?: number }[] | null;
  professional?: { id?: string; name?: string } | null;
  /** Only `id` is trusted; the name comes from the catalog. */
  location?: { id?: unknown } | null;
  notes?: string;
}

/**
 * Creates a confirmed booking. Everything but the client data is derived from
 * the catalog; the cancel token is returned once and only its hash is stored.
 * A business whose free trial is over answers `TrialLimitReached` first, and
 * one over its storage quota answers `StorageLimitReached` (spec 22). A business
 * with a subscription answers to its plan instead of the trial (spec 23).
 * Duplicates per client are NOT checked: a client may book with different
 * professionals at the same time.
 */
@Injectable()
export class CreateBookingUseCase {
  constructor(
    @Inject(BOOKING_CATALOG) private readonly catalog: BookingCatalog,
    @Inject(BOOKING_READER) private readonly reader: BookingReader,
    @Inject(BOOKING_WRITER) private readonly writer: BookingWriter,
    @Inject(CANCEL_TOKENS) private readonly tokens: CancelTokens,
    @Inject(BOOKING_NOTIFIER) private readonly notifier: BookingNotifier,
    @Inject(TRIAL_GATE) private readonly trial: TrialGate,
    @Optional()
    @Inject(STORAGE_GATE)
    private readonly storage?: StorageGate,
    // The plan of the business, when it has a subscription (spec 23).
    @Optional() @Inject(PLAN_GATE) private readonly plans?: PlanGate,
  ) {}

  async execute(input: CreateBookingInput): Promise<Result<CreatedBooking>> {
    // A subscription governs the business (spec 23): its limits and its end
    // answer first, and a business that pays is not blocked by its old trial.
    const plan = await this.plans?.check('booking');
    if (plan && !plan.ok) return plan;
    const governedByPlan = plan?.value.governs === true;
    // Otherwise a business whose trial is over takes no new bookings (spec 21).
    if (!governedByPlan && !(await this.trial.allowsNewBookings())) {
      return err(new TrialLimitReached());
    }
    // ...nor does a business over its storage quota (spec 22).
    if (this.storage && !(await this.storage.allowsNewData())) {
      return err(new StorageLimitReached());
    }
    const mode = await this.requestedMode(input);
    if (!mode.ok) return mode;
    // A name alone is a professional too: refused, never dropped (spec 55).
    if (mode.value === 'location' && input.professional?.name) {
      return err(new ProfessionalNotTaken());
    }
    const required = requireBookingFields(input, mode.value);
    if (!required.ok) return required;

    const location = await this.requestedLocation(input.location);
    if (!location.ok) return location;

    const resolved = await resolveSchedule(this.catalog, this.reader, {
      serviceIds: serviceIdsOf(input.services),
      duration: durationOf(input.services),
      professionalId: input.professional?.id,
      date: input.date!,
      time: input.time!,
      location: location.value,
    });
    if (!resolved.ok) return resolved;

    const cancelToken = this.tokens.generate();
    const saved = await this.writer.create(
      {
        client: input.client as never,
        date: input.date!,
        time: input.time!,
        notes: input.notes,
        ...resolved.value,
        status: 'confirmed',
      },
      this.tokens.hash(cancelToken),
      new BlockAlreadyTaken(
        resolved.value.professional?.name,
        input.date!,
        input.time!,
      ),
    );
    if (!saved.ok) return saved;

    await this.notifier.created(saved.value, cancelToken);
    return ok({ booking: saved.value, cancelToken });
  }

  /**
   * Whose agenda the request takes. Only a request without professional asks
   * the catalog: its services may not need one (spec 52). A selection that
   * cannot be resolved needs one, except for a mix of both kinds or a
   * wrong duration, whose own messages explain more.
   */
  private async requestedMode(
    input: CreateBookingInput,
  ): Promise<Result<BookingMode>> {
    const serviceIds = serviceIdsOf(input.services);
    if (input.professional?.id || !input.date || !input.time) {
      return ok('professional');
    }
    const selection = await this.catalog.resolveServices(
      serviceIds,
      durationOf(input.services),
    );
    if (selection.ok) return ok(selection.value.mode);
    return selection.error instanceof MixedServices ||
      selection.error instanceof InvalidDuration
      ? selection
      : ok('professional');
  }

  /**
   * The location a new booking is made at. A given id must be an active
   * location; without one the default location is used only while a single
   * location is active.
   */
  private async requestedLocation(
    requested: { id?: unknown } | undefined | null,
  ): Promise<Result<BookingPlace>> {
    if (requested?.id !== undefined && requested?.id !== null) {
      return this.catalog.getLocation(
        typeof requested.id === 'string' ? requested.id : '',
      );
    }
    const active = await this.catalog.getActiveLocations();
    if (active.length > 1) {
      return err(new InvalidBooking('debes elegir un local'));
    }
    return this.catalog.getLocation();
  }
}
