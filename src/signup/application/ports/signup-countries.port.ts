import { Country } from '../../../shared/domain/country';

/** The countries whose businesses may sign up by themselves (spec 60). Never empty. */
export interface SignupCountries {
  enabled(): readonly Country[];
}

export const SIGNUP_COUNTRIES = Symbol('SIGNUP_COUNTRIES');
