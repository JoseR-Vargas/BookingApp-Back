import { Tenant } from '../../../shared/application/tenant-context.port';
import { DEFAULT_COLORS, defaultBranding } from '../../domain/branding';
import { InMemoryBrandingRepository } from '../../infrastructure/persistence/in-memory/in-memory-branding.repository';
import { GetManifestUseCase } from './get-manifest.use-case';

const tenant = (slug: string): Tenant => ({ id: `id-${slug}`, slug });

const LOGO = {
  mimeType: 'image/png' as const,
  data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
  updatedAt: new Date('2026-12-01T10:00:00.000Z'),
};

const build = (slug = 'sur') => {
  const branding = new InMemoryBrandingRepository();
  const current = { current: () => tenant(slug) };
  return { branding, manifest: new GetManifestUseCase(branding, current) };
};

describe('GetManifestUseCase (spec 37)', () => {
  it('names the panel app after the business plus "Panel" and starts at the panel of that business only (spec 50)', async () => {
    const { branding, manifest } = build('sur');
    branding.seed({ ...defaultBranding(), businessName: 'Barbería Sur' });
    const result = await manifest.execute();
    expect(result.ok && result.value).toMatchObject({
      id: '/n/sur/admin',
      name: 'Barbería Sur Panel',
      short_name: 'Panel Barber',
      start_url: '/n/sur/admin',
      scope: '/n/sur/admin',
      display: 'standalone',
    });
  });

  it('answers the same panel manifest when the panel is asked for by name (spec 50)', async () => {
    const { branding, manifest } = build('sur');
    branding.seed({ ...defaultBranding(), businessName: 'Barbería Sur' });
    expect(await manifest.execute('panel')).toEqual(await manifest.execute());
  });

  it('cuts the short name to 12 characters, never the name', async () => {
    const { branding, manifest } = build('sur');
    branding.seed({
      ...defaultBranding(),
      businessName: 'Barbería Sur de la Costa',
    });
    const result = await manifest.execute('client');
    expect(result.ok && result.value.name).toBe('Barbería Sur de la Costa');
    expect(result.ok && result.value.short_name).toBe('Barbería Sur');
    expect(result.ok && result.value.short_name.length).toBeLessThanOrEqual(12);
    const panel = await manifest.execute('panel');
    expect(panel.ok && panel.value.short_name.length).toBeLessThanOrEqual(12);
  });

  it('starts the client app at the public page of the business, named after the business (spec 50)', async () => {
    const { branding, manifest } = build('sur');
    branding.seed({ ...defaultBranding(), businessName: 'Barbería Sur' });
    const result = await manifest.execute('client');
    expect(result.ok && result.value).toMatchObject({
      id: '/n/sur',
      name: 'Barbería Sur',
      short_name: 'Barbería Sur',
      start_url: '/n/sur',
      scope: '/n/sur',
      display: 'standalone',
    });
  });

  it('gives the client app the same colors and icons as the panel app (spec 50)', async () => {
    const { branding, manifest } = build('sur');
    branding.seed({ ...defaultBranding(), businessName: 'Sur', logo: LOGO });
    const client = await manifest.execute('client');
    const panel = await manifest.execute('panel');
    expect(client.ok && panel.ok).toBe(true);
    if (!client.ok || !panel.ok) return;
    expect(client.value.icons).toEqual(panel.value.icons);
    expect(client.value.theme_color).toBe(panel.value.theme_color);
    expect(client.value.background_color).toBe(panel.value.background_color);
  });

  it('takes the colors of the brand', async () => {
    const { branding, manifest } = build();
    branding.seed({
      ...defaultBranding(),
      colors: {
        accent: '#112233',
        background: '#ffeedd',
        text: '#000000',
        button: null,
      },
    });
    const result = await manifest.execute();
    expect(result.ok && result.value).toMatchObject({
      theme_color: '#112233',
      background_color: '#ffeedd',
    });
  });

  it('uses the logo of the business as the icon, with a URL that names the business and changes with the logo', async () => {
    const { branding, manifest } = build('sur');
    branding.seed({ ...defaultBranding(), businessName: 'Sur', logo: LOGO });
    const result = await manifest.execute();
    const icons = result.ok ? result.value.icons : [];
    expect(icons.map((icon) => icon.purpose).sort()).toEqual([
      'any',
      'maskable',
    ]);
    for (const icon of icons) {
      expect(icon.src).toBe(
        `/api/branding/logo?tenant=sur&v=${LOGO.updatedAt.getTime()}`,
      );
      expect(icon.sizes).toBe('512x512');
    }
  });

  it('uses the icons of BookingApp when the business has no logo', async () => {
    const { branding, manifest } = build();
    branding.seed({ ...defaultBranding(), businessName: 'Sur' });
    const result = await manifest.execute();
    expect(result.ok && result.value.icons).toEqual([
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ]);
  });

  it('works for a business that never saved its branding: its slug as name and the default colors', async () => {
    const { manifest } = build('barberia-sur');
    const result = await manifest.execute('client');
    expect(result.ok && result.value).toMatchObject({
      name: 'Barberia Sur',
      theme_color: DEFAULT_COLORS.accent,
      background_color: DEFAULT_COLORS.background,
    });
  });

  it('never mixes the logo of one business into the manifest of another', async () => {
    const sur = build('sur');
    sur.branding.seed({ ...defaultBranding(), logo: LOGO });
    const norte = build('norte');
    const result = await norte.manifest.execute();
    expect(
      result.ok &&
        result.value.icons.every(
          (icon) => !icon.src.includes('/api/branding/logo'),
        ),
    ).toBe(true);
  });
});
