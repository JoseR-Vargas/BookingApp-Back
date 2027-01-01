import type { BookingMode } from '../../shared/domain/booking-mode';
import type { ServicePricing } from '../../shared/domain/service-pricing';
import type {
  OpenHours,
  WeeklySchedule,
} from '../../shared/domain/schedule/schedule';

/** A service as the availability answers show it. */
export interface OfferedService {
  id: string;
  name: string;
  duration: number;
}

/** A service the public page may publish; by the hour, `duration` is the minimum. */
export interface PublishedService extends OfferedService {
  pricing: ServicePricing;
}

export interface OfferedProfessional {
  id: string;
  name: string;
}

/** The services of the query and the professionals that offer ALL of them. */
export interface ServiceSelection {
  mode: BookingMode;
  /** In the order the client picked them. */
  services: OfferedService[];
  /** Empty in `location` mode. */
  professionals: OfferedProfessional[];
  /** Minutes of all the services back to back. */
  totalDuration: number;
}

export interface LocationSummary {
  id: string;
  name: string;
}

/** A location with the schedule its days are computed from. */
export interface AvailabilityLocation extends LocationSummary {
  schedule: WeeklySchedule;
}

const LOCATION_AGENDA = 'location:';

/**
 * The agenda of a location, where its bookings without professional go
 * (spec 52). It takes the place of a professional id wherever occupancy is
 * asked or stored; no professional can have it, as an id never has a colon.
 */
export const locationAgenda = (locationId: string): string =>
  `${LOCATION_AGENDA}${locationId}`;

export const isLocationAgenda = (agendaId: unknown): boolean =>
  typeof agendaId === 'string' && agendaId.startsWith(LOCATION_AGENDA);

/** The slots a (non-cancelled) booking blocks, in one agenda. */
export interface OccupiedBooking {
  /** A professional, or a `locationAgenda`. */
  professionalId: string;
  /** Slot start times ('HH:MM') the booking occupies. */
  slots: string[];
}

export interface ProfessionalAvailability {
  id: string;
  name: string;
  slots: string[];
}

/** A start time with who is free at it. */
export interface AvailableTime {
  time: string;
  professionals: { id: string; name: string }[];
}

export interface Availability {
  date: string;
  closed: boolean;
  mode: BookingMode;
  services: OfferedService[];
  totalDuration: number;
  professionals: ProfessionalAvailability[];
  /** The free starts of the location; only in `location` mode. */
  times?: AvailableTime[];
}

/** The day plus the location it was computed for. */
export type LocatedAvailability = Availability & { location: LocationSummary };

/** The settings of the public availability page. `serviceIds: null` = every service. */
export interface PublicSettings {
  enabled: boolean;
  days: number;
  serviceIds: string[] | null;
}

export interface PublicAvailabilityDay {
  date: string;
  closed: boolean;
  /** The stretches the location is open that day (spec 54); none when closed. */
  hours: OpenHours[];
  times: AvailableTime[];
}

export type PublicAvailability =
  | { enabled: false }
  | {
      enabled: true;
      services: PublishedService[];
      serviceId: string | null;
      /** Whose agenda the chosen service is booked in. */
      mode: BookingMode;
      /** The location the days were computed for. */
      locationId: string;
      /** Active locations, so the page can offer a selector. */
      locations: LocationSummary[];
      days: PublicAvailabilityDay[];
    };
