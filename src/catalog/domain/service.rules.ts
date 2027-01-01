import { Result, err, ok } from '../../shared/domain/result';
import {
  SERVICE_PRICINGS,
  ServicePricing,
} from '../../shared/domain/service-pricing';
import { InvalidCatalogDataError } from './catalog.errors';
import {
  FieldResult,
  FieldSpec,
  bool,
  integerBetween,
  fail,
  parseFields,
  text,
} from './field.rules';
import { NewService, Service } from './service';
import { FIXED_DURATION_MESSAGE, checkPricing } from './service-duration.rules';

export const DEFAULT_ICON = 'fas fa-star';

/** What an admin may set when creating a service. */
export interface ServiceInput {
  name: string;
  description: string;
  price: number;
  duration: number;
  pricing: ServicePricing;
  maxDuration: number | null;
  professionals: string[];
  active: boolean;
}

/** An empty list is a service booked against the location (spec 52). */
const professionalIds = (
  value: unknown,
  field: string,
): FieldResult<string[]> => {
  if (!Array.isArray(value)) {
    return fail(`${field} must be an array of professional ids`);
  }
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== 'string' || id.trim() === '') {
      return fail(`${field} must contain only ids (non-empty strings)`);
    }
    ids.push(id.trim());
  }
  return ok([...new Set(ids)]);
};

const pricing = (value: unknown): FieldResult<ServicePricing> => {
  const known = SERVICE_PRICINGS.find((candidate) => candidate === value);
  return known ? ok(known) : fail('pricing must be "fixed" or "hourly"');
};

const maxDuration = (value: unknown): FieldResult<number | null> =>
  value === null
    ? ok(null)
    : integerBetween(
        1,
        1440,
        'Las horas van de a media hora, entre 0,5 y 24.',
      )(value);

const SERVICE_FIELDS: {
  [K in keyof ServiceInput]: FieldSpec<ServiceInput[K]>;
} = {
  name: { parse: text(1, 80) },
  description: { parse: text(0, 300), defaultValue: '' },
  price: {
    parse: integerBetween(
      0,
      Number.MAX_SAFE_INTEGER,
      'price must be an integer >= 0',
    ),
  },
  duration: {
    // The limit of each way of charging is checked on the whole service.
    parse: integerBetween(5, Number.MAX_SAFE_INTEGER, FIXED_DURATION_MESSAGE),
  },
  pricing: { parse: pricing, defaultValue: 'fixed' },
  maxDuration: { parse: maxDuration, defaultValue: null },
  professionals: { parse: professionalIds },
  active: { parse: bool, defaultValue: true },
};

export const validateServiceCreate = (
  body: unknown,
): FieldResult<ServiceInput> => {
  const parsed = parseFields(body, SERVICE_FIELDS, 'create');
  if (!parsed.ok) return parsed;
  const input = parsed.value as ServiceInput;
  const pricing = checkPricing(input);
  return pricing.ok ? ok(input) : pricing;
};

export const validateServiceUpdate = (
  body: unknown,
): FieldResult<Partial<ServiceInput>> =>
  parseFields(body, SERVICE_FIELDS, 'update');

/** Whether an edit needs the stored service to be judged (spec 56). */
export const changesPricing = (patch: Partial<ServiceInput>): boolean =>
  patch.pricing !== undefined ||
  patch.duration !== undefined ||
  patch.maxDuration !== undefined;

/**
 * The edit of the duration or the way of charging, checked on the service it
 * leaves. Going back to a fixed price drops the stored maximum.
 */
export function repriceService(
  current: Service,
  patch: Partial<ServiceInput>,
): FieldResult<Partial<ServiceInput>> {
  const backToFixed =
    current.pricing === 'hourly' &&
    patch.pricing === 'fixed' &&
    patch.maxDuration === undefined;
  const complete = backToFixed ? { ...patch, maxDuration: null } : patch;
  const checked = checkPricing({ ...current, ...complete });
  return checked.ok ? ok(complete) : checked;
}

/** Every professional a service names must exist (active or not). */
export function ensureProfessionalsExist(
  ids: string[],
  knownIds: readonly string[],
): Result<string[], InvalidCatalogDataError> {
  const known = new Set(knownIds);
  const missing = ids.filter((id) => !known.has(id));
  return missing.length > 0
    ? err(
        new InvalidCatalogDataError(
          `professionals not found: ${missing.join(', ')}`,
        ),
      )
    : ok(ids);
}

/** The document of a new service: the input plus the default icon. */
export const newService = (input: ServiceInput): NewService => ({
  ...input,
  icon: DEFAULT_ICON,
});
