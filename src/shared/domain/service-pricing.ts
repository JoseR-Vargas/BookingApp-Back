/**
 * How a service is charged (spec 56): one price for the whole service, or a
 * price per hour for the hours the client chooses.
 */
export const SERVICE_PRICINGS = ['fixed', 'hourly'] as const;
export type ServicePricing = (typeof SERVICE_PRICINGS)[number];

/**
 * The minutes asked for a service by the hour. `'minimum'` takes the shortest
 * one; `kept` is the duration of a booking that already exists, which counts
 * only while its service is still by the hour. Without it the client has not
 * chosen yet.
 */
export type RequestedDuration =
  | number
  | 'minimum'
  | { kept: number | undefined }
  | undefined;
