import { Inject, Injectable } from '@nestjs/common';
import { Result, ok } from '../../../shared/domain/result';
import { Branding } from '../../domain/branding';
import {
  HomeTextsDraft,
  validateHomeTexts,
} from '../../domain/home-texts.rules';
import { BRANDING_WRITER, BrandingWriter } from '../ports/branding.writer';

/** Validates and replaces the home texts; name, colors and logo are kept. */
@Injectable()
export class SaveHomeTextsUseCase {
  constructor(
    @Inject(BRANDING_WRITER) private readonly writer: BrandingWriter,
  ) {}

  /** Answers Err(InvalidBrandingError) when a text breaks a rule; nothing is saved then. */
  async execute(draft: HomeTextsDraft): Promise<Result<Branding>> {
    const texts = validateHomeTexts(draft);
    if (!texts.ok) return texts;
    return ok(await this.writer.saveHomeTexts(texts.value));
  }
}
