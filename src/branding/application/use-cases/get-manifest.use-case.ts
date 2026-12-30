// ===== CASO DE USO: MANIFEST DE LA APP DEL NEGOCIO =====
// What makes the panel of a business installable on a phone (spec 37). It is the Web App Manifest of THAT
// business: its name, its colors, its logo as the icon and its own address as the start of the app, so a phone
// can hold the apps of two businesses without mixing them. The business is the one of the request.
// Since spec 50 a business has two apps: the one of its clients (its public page) and the one of its panel.
import { Inject, Injectable } from '@nestjs/common';
import { AppKind } from '../../domain/app-kind';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { Result, ok } from '../../../shared/domain/result';
import { defaultBranding } from '../../domain/branding';
import { BRANDING_READER, BrandingReader } from '../ports/branding.reader';

/** The icons of BookingApp, for a business that has no logo. */
const PLATFORM_ICONS = [
  { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  {
    src: '/icon-maskable-512.png',
    sizes: '512x512',
    type: 'image/png',
    purpose: 'maskable',
  },
] as const;

/** What a phone shows under the icon: it cuts a long name, never the name of the app itself. */
const SHORT_NAME_LENGTH = 12;

export interface WebManifestIcon {
  src: string;
  sizes: string;
  type?: string;
  purpose: 'any' | 'maskable';
}

export interface WebManifest {
  id: string;
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: 'standalone';
  theme_color: string;
  background_color: string;
  icons: WebManifestIcon[];
}

/** `barberia-sur` -> `Barberia Sur`: the name of a business that never saved its branding. */
const nameOfSlug = (slug: string): string =>
  slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

interface AppIdentity {
  name: string;
  shortName: string;
  address: string;
}

/**
 * What tells the two apps of a business apart on a phone (spec 50). The client app carries the name of the
 * business and opens its public page; the panel app carries "Panel", so an owner with both can tell them apart.
 */
const APPS: Record<AppKind, (name: string, slug: string) => AppIdentity> = {
  client: (name, slug) => ({ name, shortName: name, address: `/n/${slug}` }),
  panel: (name, slug) => ({
    name: `${name} Panel`,
    shortName: `Panel ${name}`,
    address: `/n/${slug}/admin`,
  }),
};

@Injectable()
export class GetManifestUseCase {
  constructor(
    @Inject(BRANDING_READER) private readonly reader: BrandingReader,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
  ) {}

  async execute(app: AppKind = 'panel'): Promise<Result<WebManifest>> {
    const slug = this.context.current().slug;
    const branding = (await this.reader.find()) ?? defaultBranding();
    const businessName = branding.businessName ?? nameOfSlug(slug);
    const { name, shortName, address } = APPS[app](businessName, slug);
    const icons: WebManifestIcon[] = branding.logo
      ? ['any', 'maskable'].map((purpose) => ({
          // The URL names the business (a request for an icon carries no header) and changes with the logo.
          src: `/api/branding/logo?tenant=${encodeURIComponent(slug)}&v=${branding.logo?.updatedAt.getTime()}`,
          sizes: '512x512',
          purpose: purpose as 'any' | 'maskable',
        }))
      : PLATFORM_ICONS.map((icon) => ({ ...icon }));
    return ok({
      // The id keeps an app installed before spec 50 the same app: for the panel it is its old start_url.
      id: address,
      name,
      short_name: shortName.slice(0, SHORT_NAME_LENGTH).trim(),
      start_url: address,
      scope: address,
      display: 'standalone',
      theme_color: branding.colors.accent,
      background_color: branding.colors.background,
      icons,
    });
  }
}
