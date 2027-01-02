import { Controller, Get, Inject } from '@nestjs/common';
import { Country } from '../../../shared/domain/country';
import {
  SIGNUP_COUNTRIES,
  SignupCountries,
} from '../../application/ports/signup-countries.port';

/**
 * The countries the signup form offers (spec 60). Public, and of no business:
 * the tenant middleware exempts it.
 */
@Controller('signup/countries')
export class SignupCountriesController {
  constructor(
    @Inject(SIGNUP_COUNTRIES) private readonly countries: SignupCountries,
  ) {}

  @Get()
  list(): { countries: readonly Country[] } {
    return { countries: this.countries.enabled() };
  }
}
