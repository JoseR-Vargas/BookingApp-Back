import { EmailMessage } from '../../../email/application/ports/email-sender.port';
import { verifyEmailEmail } from '../../../email/domain/verify-email.template';
import { EmailVerificationMailer } from './email-verification-mailer';

describe('EmailVerificationMailer (spec 34)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const msg = {
    to: 'ana@example.com',
    adminName: 'Ana',
    businessName: 'Sur',
    token: 'a b/c',
  };
  const build = (fail = false) => {
    const sent: EmailMessage[] = [];
    const mailer = new EmailVerificationMailer({
      send: (m) =>
        fail
          ? Promise.reject(new Error('smtp down'))
          : (sent.push(m), Promise.resolve()),
    });
    return { mailer, sent };
  };

  it('sends the link with the token in the address of the app', async () => {
    process.env.PUBLIC_APP_URL = 'https://www.bookingapp.lat/';
    process.env.GMAIL_USER = 'u';
    process.env.GMAIL_APP_PASSWORD = 'p';
    const { mailer, sent } = build();
    await mailer.send(msg);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('ana@example.com');
    expect(sent[0].html).toContain(
      'https://www.bookingapp.lat/verificar?token=a%20b%2Fc',
    );
  });

  it('sends nothing, and does not reject, without mail or without a public address', async () => {
    process.env.PUBLIC_APP_URL = 'https://www.bookingapp.lat';
    delete process.env.GMAIL_USER;
    const a = build();
    await expect(a.mailer.send(msg)).resolves.toBeUndefined();
    expect(a.sent).toEqual([]);

    process.env.GMAIL_USER = 'u';
    process.env.GMAIL_APP_PASSWORD = 'p';
    delete process.env.PUBLIC_APP_URL;
    const b = build();
    await expect(b.mailer.send(msg)).resolves.toBeUndefined();
    expect(b.sent).toEqual([]);
  });

  it('does not reject when the mail server fails', async () => {
    process.env.PUBLIC_APP_URL = 'https://www.bookingapp.lat';
    process.env.GMAIL_USER = 'u';
    process.env.GMAIL_APP_PASSWORD = 'p';
    await expect(build(true).mailer.send(msg)).resolves.toBeUndefined();
  });
});

describe('verifyEmailEmail', () => {
  it('escapes what the owner typed and carries the link', () => {
    const mail = verifyEmailEmail({
      adminName: '<b>x</b>',
      businessName: 'A&B',
      verifyUrl: 'https://x.test/verificar?token=1&a="2"',
    });
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.html).toContain('A&amp;B');
    expect(mail.html).toContain('token=1&amp;a=&quot;2&quot;');
    expect(mail.subject).toBe('Confirma tu correo para abrir tu negocio');
  });
});
