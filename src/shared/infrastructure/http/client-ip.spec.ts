import type { Request } from 'express';
import { clientIp } from './client-ip';

const requestWith = (ip: string | undefined) => ({ ip }) as Request;

describe('clientIp', () => {
  it('answers the address Express resolved for the request', () => {
    expect(clientIp(requestWith('179.26.77.0'))).toBe('179.26.77.0');
  });

  it('answers "unknown" when Express has no address', () => {
    expect(clientIp(requestWith(undefined))).toBe('unknown');
    expect(clientIp(requestWith(''))).toBe('unknown');
  });
});
