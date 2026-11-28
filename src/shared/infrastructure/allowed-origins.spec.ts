import { allowedOrigins, DEFAULT_ALLOWED_ORIGINS } from './allowed-origins';

describe('allowedOrigins', () => {
  it('always keeps the default origin of the front', () => {
    expect(allowedOrigins({})).toEqual(DEFAULT_ALLOWED_ORIGINS);
  });

  it('adds the origins of the environment', () => {
    const origins = allowedOrigins({
      ALLOWED_ORIGINS: 'https://tunegocio.com, https://www.tunegocio.com',
    });
    expect(origins).toContain('https://tunegocio.com');
    expect(origins).toContain('https://www.tunegocio.com');
    expect(origins).toContain('https://www.bookingapp.lat');
    expect(origins).toContain('https://booking-app-front-peach.vercel.app');
  });

  it('ignores blanks and entries without a scheme', () => {
    expect(allowedOrigins({ ALLOWED_ORIGINS: ' , tunegocio.com ,  ' })).toEqual(
      DEFAULT_ALLOWED_ORIGINS,
    );
  });

  it('never repeats an origin', () => {
    const origins = allowedOrigins({
      ALLOWED_ORIGINS: 'https://www.bookingapp.lat',
    });
    expect(origins.length).toBe(new Set(origins).size);
  });
});
