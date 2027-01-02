import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, trusted } from 'mongoose';
import { BrandingReader } from '../../../application/ports/branding.reader';
import { BrandingWriter } from '../../../application/ports/branding.writer';
import {
  BrandLogo,
  Branding,
  BrandingContent,
  DEFAULT_COLORS,
  HeroImageFile,
  HeroImageSettings,
  HomeTexts,
} from '../../../domain/branding';
import { BRANDING_KEY, BrandingRecord } from './branding.entity';
import { toBranding, toHeroImageFile, toLogoRecord } from './branding.mapper';

/** The branding is read on every visit; the bytes of the hero photo only to serve it. */
const WITHOUT_HERO_BYTES = { 'heroImage.data': 0 } as const;

/** Reads and writes the single `branding` document through its Mongoose model. */
@Injectable()
export class MongoBrandingRepository implements BrandingReader, BrandingWriter {
  constructor(
    @InjectModel(BrandingRecord.name)
    private readonly model: Model<BrandingRecord>,
  ) {}

  async find(): Promise<Branding | null> {
    const record = await this.model
      .findOne({ key: BRANDING_KEY }, WITHOUT_HERO_BYTES)
      .lean<BrandingRecord>()
      .exec();
    return record ? toBranding(record) : null;
  }

  async findHeroImage(): Promise<HeroImageFile | null> {
    const record = await this.model
      .findOne({ key: BRANDING_KEY }, { heroImage: 1 })
      .lean<BrandingRecord>()
      .exec();
    return record?.heroImage ? toHeroImageFile(record.heroImage) : null;
  }

  saveBranding(content: BrandingContent): Promise<Branding> {
    return this.upsert(
      { businessName: content.businessName, colors: content.colors },
      { logo: null },
    );
  }

  saveLogo(logo: BrandLogo): Promise<Branding> {
    return this.upsert(
      { logo: toLogoRecord(logo) },
      { businessName: null, colors: { ...DEFAULT_COLORS } },
    );
  }

  deleteLogo(): Promise<Branding> {
    return this.upsert(
      { logo: null },
      { businessName: null, colors: { ...DEFAULT_COLORS } },
    );
  }

  saveHomeTexts(homeTexts: HomeTexts): Promise<Branding> {
    return this.upsert(
      { homeTexts },
      { businessName: null, colors: { ...DEFAULT_COLORS }, logo: null },
    );
  }

  saveHeroImage(heroImage: HeroImageFile): Promise<Branding> {
    return this.upsert(
      { heroImage },
      { businessName: null, colors: { ...DEFAULT_COLORS }, logo: null },
    );
  }

  async saveHeroSettings({
    focus,
    intensity,
  }: HeroImageSettings): Promise<Branding | null> {
    const record = await this.model
      .findOneAndUpdate(
        { key: BRANDING_KEY, heroImage: trusted({ $ne: null }) },
        {
          $set: { 'heroImage.focus': focus, 'heroImage.intensity': intensity },
        },
        { new: true, projection: WITHOUT_HERO_BYTES },
      )
      .lean<BrandingRecord>()
      .exec();
    return record ? toBranding(record) : null;
  }

  deleteHeroImage(): Promise<Branding> {
    return this.upsert(
      { heroImage: null },
      { businessName: null, colors: { ...DEFAULT_COLORS }, logo: null },
    );
  }

  /** `$set` the given fields; `onInsert` fills the rest of a new document. */
  private async upsert(
    set: Partial<BrandingRecord>,
    onInsert: Partial<BrandingRecord>,
  ): Promise<Branding> {
    const record = await this.model
      .findOneAndUpdate(
        { key: BRANDING_KEY },
        { $set: set, $setOnInsert: onInsert },
        { upsert: true, new: true, projection: WITHOUT_HERO_BYTES },
      )
      .lean<BrandingRecord>()
      .exec();
    return toBranding(record);
  }
}
