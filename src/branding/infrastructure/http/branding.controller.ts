import { Controller, Get, Res } from '@nestjs/common';
import { Response } from 'express';
import { currencyOf } from '../../../shared/domain/country';
import { respond } from '../../../shared/infrastructure/http/respond';
import { GetCountryUseCase } from '../../../tenancy/application/use-cases/get-country.use-case';
import { GetBrandingUseCase } from '../../application/use-cases/get-branding.use-case';
import { GetHeroImageUseCase } from '../../application/use-cases/get-hero-image.use-case';
import { GetLogoUseCase } from '../../application/use-cases/get-logo.use-case';
import { PublicBusiness, toPublicBranding } from './branding.presenter';

/**
 * The URL of an image carries `?v=<updatedAt>`, so a new one always gets a new URL;
 * a day of caching only delays a client that requests the bare path.
 */
const IMAGE_CACHE_CONTROL = 'public, max-age=86400';

const sendImage = (
  res: Response,
  image: { mimeType: string; data: Buffer },
): void => {
  res.set({
    'Content-Type': image.mimeType,
    'Cache-Control': IMAGE_CACHE_CONTROL,
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(image.data);
};

/** Public branding endpoints: no key required. */
@Controller('branding')
export class BrandingController {
  constructor(
    private readonly getBranding: GetBrandingUseCase,
    private readonly getLogo: GetLogoUseCase,
    private readonly getHeroImage: GetHeroImageUseCase,
    private readonly getCountry: GetCountryUseCase,
  ) {}

  @Get()
  async branding(): Promise<PublicBusiness> {
    const country = respond(await this.getCountry.execute());
    return {
      ...toPublicBranding(respond(await this.getBranding.execute())),
      country,
      currency: currencyOf(country),
    };
  }

  @Get('logo')
  async logo(@Res() res: Response): Promise<void> {
    sendImage(res, respond(await this.getLogo.execute()));
  }

  @Get('hero-image')
  async heroImage(@Res() res: Response): Promise<void> {
    sendImage(res, respond(await this.getHeroImage.execute()));
  }
}
