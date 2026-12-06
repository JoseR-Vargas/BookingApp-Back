import { AdminUser } from '../../../auth/domain/admin-user';
import { EmailMessage } from '../../../email/application/ports/email-sender.port';
import { paymentFailedEmail } from '../../../email/domain/payment-failed-email.template';
import { ok } from '../../../shared/domain/result';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { EmailPaymentFailureNotifier } from './email-payment-failure-notifier';

const user = (over: Partial<AdminUser>): AdminUser => ({
  id: 'u',
  email: 'ana@example.com',
  name: 'Ana',
  role: 'owner',
  active: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  lastLoginAt: null,
  ...over,
});

function build(
  users: AdminUser[],
  baseUrl: string | null = 'https://www.bookingapp.lat',
) {
  const sent: EmailMessage[] = [];
  const notifier = new EmailPaymentFailureNotifier(
    { list: () => Promise.resolve(users) } as never,
    {
      send: (m: EmailMessage) => {
        sent.push(m);
        return Promise.resolve();
      },
    },
    { read: () => baseUrl },
    { current: () => ({ id: 't1', slug: 'sur', isDefault: false }) } as never,
    {
      resolve: () => Promise.resolve(ok({ name: 'Barbería Sur' })),
    } as unknown as TenantService,
  );
  return { notifier, sent };
}

describe('EmailPaymentFailureNotifier (spec 31)', () => {
  it('emails every active owner, and nobody else, with the plan and the link to the panel', async () => {
    const { notifier, sent } = build([
      user({}),
      user({ id: 'u2', email: 'luis@example.com', name: 'Luis' }),
      user({ id: 'u3', email: 'staff@example.com', role: 'staff' }),
      user({ id: 'u4', email: 'gone@example.com', active: false }),
    ]);
    await notifier.notify({ planId: 'pro' });
    expect(sent.map((m) => m.to)).toEqual([
      'ana@example.com',
      'luis@example.com',
    ]);
    expect(sent[0].subject).toBe('No pudimos cobrar tu plan Pro');
    expect(sent[0].html).toContain('Barbería Sur');
    expect(sent[0].html).toContain('https://www.bookingapp.lat/admin/config');
  });

  it('sends nothing when the business has no active owner', async () => {
    const { notifier, sent } = build([user({ active: false })]);
    await notifier.notify({ planId: 'pro' });
    expect(sent).toEqual([]);
  });
});

describe('paymentFailedEmail', () => {
  it('says the business keeps working, and leaves the button out without a public URL', () => {
    const mail = paymentFailedEmail({
      adminName: 'Ana',
      businessName: 'Sur',
      planName: 'Pro',
      planUrl: null,
    });
    expect(mail.html).toContain('sigue funcionando');
    expect(mail.html).not.toContain('Revisar mi plan');
  });

  it('escapes what the owner typed', () => {
    const mail = paymentFailedEmail({
      adminName: '<b>x</b>',
      businessName: 'A&B',
      planName: 'Pro',
      planUrl: null,
    });
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.html).toContain('A&amp;B');
  });
});
