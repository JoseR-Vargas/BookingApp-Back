# Plans and billing (spec 23)

A business that contracted a plan has its limits; the payment gateway charges and
the backend only keeps the state and the period. The gateway is behind a port
(`PaymentGateway`), so the code does not depend on any provider.

## Plans

Plans live in code, not in the database (`src/billing/domain/plans.ts`): they change
without a migration and the owner of the system sets them.

|                      | `gratis` | `pro` | `negocio` |
| -------------------- | -------- | ----- | --------- |
| Professionals        | 1        | 12    | 20        |
| Locations            | 1        | 2     | 5         |
| Bookings per month   | 50       | 500   | 2000      |
| Public page          | no       | yes   | yes       |
| Reminders (spec 24)  | no       | yes   | yes       |

`publicPage` and `reminders` are reported in the API but not enforced by spec 23.

**A business with NO `subscriptions` record behaves exactly as before** (trial of spec 21,
storage of spec 22, no plan limits). The limits of `gratis` do not apply to the default
business nor to any older one: a plan governs a business only once it has a subscription.
A subscription replaces the trial: a business that pays is not blocked by its old trial quota
(the storage quota still applies).

## Subscription and state machine

`subscriptions` (tenant-scoped, one per business: unique `{tenantId}` and `{tenantId, status}`):
`planId`, `status` (`trialing | active | past_due | canceled`), `currentPeriodEnd`,
`cancelAtPeriodEnd`, `externalPaymentId`, `createdAt`, `updatedAt`.

Pure rules in `src/billing/domain/subscription.rules.ts`:

| Event / action                   | Transition                                                            |
| -------------------------------- | --------------------------------------------------------------------- |
| `payment.succeeded`              | none / trialing / active / past_due / canceled -> `active` (plan + period; clears a pending cancellation) |
| `subscription.trial_started`     | none / canceled -> `trialing`                                         |
| `payment.failed`                 | trialing / active -> `past_due` (past_due stays; canceled is ignored) |
| `subscription.canceled`          | trialing / active / past_due -> `canceled`                            |
| owner cancels                    | sets `cancelAtPeriodEnd` (status unchanged; twice = no-op)            |
| owner resumes                    | clears `cancelAtPeriodEnd` while the period runs                      |

`effectiveStatus`: a subscription with `cancelAtPeriodEnd` whose `currentPeriodEnd` has passed
reads `canceled` (no cron needed). An active subscription past its period without a
cancellation stays active: the webhook may be late.

## What is limited, and what never is

Checked by the `PlanGate` port (`src/shared/application/plan-gate.port.ts`), implemented by
billing and asked by the use cases that create things:

- `CreateProfessionalUseCase`: active professionals;
- `CreateLocationUseCase`: active locations;
- `CreateBookingUseCase`: bookings created in the current calendar month (UTC) by the business,
  cancelled ones included; and a `canceled` subscription refuses new bookings.

Over a limit the answer is `403` with a Spanish message naming the limit and the plan that
solves it, e.g. `Alcanzaste el límite de profesionales del plan Gratis (1 profesional). Contrata el plan Pro (hasta 12 profesionales) para ampliarlo.`
(on the biggest plan: `... Contacta con soporte para ampliarlo.`). A canceled subscription answers
`La suscripción de este negocio terminó: no se aceptan reservas nuevas hasta que contrates un plan.`

Never blocked: availability, every read, the panel, existing bookings and their cancellation.
`past_due` keeps accepting bookings; only a `canceled` subscription stops new ones.

## API

Owner only (`@Roles('owner')`; the legacy admin key counts as owner):

- `GET /api/admin/subscription` -> `200`

  ```json
  {
    "plans": [
      { "id": "gratis", "name": "Gratis", "limits": { "professionals": 1, "locations": 1, "bookingsPerMonth": 50, "publicPage": false, "reminders": false } },
      { "id": "pro", "name": "Pro", "limits": { "professionals": 12, "locations": 2, "bookingsPerMonth": 500, "publicPage": true, "reminders": true } },
      { "id": "negocio", "name": "Negocio", "limits": { "professionals": 10, "locations": 5, "bookingsPerMonth": 2000, "publicPage": true, "reminders": true } }
    ],
    "subscription": null
  }
  ```

  `subscription` is `null` without a subscription, or
  `{ planId, status, currentPeriodEnd (ISO), cancelAtPeriodEnd, limits, usage: { professionals, locations, bookingsThisMonth } }`
  (`status` already reads `canceled` once a pending cancellation reached its period end).
- `POST /api/admin/subscription/checkout` body `{ "planId": "pro" }` -> `200 { "checkoutUrl": "..." }`.
  `400` `El plan elegido no existe.` or, for `gratis`, `El plan Gratis no requiere pago: elige un plan de pago.`
  Nothing is stored until the gateway confirms.
- `POST /api/admin/subscription/cancel` and `POST /api/admin/subscription/resume` -> `200` with the same
  body as `GET`. `404` without a subscription; `409` when it does not apply (already canceled, nothing
  pending to resume, period over).
- `GET /api/admin/session` (account sessions) gains `plan: null | { planId, status, currentPeriodEnd, cancelAtPeriodEnd, limits, usage }`.
  The answer with the shared key stays exactly `{ "ok": true }`.

Public: `POST /api/webhooks/payments`, header `x-payment-signature`. No guard and no `X-Tenant`
(`TenancyModule` exempts the route; the business comes from the event's `tenantSlug` and the rest runs
inside `TenantScope.run`). The signature is verified over the RAW body before anything else.

| Answer                                  | When                                                        |
| --------------------------------------- | ----------------------------------------------------------- |
| `200 { ok: true, outcome: "processed" }` | the subscription changed                                    |
| `200 { ok: true, outcome: "ignored" }`   | valid event that does not apply (unknown type, `payment.failed` without a subscription) |
| `200 { ok: true, outcome: "duplicate" }` | the event id was already processed: nothing changes         |
| `401`                                   | missing or invalid signature (logged as a warning, nothing stored) |
| `400`                                   | signed body that is not an event, or `payment.succeeded` without `planId` |
| `404`                                   | the event names an unknown business                         |

Idempotency: `payment_events` keeps `{ externalEventId (unique), type, processedAt }`. It is the one
**global** (not tenant-scoped) collection of this spec: the webhook must know whether it saw an event before it
knows the business, and the event id is unique at the gateway. It is not in `SCOPED_COLLECTIONS`.

## Payment gateway port and adapters

`PaymentGateway` (`src/billing/application/ports/payment-gateway.port.ts`): `createCheckout`,
`verifySignature(rawBody, signature)`, `parseEvent(rawBody)`, `cancelAtPeriodEnd`, `resume`.

The adapter is chosen when the application starts by `PAYMENT_GATEWAY` (default `fake`). An unknown value
fails at startup: `PAYMENT_GATEWAY="x" is not supported. Supported values: fake.` A real provider adds an adapter in
`src/billing/infrastructure/payment/` and one entry in `payment-gateway.factory.ts`; no use case changes.

| Variable                    | Meaning                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `PAYMENT_GATEWAY`           | `fake` (default)                                                                      |
| `PAYMENT_WEBHOOK_SECRET`    | HMAC secret of the webhooks. Required when `NODE_ENV=production`; a fixed dev secret otherwise |
| `PAYMENT_FAKE_CHECKOUT_URL` | the local page the fake checkout link points to (default `http://localhost:5173/plan/fake-checkout`) |

### The fake gateway (development, e2e, tests)

Deterministic and with no network. `checkoutUrl` is
`<PAYMENT_FAKE_CHECKOUT_URL>?payment=fake_pay_<slug>_<planId>&plan=<planId>&tenant=<slug>`.
"Paying" is posting a signed event; the signature is the hex HMAC-SHA256 of the raw body:

```bash
BODY='{"id":"evt_1","type":"payment.succeeded","tenantSlug":"barberia-sur","planId":"pro"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$PAYMENT_WEBHOOK_SECRET" -hex | sed 's/^.* //')
curl -X POST http://localhost:3000/api/webhooks/payments \
  -H 'Content-Type: application/json' -H "x-payment-signature: $SIG" -d "$BODY"
```

```ts
import { createHmac } from 'node:crypto';
const signature = createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!).update(body).digest('hex');
```

Event body (all strings):

| Field               | Required | Meaning                                                                |
| ------------------- | -------- | ---------------------------------------------------------------------- |
| `id`                | yes      | unique event id (idempotency key); use a new one per event             |
| `type`              | yes      | `payment.succeeded`, `payment.failed`, `subscription.trial_started`, `subscription.canceled` |
| `tenantSlug`        | yes      | the business                                                           |
| `planId`            | for `payment.succeeded` / `subscription.trial_started` | `gratis`, `pro` or `negocio`   |
| `externalPaymentId` | no       | the id the gateway gave to the payment                                 |
| `currentPeriodEnd`  | no       | ISO date; without it the payment covers 30 days from now               |

Anyone with `PAYMENT_WEBHOOK_SECRET` can confirm a payment: never use the fake gateway with a real
charge, and keep the secret out of the repository.

## Layout

`src/billing`: `domain/` (plans, limits, state machine, errors), `application/` (ports and use cases:
status, checkout, cancel, resume, plan gate, apply event, webhook), `infrastructure/` (Mongo and in-memory
adapters, `FakePaymentGateway`, the controllers, the factory), `billing.module.ts` (the only place where ports are bound).
Contract suites: `SubscriptionReader + SubscriptionWriter` and `PaymentEventLog`, run against the in-memory and the MongoDB adapters.

## Time without a payment (spec 31)

`effectiveStatus` reads the time: a paying (`active`/`past_due`) subscription whose period ended more
than 1 day ago reads `past_due`, and more than 11 days ago reads `canceled` (`LATE_AFTER_DAYS`,
`CANCEL_AFTER_DAYS`). `past_due` takes bookings, `canceled` does not. A daily job
(`GET /api/billing/reconcile`, `CRON_SECRET`) asks the gateway for the real state of the
subscriptions that end soon and applies it through the same path as a webhook.

## Trial and access of a business (spec 32)

A new business gets a trial of **21 days with no cap of bookings** (businesses created before keep
their own deadline and cap). When the trial is over and the business has no subscription, or when
its subscription reads `canceled` (spec 31), the public side answers **404 `Negocio no
encontrado`**: catalog, availability, bookings, branding and photos. The panel of the owner
(`/api/admin/*`, login, plan, payment) keeps answering so the owner can pay. The answer for a
business is remembered for 30 s, so a payment reaches the public side within that time. The default
business has no trial and no subscription: it is never closed. A manual suspension by the owner of
the platform is still a 403.

## Confirmed email and one trial per mailbox (spec 34)

A signup claims its mailbox in `trial_emails` (canonical form: lowercase, no `+alias`, and in Gmail no
dots; `googlemail.com` is `gmail.com`). A second signup with the same mailbox answers **409**. The
registry lives apart from the businesses: deleting a business does not give its mailbox another
trial. Throwaway domains (a short list in `trial-email.rules.ts`) answer 400.

The new business is created with `emailVerifiedAt: null` and stays closed to the public (404, like an
expired one) until its owner opens the link sent by email (`GET /api/signup/verify?token=`, single
use, 48 hours, only the SHA-256 of the token is stored). Confirming starts the 21 days from that
moment (it restarts the trial subscription too). The panel stays open and shows "Confirma tu correo"
with a button that calls `POST /api/admin/email/resend` (3 an hour per business). A business with no
`emailVerifiedAt` at all was created before this and counts as confirmed.

`EMAIL_VERIFICATION=off` turns the whole rule off (development and tests). It must be unset in
production, together with `PUBLIC_APP_URL`, `GMAIL_USER` and `GMAIL_APP_PASSWORD`, or nobody can
confirm.

## The trial of Mercado Pago, with a card (spec 35)

`SIGNUP_TRIAL=card` (chosen explicitly; the default is `email` since the spec 51) replaces the trial with no card: the signup asks for a plan
(`planId`: `pro` or `negocio`, Pro when it is missing or invalid) and answers a `checkoutUrl`, where the
owner authorizes a card with Mercado Pago. The subscription is created with
`auto_recurring.free_trial = { frequency: 21, frequency_type: "days" }` (verified against the real API):
nothing is charged for 21 days and Mercado Pago charges the first period by itself.

- The business is born with `requiresCard: true`, no dates of trial and no subscription, and it stays
  closed to the public (404) until a subscription exists. The panel is open and shows "Elige tu plan
  para empezar tu prueba" (`planRequired` in `GET /api/admin/session`).
- An authorized subscription with `summarized.charged_quantity = 0` is `subscription.trial_started`
  (status `trialing` until the first charge); the first approved charge is `payment.succeeded`
  (`active`); a rejected one is `payment.failed` (`past_due`, the windows of the spec 31).
- A trial with a gateway behind it (`externalPaymentId`) waits for the charge like a paying subscription
  (day of margin, then the retries); a trial with none (spec 33) still closes at once.
- If the gateway cannot create the subscription at the signup (it is down, a test seller rejects the
  payer) the business is created anyway, with no `checkoutUrl`, and the owner chooses from the panel.
- Cancelling the plan pauses the subscription in Mercado Pago, so nothing is charged.
- One business per mailbox (the registry of the spec 34) and throwaway mailboxes are still refused.
- `SIGNUP_TRIAL=email` (the default, spec 51) is the trial with no card of the specs 33 and 34; `off` is
  for development and tests. Businesses already born with `requiresCard` keep this behavior whatever the
  variable says.

**The payer can use any account of Mercado Pago** (found in production, 2026-12): a subscription created
with `POST /preapproval` is tied to the `payer_email` we send, and Mercado Pago rejects a payer who
logs in with another email. So the checkout creates a **plan** (`POST /preapproval_plan`, with the
`free_trial` and our `external_reference`) and sends the owner to its `init_point`. The subscription
made from the plan has no reference of its own and points to the plan (`preapproval_plan_id`), so the
notices find the business by reading the plan. The owner still cannot pay with the account that
collects (Mercado Pago refuses a payment to oneself).

### Giving a mailbox its trial back (testing)

The registry is closed on purpose. The owner of the system, with access to the server, can free one:

```bash
npm run trial-email:release -- --email someone@gmail.com
```

It uses the `MONGO_URI` of the `.env` (production if that is where it points). The mailbox is compared in
its canonical form, so any spelling of it works. A customer has no way to do this.

### Confirming on return from the payment page (spec 35)

The notice of the gateway (webhook) can be late or can fail to arrive (found in production: a webhook not
configured on the right application). So the page the owner comes back to
(`/n/<slug>/admin/config?preapproval_id=<id>`) calls `POST /api/admin/subscription/confirm` with that id.
The backend asks the gateway for the subscription (`statusOf`), refuses one that was not made for the
business of the session (403), and applies `subscription.trial_started` (nothing charged yet) or
`payment.succeeded` through the same path as the notice, so the two never conflict. The owner can also open
that address by hand with the id of the subscription (it is in Mercado Pago, under Suscripciones).

#### Without an id (spec 35)

`POST /api/admin/subscription/confirm` with no `preapprovalId` makes the backend search the authorized
subscriptions of the Mercado Pago account (`GET /preapproval/search?status=authorized`, newest first) and pick
the one made for the business of the session (its own reference, or the reference of its plan). The panel
calls it by itself when the business still waits for its plan, and the plan tab has a button
"Ya pagué: verificar mi pago". A notice about something Mercado Pago does not know (HTTP 404) is
acknowledged with 200 and ignored; any other failure of Mercado Pago still answers an error so it retries.

### Limit of resumes (spec 36)

An owner can cancel as many times as needed (cancelling protects the customer from a charge and is never
blocked), but can **undo a cancellation only once** per subscription (`resumesLeft`, born at 1). The second
resume answers 403 "Ya usaste tu reanudación. Si quieres seguir, contacta al administrador." and never reaches
the payment gateway. The owner of the system grants another one from the panel (`POST
/api/platform/tenants/:id/resume`, the button "Permitir reanudar otra vez"): it adds one to what was left and
is logged. A new subscription (a new gateway id) starts again with one; another charge of the same one keeps the
count. Subscriptions stored before the limit count as having one.

### What a business with no access still answers

A business that does not answer (expired, unverified, or waiting for its plan) answers `404 Negocio no encontrado` to
the public. Its owner keeps the panel: `/api/admin/*` and the routes of the bookings that the dashboard uses
(`GET /api/bookings`, `/statistics`, `/ids`, and `GET`/`PATCH`/`DELETE /api/bookings/:id`), all guarded by the session
of the panel. Booking, asking the availability and cancelling with a token stay closed to the public.

