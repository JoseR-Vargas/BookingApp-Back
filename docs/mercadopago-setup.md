# Mercado Pago: instalación y prueba (Uruguay, UYU)

Los planes de pago se cobran con una **suscripción mensual recurrente** de Mercado Pago. Esta guía
lleva de cero a un pago de prueba aprobado, y después a producción.

> Mientras `PAYMENT_GATEWAY` no sea `mercadopago`, el producto usa la pasarela simulada (`fake`) y
> **no cobra nada**. Con `fake` en producción el backend arranca y avisa en el log que no se puede
> cobrar.

## Cómo está armado (para el desarrollador)

- `src/payments/` es un módulo propio, sin ninguna dependencia de `billing`. Lo importa `billing`,
  pero podría importarlo otro producto tal cual.
- Cuatro puertos pequeños (`CheckoutCreator`, `WebhookVerifier`, `EventParser`,
  `RecurringController`) que `PaymentGateway` compone. Cada caso de uso pide solo el que necesita.
- Adaptadores: `fake` (desarrollo y tests) y `mercadopago`. Para sumar otra pasarela: un adaptador
  que cumpla el contrato (`payment-gateway.contract.ts`) y una entrada en
  `payment-gateway.factory.ts`. Nada más cambia.
- La red pasa por un puerto (`HttpPort`): los tests usan una API de Mercado Pago simulada, nunca la
  real.
- `billing` mete en cada compra qué negocio y qué plan son (`metadata`) y los lee de vuelta en los
  eventos. El módulo de pagos no sabe qué significan.

## 1. Crear la aplicación en Mercado Pago

1. Entrá a <https://www.mercadopago.com.uy/developers/panel/app> con la cuenta que va a **cobrar**.
2. **Crear aplicación** → nombre `BookingApp` → solución de pago **Suscripciones** (pagos online).
3. Anotá el **Access Token** de producción y el de prueba (Credenciales de producción / de prueba).
   Son secretos: no los pegues en el código, en un chat ni en git.

## 2. Cuentas de prueba (para no cobrar plata de verdad)

En **Cuentas de prueba** creá dos usuarios de prueba, un **vendedor** y un **comprador**, del
mismo país (Uruguay). Con el vendedor de prueba se obtienen las credenciales de prueba; el comprador
es el que "paga" en el checkout. **El pagador no puede ser el vendedor.**

## 3. El webhook

En la aplicación → **Webhooks → Configurar notificaciones**:

- **URL de producción:** `https://www.bookingapp.lat/api/webhooks/payments`
- **URL de pruebas:** la misma, o la de un túnel si probás en tu computadora.
- **Eventos:** **Planes y suscripciones** (los dos: `subscription_preapproval` y
  `subscription_authorized_payment`).

Al guardar, Mercado Pago genera una **clave secreta**. Esa clave es `MERCADOPAGO_WEBHOOK_SECRET`.
Con ella el backend comprueba que cada aviso viene de Mercado Pago (cabecera `x-signature`) y que es
reciente (10 minutos de tolerancia).

## 4. Variables de entorno del backend (Vercel → Settings → Environment Variables)

| Variable | Valor |
| --- | --- |
| `PAYMENT_GATEWAY` | `mercadopago` |
| `MERCADOPAGO_ACCESS_TOKEN` | el Access Token (de prueba mientras pruebes; después el de producción) |
| `MERCADOPAGO_WEBHOOK_SECRET` | la clave secreta del paso 3 |
| `PLAN_PRICE_PRO` | precio mensual del plan Pro en pesos uruguayos, `410` |
| `PLAN_PRICE_NEGOCIO` | precio mensual del plan Negocio, `610` |
| `PAYMENT_CURRENCY` | opcional; por defecto `UYU` |
| `PAYMENT_BACK_URL` | opcional; por defecto `PUBLIC_APP_URL`. A dónde vuelve el cliente al pagar |
| `MERCADOPAGO_NOTIFICATION_URL` | opcional; solo si no configuraste la URL en la aplicación |
| `CRON_SECRET` | un texto largo y aleatorio (`openssl rand -hex 32`). Activa la revisión diaria de suscripciones |

Si falta una credencial o un precio, **el backend no arranca** y el mensaje del log dice cuál
variable falta (así no queda a medio configurar). Después de cambiar variables hay que redesplegar.

## 5. Probar un pago

1. Con las credenciales de **prueba**, entrá al panel de un negocio → Configuración → Plan → elegí
   Pro → te lleva al checkout de Mercado Pago.
2. Iniciá sesión con el **comprador de prueba** y pagá con una tarjeta de prueba. Mercado Pago
   publica la lista oficial (Mastercard `5031 7557 3453 0604`, código `123`, vencimiento `11/30`,
   y como titular `APRO` para que apruebe): verificala en su documentación, que es la que manda.
3. Al volver, el plan figura como activo. Si no: mirá los *Runtime Logs* del backend en Vercel; un
   aviso rechazado queda como `Rejected a payment webhook with an invalid signature`.

Lo que hace cada aviso:

| Aviso de Mercado Pago | Qué hace BookingApp |
| --- | --- |
| Suscripción `authorized` | Activa el plan hasta el próximo cobro |
| Cobro aprobado | Activa el plan y extiende el período |
| Cobro rechazado | Marca el pago como fallido (el plan queda como estaba) |
| Suscripción `cancelled` | Termina el plan |
| `pending`, `paused`, otros temas | Se confirman y no cambian nada |

**Cancelar el plan** (botón en el panel) *pausa* la suscripción en Mercado Pago: no se cobra el
período siguiente, pero lo ya pagado se respeta hasta su fin. **Reanudar** la vuelve a autorizar.
Cancelar de verdad en Mercado Pago es irreversible, por eso no se usa.

## 6. Pasar a producción

1. Activá la cuenta de Mercado Pago que cobra (verificación de identidad): sin eso no entrega
   credenciales de producción.
2. Cambiá `MERCADOPAGO_ACCESS_TOKEN` por el de **producción** y revisá que el webhook de producción
   use la clave secreta correspondiente.
3. Redesplegá el backend y hacé un pago real chico con una cuenta que no sea la tuya.

## Seguridad

- Un aviso sin firma válida, con firma de otra clave o fuera de la ventana de tiempo recibe `401` y
  **no se hace ninguna llamada a Mercado Pago**.
- El cuerpo del aviso nunca se toma como verdad: solo dice *qué* cambió; el estado real se consulta
  a la API con el Access Token.
- El Access Token no se escribe en logs ni en mensajes de error.
- Un mismo aviso repetido cambia el plan una sola vez (idempotencia por el id del evento).

## Renovación mensual y qué pasa si no se paga (spec 31)

Mercado Pago cobra solo cada mes con la tarjeta que el cliente autorizó (nosotros nunca la vemos).

| Momento | Qué hace BookingApp |
| --- | --- |
| Cobro aprobado | Extiende el plan hasta la próxima fecha de cobro |
| Cobro rechazado | Marca el pago como pendiente y **avisa por correo a los dueños** (una vez por fallo). El negocio sigue funcionando |
| 1 día después de terminar el período sin cobro | El plan figura como "pago pendiente" |
| 11 días después (los reintentos de Mercado Pago ya terminaron) | El plan figura cancelado: el negocio no recibe reservas nuevas hasta contratar de nuevo |
| Mercado Pago da de baja la suscripción | Se cancela al recibir el aviso |

**Revisión diaria:** cada día a las 6:00 UTC (`crons` del `vercel.json` del backend) el sistema
consulta a Mercado Pago las suscripciones que vencen en 2 días o ya vencieron, y corrige lo que falte
si se perdió un aviso. Para que funcione hay que cargar `CRON_SECRET` en Vercel (backend) y
redesplegar. Se puede ver el resultado en *Cron Jobs* del proyecto en Vercel.

## La prueba gratis de 21 días con tarjeta (spec 35)

Desde la spec 51 la prueba por defecto es **sin tarjeta** (`SIGNUP_TRIAL=email`). La prueba con tarjeta
de la spec 35 sigue disponible poniendo `SIGNUP_TRIAL=card`, y los negocios que ya nacieron con ella la
conservan. Con `SIGNUP_TRIAL=card` la prueba de un negocio nuevo la maneja Mercado Pago: el cliente elige Pro o Negocio,
autoriza su tarjeta y **no se cobra nada durante 21 días**. El día 22 Mercado Pago cobra solo. Si el
cliente cancela antes (botón "Cancelar al final del período" del panel, que pausa la suscripción) no
paga nada.

- No hay nada nuevo que configurar en Mercado Pago: es la misma aplicación, el mismo webhook y los
  mismos eventos "Planes y suscripciones".
- El cliente paga con **cualquier cuenta de Mercado Pago**, no tiene que coincidir con el correo del alta
  (el checkout usa un *plan* de suscripción, no una suscripción atada a un correo).
- Para probar en el sandbox, entra con el comprador de prueba y paga con la tarjeta de prueba. Mercado
  Pago muestra "21 días gratis" y no cobra.
- En producción no puedes pagar con la misma cuenta que cobra: usa otra cuenta de Mercado Pago.
- Variable: `SIGNUP_TRIAL` (`email` por defecto desde la spec 51: la prueba sin tarjeta de las specs 33 y 34; `card` para esta prueba con tarjeta;
  `off` solo para desarrollo y tests).
