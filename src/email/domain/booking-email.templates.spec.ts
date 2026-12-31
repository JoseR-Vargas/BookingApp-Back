import {
  bookingConfirmationEmail,
  cancellationEmail,
} from './booking-email.templates';

const booking = {
  client: { name: 'Juan', email: 'juan@example.com' },
  services: [{ name: 'Cancha' }],
  totalPrice: 5000,
  date: '2026-03-25',
  time: '10:00',
};

describe('booking emails (spec 52)', () => {
  it.each([
    ['confirmation', bookingConfirmationEmail],
    ['cancellation', cancellationEmail],
  ])('the %s has no professional line without one', (_name, render) => {
    const alone = render({ ...booking, professional: null }, { appUrl: null });
    expect(alone.html).not.toContain('PROFESIONAL');
    expect(alone.html).toContain('Cancha');

    const withOne = render(
      { ...booking, professional: { name: 'Ana' } },
      { appUrl: null },
    );
    expect(withOne.html).toContain('PROFESIONAL');
    expect(withOne.html).toContain('Ana');
  });
});
