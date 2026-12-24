import { BusinessIndexFacts } from '../../domain/indexable-business';
import { SiteUrlMissing } from '../../domain/seo.errors';
import { BusinessIndexSource } from '../ports/business-index-source.port';
import { SiteUrl } from '../ports/site-url.port';
import { BuildSitemapUseCase } from './build-sitemap.use-case';

const facts = (
  slug: string,
  patch: Partial<BusinessIndexFacts> = {},
): BusinessIndexFacts => ({
  slug,
  active: true,
  isDefault: false,
  accessOpen: true,
  trialBlocked: false,
  serviceCount: 2,
  ...patch,
});

class InMemoryBusinessIndexSource implements BusinessIndexSource {
  calls = 0;
  constructor(private readonly all: BusinessIndexFacts[]) {}
  listFacts(): Promise<BusinessIndexFacts[]> {
    this.calls += 1;
    return Promise.resolve(this.all);
  }
}

const siteUrl = (url: string | null): SiteUrl => ({ read: () => url });

const locs = (xml: string): string[] =>
  [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

describe('BuildSitemapUseCase (spec 45)', () => {
  it('lists the site pages and then only the indexable businesses, in order', async () => {
    const source = new InMemoryBusinessIndexSource([
      facts('principal', { isDefault: true }),
      facts('norte'),
      facts('suspendido', { active: false }),
      facts('cerrado', { accessOpen: false }),
      facts('tope', { trialBlocked: true }),
      facts('vacio', { serviceCount: 0 }),
      facts('sur'),
    ]);
    const useCase = new BuildSitemapUseCase(
      source,
      siteUrl('https://bookingapp.lat'),
    );

    const result = await useCase.execute();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(locs(result.value)).toEqual([
      'https://bookingapp.lat/',
      'https://bookingapp.lat/terminos',
      'https://bookingapp.lat/privacidad',
      'https://bookingapp.lat/n/norte',
      'https://bookingapp.lat/n/sur',
    ]);
  });

  it('answers only the site pages when no business is indexable', async () => {
    const useCase = new BuildSitemapUseCase(
      new InMemoryBusinessIndexSource([
        facts('principal', { isDefault: true }),
      ]),
      siteUrl('https://bookingapp.lat'),
    );

    const result = await useCase.execute();

    expect(result.ok && locs(result.value)).toEqual([
      'https://bookingapp.lat/',
      'https://bookingapp.lat/terminos',
      'https://bookingapp.lat/privacidad',
    ]);
  });

  it('answers SiteUrlMissing without a public URL and reads no business', async () => {
    const source = new InMemoryBusinessIndexSource([facts('norte')]);
    const useCase = new BuildSitemapUseCase(source, siteUrl(null));

    const result = await useCase.execute();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(SiteUrlMissing);
    expect(result.error.kind).toBe('unavailable');
    expect(source.calls).toBe(0);
  });
});
