import {
  COUNTRIES,
  Country,
  DEFAULT_COUNTRY,
  isCountry,
} from '../../shared/domain/country';
import { SignupCountries } from '../application/ports/signup-countries.port';

/**
 * `SIGNUP_COUNTRIES`: a list separated by commas; only Uruguay when it is not
 * set. It is read once, at startup: a typo stops the application instead of
 * closing the signup of a country in silence.
 */
export class EnvSignupCountries implements SignupCountries {
  private readonly countries: readonly Country[];

  constructor(env: Record<string, string | undefined>) {
    this.countries = parse(env.SIGNUP_COUNTRIES ?? '');
  }

  enabled(): readonly Country[] {
    return this.countries;
  }
}

function parse(value: string): readonly Country[] {
  if (value.trim() === '') return [DEFAULT_COUNTRY];
  const names = value.split(',').map((name) => name.trim().toUpperCase());
  if (!names.every(isCountry)) {
    throw new Error(
      `SIGNUP_COUNTRIES="${value}" is not valid. Use a comma-separated list of: ${COUNTRIES.join(', ')}.`,
    );
  }
  return [...new Set(names)];
}
