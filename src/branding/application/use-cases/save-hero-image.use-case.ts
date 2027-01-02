import { Inject, Injectable } from '@nestjs/common';
import { Result, err, ok } from '../../../shared/domain/result';
import { Branding } from '../../domain/branding';
import {
  BRANDING_MESSAGES,
  InvalidHeroImageError,
} from '../../domain/branding.errors';
import {
  HeroSettingsDraft,
  validateHeroFile,
  validateHeroSettings,
} from '../../domain/hero-image.rules';
import { BRANDING_WRITER, BrandingWriter } from '../ports/branding.writer';
import { CLOCK, Clock } from '../ports/clock.port';

export interface SaveHeroImageCommand {
  settings: HeroSettingsDraft;
  /** Without it only the settings of the saved photo change. */
  file?: { mimeType: string; data: Buffer };
}

/** Validates and saves the hero photo, or only its settings when no file is sent. */
@Injectable()
export class SaveHeroImageUseCase {
  constructor(
    @Inject(BRANDING_WRITER) private readonly writer: BrandingWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Answers Err(InvalidHeroImageError) when a rule breaks; nothing is saved then. */
  async execute(command: SaveHeroImageCommand): Promise<Result<Branding>> {
    const settings = validateHeroSettings(command.settings);
    if (!settings.ok) return settings;

    if (!command.file) {
      const saved = await this.writer.saveHeroSettings(settings.value);
      return saved
        ? ok(saved)
        : err(new InvalidHeroImageError(BRANDING_MESSAGES.missingHeroImage));
    }

    const file = validateHeroFile(command.file.mimeType, command.file.data);
    if (!file.ok) return file;
    return ok(
      await this.writer.saveHeroImage({
        ...settings.value,
        ...file.value,
        updatedAt: this.clock.now(),
      }),
    );
  }
}
