import { Body, Controller, Delete, Put, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import { Roles } from '../../../auth/infrastructure/http/roles.decorator';
import { respond } from '../../../shared/infrastructure/http/respond';
import { DeleteHeroImageUseCase } from '../../application/use-cases/delete-hero-image.use-case';
import { DeleteLogoUseCase } from '../../application/use-cases/delete-logo.use-case';
import { SaveBrandingUseCase } from '../../application/use-cases/save-branding.use-case';
import { SaveHeroImageUseCase } from '../../application/use-cases/save-hero-image.use-case';
import { SaveHomeTextsUseCase } from '../../application/use-cases/save-home-texts.use-case';
import { SaveLogoUseCase } from '../../application/use-cases/save-logo.use-case';
import {
  parseBrandingInput,
  parseHeroImageInput,
  parseHomeTextsInput,
  parseLogoInput,
} from './branding.input';
import { PublicBranding, toPublicBranding } from './branding.presenter';

/** Branding configuration endpoints, all behind the admin key. */
@Controller('admin/branding')
@UseGuards(AdminAuthGuard)
@Roles('owner')
export class BrandingAdminController {
  constructor(
    private readonly saveBranding: SaveBrandingUseCase,
    private readonly saveLogo: SaveLogoUseCase,
    private readonly deleteLogo: DeleteLogoUseCase,
    private readonly saveHomeTexts: SaveHomeTextsUseCase,
    private readonly saveHeroImage: SaveHeroImageUseCase,
    private readonly deleteHeroImage: DeleteHeroImageUseCase,
  ) {}

  @Put()
  async putBranding(@Body() body: unknown): Promise<PublicBranding> {
    return toPublicBranding(
      respond(await this.saveBranding.execute(parseBrandingInput(body))),
    );
  }

  @Put('home-texts')
  async putHomeTexts(@Body() body: unknown): Promise<PublicBranding> {
    return toPublicBranding(
      respond(await this.saveHomeTexts.execute(parseHomeTextsInput(body))),
    );
  }

  @Put('hero-image')
  async putHeroImage(@Body() body: unknown): Promise<PublicBranding> {
    return toPublicBranding(
      respond(await this.saveHeroImage.execute(parseHeroImageInput(body))),
    );
  }

  @Delete('hero-image')
  async removeHeroImage(): Promise<PublicBranding> {
    return toPublicBranding(respond(await this.deleteHeroImage.execute()));
  }

  @Put('logo')
  async putLogo(@Body() body: unknown): Promise<PublicBranding> {
    return toPublicBranding(
      respond(await this.saveLogo.execute(parseLogoInput(body))),
    );
  }

  @Delete('logo')
  async removeLogo(): Promise<PublicBranding> {
    return toPublicBranding(respond(await this.deleteLogo.execute()));
  }
}
