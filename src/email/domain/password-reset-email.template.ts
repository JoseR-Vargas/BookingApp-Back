// ===== TEMPLATE: CHANGE YOUR PASSWORD =====
// The email that carries the link to change the password of a business account (spec 42): a pure
// function. Every value that comes from data is escaped.
import { BookingEmail } from './booking-email.templates';

const escapeHtml = (value: string): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const BUTTON_STYLE =
  'display:inline-block;background-color:#1a1a2e;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-size:14px;font-weight:bold;';

export const PASSWORD_RESET_SUBJECT = 'Cambiá tu contraseña de BookingApp';

export function passwordResetEmail(options: {
  adminName: string;
  businessName: string;
  resetUrl: string;
}): BookingEmail {
  const { adminName, businessName, resetUrl } = options;
  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 20px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;max-width:600px;width:100%;">
          <tr>
            <td style="background-color:#1a1a2e;padding:32px;text-align:center;">
              <h1 style="color:#ffffff;margin:0;font-size:22px;letter-spacing:1px;">BookingApp</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;text-align:center;">
              <h2 style="color:#1a1a2e;margin:0 0 8px;font-size:20px;">Cambiá tu contraseña</h2>
              <p style="color:#6b7280;margin:0 0 16px;font-size:15px;">
                Hola <strong>${escapeHtml(adminName)}</strong>, pediste cambiar la contraseña de tu cuenta de
                <strong>${escapeHtml(businessName)}</strong>.
              </p>
              <p style="margin:0 0 24px;">
                <a href="${escapeHtml(resetUrl)}" style="${BUTTON_STYLE}">Cambiar mi contraseña</a>
              </p>
              <p style="color:#9ca3af;margin:0 0 8px;font-size:13px;">El enlace vence en 30 minutos y sirve una sola vez.</p>
              <p style="color:#9ca3af;margin:0;font-size:13px;">Si no lo pediste, ignorá este mail: tu contraseña no cambia.</p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8f9fa;padding:20px 32px;text-align:center;border-top:1px solid #e5e7eb;">
              <p style="color:#9ca3af;font-size:12px;margin:0;">
                BookingApp &middot; Este es un correo automático, por favor no respondas.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  return { subject: PASSWORD_RESET_SUBJECT, html };
}
