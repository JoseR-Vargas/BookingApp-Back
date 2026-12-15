import { Logger } from '@nestjs/common';
import { EmailMessage } from '../../../email/application/ports/email-sender.port';
import { ok } from '../../../shared/domain/result';
import { EmailPasswordResetMailer } from './email-password-reset.mailer';

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('EmailPasswordResetMailer (spec 42)', () => {
  let sent: EmailMessage[];
  let send: jest.Mock;
  let base: string | null;
  const tenants = {
    resolve: jest.fn(() => Promise.resolve(ok({ name: 'Barbería Sur' }))),
  };
  const context = { current: () => ({ id: 't1', slug: 'sur' }) };

  const mailer = () =>
    new EmailPasswordResetMailer(
      { send },
      { read: () => base },
      tenants as never,
      context,
    );

  beforeEach(() => {
    sent = [];
    base = 'https://app.example.com/n/sur';
    send = jest.fn((message: EmailMessage) => {
      sent.push(message);
      return Promise.resolve();
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('mails the link of the business without making the caller wait', async () => {
    const result = mailer().send({
      to: 'ana@example.com',
      adminName: 'Ana',
      token: 'tok/en+',
    });

    expect(result).toBeUndefined();
    expect(sent).toHaveLength(0);
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('ana@example.com');
    expect(sent[0].subject).toBe('Cambiá tu contraseña de BookingApp');
    expect(sent[0].html).toContain(
      'https://app.example.com/n/sur/restablecer?token=tok%2Fen%2B',
    );
    expect(sent[0].html).toContain('Barbería Sur');
    expect(tenants.resolve).toHaveBeenCalledWith('sur');
  });

  it('logs a mail that could not be sent, and never rejects', async () => {
    const logged = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    send.mockRejectedValue(new Error('smtp down'));

    mailer().send({ to: 'ana@example.com', adminName: 'Ana', token: 't' });
    await flush();

    expect(JSON.stringify(logged.mock.calls)).toContain('smtp down');
  });

  it('sends nothing and warns when there is no public address', async () => {
    const warned = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    base = null;

    mailer().send({ to: 'ana@example.com', adminName: 'Ana', token: 't' });
    await flush();

    expect(send).not.toHaveBeenCalled();
    expect(warned).toHaveBeenCalled();
  });
});
