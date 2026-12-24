import { SITE_PAGES, businessPath, sitemapXml } from './sitemap';

const HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const URLSET = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

const locs = (xml: string): string[] =>
  [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

describe('sitemapXml (spec 45)', () => {
  it('lists the site pages in the order of SITE_PAGES', () => {
    expect(SITE_PAGES).toEqual(['/', '/terminos', '/privacidad']);
  });

  it('builds the path of a business page', () => {
    expect(businessPath('norte')).toBe('/n/norte');
  });

  it('answers a sitemap document with absolute URLs and no lastmod', () => {
    const xml = sitemapXml('https://bookingapp.lat', ['/', '/terminos']);
    expect(xml).toBe(
      `${HEADER}\n${URLSET}\n` +
        '  <url><loc>https://bookingapp.lat/</loc></url>\n' +
        '  <url><loc>https://bookingapp.lat/terminos</loc></url>\n' +
        '</urlset>\n',
    );
    expect(xml).not.toContain('lastmod');
  });

  it('keeps the order of the paths it is given', () => {
    const xml = sitemapXml('https://bookingapp.lat', [
      '/n/zeta',
      '/',
      '/n/alfa',
    ]);
    expect(locs(xml)).toEqual([
      'https://bookingapp.lat/n/zeta',
      'https://bookingapp.lat/',
      'https://bookingapp.lat/n/alfa',
    ]);
  });

  it('escapes & and < in the URLs', () => {
    const xml = sitemapXml('https://bookingapp.lat/a&b', ['/<x>']);
    expect(locs(xml)).toEqual(['https://bookingapp.lat/a&amp;b/&lt;x&gt;']);
    expect(xml).not.toContain('a&b');
    expect(xml).not.toContain('/<x>');
  });

  it('never doubles the slash when the base ends with one', () => {
    const xml = sitemapXml('https://bookingapp.lat/', ['/', '/terminos']);
    expect(locs(xml)).toEqual([
      'https://bookingapp.lat/',
      'https://bookingapp.lat/terminos',
    ]);
  });

  it('answers an empty urlset without paths', () => {
    expect(locs(sitemapXml('https://bookingapp.lat', []))).toEqual([]);
  });
});
