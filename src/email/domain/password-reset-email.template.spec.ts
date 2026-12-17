import { passwordResetEmail } from './password-reset-email.template';

describe('passwordResetEmail (spec 42)', () => {
  const email = passwordResetEmail({
    adminName: 'Ana <b>',
    businessName: 'Barbería "Sur" & Co',
    resetUrl: 'https://app.example.com/n/sur/restablecer?token=abc&x="1"',
  });

  it('has the subject of the spec', () => {
    expect(email.subject).toBe('Cambiá tu contraseña de BookingApp');
  });

  it('names the business, carries the link and both notices, escaped', () => {
    expect(email.html).toContain('Barbería &quot;Sur&quot; &amp; Co');
    expect(email.html).toContain('Ana &lt;b&gt;');
    expect(email.html).not.toContain('Ana <b>');
    expect(email.html).toContain(
      'href="https://app.example.com/n/sur/restablecer?token=abc&amp;x=&quot;1&quot;"',
    );
    expect(email.html).toContain(
      'El enlace vence en 30 minutos y sirve una sola vez',
    );
    expect(email.html).toContain('Si no lo pediste, ignorá este mail');
  });
});
