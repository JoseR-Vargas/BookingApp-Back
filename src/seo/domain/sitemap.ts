// ===== SITEMAP (spec 45) =====
// The sitemap document Google reads: absolute URLs, in the order given, with
// no `lastmod` (the pages carry no reliable date of change).

/** The pages of the product that are always indexed, in sitemap order. */
export const SITE_PAGES = ['/', '/terminos', '/privacidad'] as const;

/** The path of the booking page of a business. */
export const businessPath = (slug: string): string => `/n/${slug}`;

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

const escapeXml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => XML_ESCAPES[char]);

/** Absolute URLs, XML-escaped, in the order given; no lastmod. */
export function sitemapXml(baseUrl: string, paths: readonly string[]): string {
  const base = baseUrl.replace(/\/+$/, '');
  const urls = paths.map(
    (path) => `  <url><loc>${escapeXml(`${base}${path}`)}</loc></url>\n`,
  );
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.join('') +
    '</urlset>\n'
  );
}
