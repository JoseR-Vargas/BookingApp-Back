import { EmailMessage } from '../../../email/application/ports/email-sender.port';
import { EmailInvitationMailer } from './email-invitation-mailer';

describe('EmailInvitationMailer (spec 51)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const msg = {
    to: 'ana@example.com',
    adminName: 'Ana',
    businessName: 'Sur',
    tenantSlug: 'sur',
    token: 'a b/c',
  };
  const configure = () => {
    process.env.PUBLIC_APP_URL = 'https://www.bookingapp.lat/';
    process.env.GMAIL_USER = 'u';
    process.env.GMAIL_APP_PASSWORD = 'p';
  };
  const build = (fail = false) => {
    const sent: EmailMessage[] = [];
    const mailer = new EmailInvitationMailer({
      send: (m) =>
        fail
          ? Promise.reject(new Error('smtp down'))
          : (sent.push(m), Promise.resolve()),
    });
    return { mailer, sent };
  };

  it('sends the link /n/<slug>/activar?token=… and answers that it was sent', async () => {
    configure();
    const { mailer, sent } = build();
    await expect(mailer.send(msg)).resolves.toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('ana@example.com');
    expect(sent[0].html).toContain(
      'https://www.bookingapp.lat/n/sur/activar?token=a%20b%2Fc',
    );
  });

  it('sends nothing and answers false, without rejecting, without mail or without a public address', async () => {
    configure();
    delete process.env.GMAIL_USER;
    const a = build();
    await expect(a.mailer.send(msg)).resolves.toBe(false);
    expect(a.sent).toEqual([]);

    configure();
    delete process.env.PUBLIC_APP_URL;
    const b = build();
    await expect(b.mailer.send(msg)).resolves.toBe(false);
    expect(b.sent).toEqual([]);
  });

  it('answers false, without rejecting, when the mail server fails', async () => {
    configure();
    await expect(build(true).mailer.send(msg)).resolves.toBe(false);
  });
});
