import { invitationEmail } from './invitation-email.template';

describe('invitationEmail (spec 51)', () => {
  const email = invitationEmail({
    adminName: 'Ana <b>',
    businessName: 'Barbería "Sur" & Co',
    activateUrl: 'https://app.example.com/n/sur/activar?token=abc&x="1"',
  });

  it('has the subject of the invitation', () => {
    expect(email.subject).toBe(
      'Te invitaron a administrar tu negocio en BookingApp',
    );
  });

  it('names the business, carries the link and the notices, escaped', () => {
    expect(email.html).toContain('Barbería &quot;Sur&quot; &amp; Co');
    expect(email.html).toContain('Ana &lt;b&gt;');
    expect(email.html).not.toContain('Ana <b>');
    expect(email.html).toContain(
      'href="https://app.example.com/n/sur/activar?token=abc&amp;x=&quot;1&quot;"',
    );
    expect(email.html).toContain('Crear mi contraseña');
    expect(email.html).toContain('21 días de prueba gratis');
    expect(email.html).toContain('El enlace sirve una vez y vence en 7 días');
  });
});
