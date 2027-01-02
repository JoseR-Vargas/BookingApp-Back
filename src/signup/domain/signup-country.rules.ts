import { Country, isCountry } from '../../shared/domain/country';
import { DomainError } from '../../shared/domain/domain-error';
import { Result, err, ok } from '../../shared/domain/result';
import { CountryNotAvailable } from '../../tenancy/domain/tenant.errors';

/** Several countries are possible and the new business names none. */
export class CountryRequired extends DomainError {
  constructor() {
    super('validation', 'Elige el país del negocio.');
  }
}

/** The country of a new business (spec 60): the only enabled one may go unnamed. */
export function chooseSignupCountry(
  given: unknown,
  enabled: readonly Country[],
): Result<Country, DomainError> {
  if (given === undefined) {
    return enabled.length === 1 ? ok(enabled[0]) : err(new CountryRequired());
  }
  return isCountry(given) && enabled.includes(given)
    ? ok(given)
    : err(new CountryNotAvailable());
}
