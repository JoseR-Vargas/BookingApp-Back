// ===== TEMPLATE: THE CHARGE OF THE PLAN FAILED =====
// The email the owners of a business get when Mercado Pago could not charge their plan (spec 31): a
// pure function. It says what happened, that the business keeps working for now, and what to do.
import { AppUrl, BookingEmail } from './booking-email.templates';

const escapeHtml = (value: string): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const BUTTON_STYLE =
  'display:inline-block;background-color:#1a1a2e;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-size:14px;font-weight:bold;';

/** @param options.planUrl the page of the plan in the panel, or null when the public URL is not known. */
export function paymentFailedEmail(options: {
  adminName: string;
  businessName: string;
  planName: string;
  planUrl: AppUrl;
}): BookingEmail {
  const { adminName, businessName, planName, planUrl } = options;
  const button = planUrl
    ? `<a href="${escapeHtml(planUrl)}" style="${BUTTON_STYLE}">Revisar mi plan</a>`
    : '';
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
              <h2 style="color:#1a1a2e;margin:0 0 8px;font-size:20px;">No pudimos cobrar tu plan ${escapeHtml(planName)}</h2>
              <p style="color:#6b7280;margin:0 0 16px;font-size:15px;">
                Hola <strong>${escapeHtml(adminName)}</strong>, el cobro del plan de <strong>${escapeHtml(businessName)}</strong> fue rechazado.
                Tu negocio sigue funcionando y Mercado Pago va a reintentar el cobro en los próximos días.
              </p>
              <p style="color:#6b7280;margin:0 0 24px;font-size:15px;">
                Para no perder el plan, revisa que tu tarjeta tenga fondos y esté vigente, o actualiza tu medio de pago en Mercado Pago.
              </p>
              ${button}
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
  return { subject: `No pudimos cobrar tu plan ${planName}`, html };
}
