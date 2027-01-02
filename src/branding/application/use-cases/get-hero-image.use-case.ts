import { Inject, Injectable } from '@nestjs/common';
import { Result, err, ok } from '../../../shared/domain/result';
import { HeroImageFile } from '../../domain/branding';
import { HeroImageNotFoundError } from '../../domain/branding.errors';
import { BRANDING_READER, BrandingReader } from '../ports/branding.reader';

/** The saved hero photo, or an Err(HeroImageNotFoundError) when there is none. */
@Injectable()
export class GetHeroImageUseCase {
  constructor(
    @Inject(BRANDING_READER) private readonly reader: BrandingReader,
  ) {}

  async execute(): Promise<Result<HeroImageFile>> {
    const image = await this.reader.findHeroImage();
    return image ? ok(image) : err(new HeroImageNotFoundError());
  }
}
