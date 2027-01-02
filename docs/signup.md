# Business signup and free trial (spec 21)

Anyone can create their own business without the owner of the system: one public
request creates the business, its base, its first `owner` and the session.

## `POST /api/signup`

Public: no guard and no `X-Tenant` (the business does not exist until the request
creates it, so `TenancyModule` exempts this one route from `TenantMiddleware`; a
suspended default business does not affect it).

```json
{
  "businessName": "Barbería Sur",
  "adminName": "Ana",
  "email": "ana@example.com",
  "password": "a-long-password",
  "slug": "barberia-sur",
  "country": "UY"
}
```

`country` (`UY` or `AR`) may be left out while only one country is enabled (see below).

`slug` is optional: without it (or empty) it is derived from the name
(`Barbería Sur` -> `barberia-sur`: lowercase, no accents, single dashes, up to 40
characters). If the name gives no valid slug (`!!`, or a reserved word) the answer
asks for one.

| Answer                                                            | When                                                                                                                                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `201 { ok, tenant: {slug, name}, user }` + cookie `admin_session` | created; the cookie belongs to the NEW business (same flags as the login)                                                                                          |
| `400`                                                             | invalid business name, admin name, email (`El correo no es válido.`), weak password (`La contraseña debe tener al menos 10 caracteres.`), invalid or reserved slug |
| `409`                                                             | `El slug "x" ya está en uso.`                                                                                                                                      |
| `429`                                                             | `Demasiados intentos de alta desde esta conexión. Inténtalo de nuevo más tarde.`                                                                                   |

Rules and messages are the ones of the tenancy (slug) and of the admin accounts
(email, name, password, spec 20): `TenantService.create` and the existing
`CreateAdminUserUseCase` / `LoginAdminUseCase` are reused, not copied.

## The country of the business (`SIGNUP_COUNTRIES`, spec 60)

Every business has a country, and the country fixes its currency (`src/shared/domain/country.ts`):
`UY` charges in `UYU` and `AR` in `ARS`. A business stored before the spec 60 has no country and reads
as `UY`. `GET /api/branding` answers `country` and `currency`.

`SIGNUP_COUNTRIES` lists the countries the public signup accepts, separated by commas. Only `UY` when it
is not set; an unknown value stops the application at startup and the error names the variable. Do not
add `AR` before the plans can be charged in `ARS`.

`GET /api/signup/countries` is public, belongs to no business and answers `{ "countries": ["UY"] }`. The
form asks for the country only when there is more than one.

`POST /api/signup` answers `400`, creates nothing and does not claim the trial of the mailbox when:

- the country is unknown or not enabled: `El país no está disponible.`
- several are enabled and the body names none: `Elige el país del negocio.`

Only the owner of the system changes the country afterwards (see `docs/platform.md`).

## What the business is born with

- `tenants`: `trialEndsAt = now + 14 days`, `bookingQuota = 20`
  (`src/tenancy/domain/trial.rules.ts`). Businesses made by `tenant:create`, the
  default one and every older business have `null` / `null`: no trial, never blocked.
- The same base as `tenant:create` (`CatalogSeeder.seedBase()`): the "Principal"
  location and the seed schedule. No professionals, no services, public availability off.
- One `owner` account and its session.
- A welcome email with the panel link (`<public url>/n/<slug>/login`).

## One operation, no leftovers

The local Mongo has no multi-document transactions, so the flow compensates:

1. validate the input (nothing is created when it is invalid);
2. create the business (outside any scope: `unscoped`);
3. inside `TenantScope.run` of the new business: seed, create the owner, open the session, welcome;
4. if step 3 fails (an `Err` or an exception), `TenantEraser.erase` deletes the business and
   every scoped document of it (`SCOPED_COLLECTIONS`) and the failure is answered as it was.

The welcome email is sent in the background: without `GMAIL_USER` / `GMAIL_APP_PASSWORD`, or
if the send fails, the signup still succeeds and only a warning is logged.

## How a new business earns its trial (`SIGNUP_TRIAL`, specs 34, 35 and 51)

| `SIGNUP_TRIAL`    | What `POST /api/signup` does                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `email` (default) | The trial Pro of 21 days with **no card**: `planId` is ignored, no `checkoutUrl`, no `requiresCard`; the business stays closed to the public until the owner opens the link of confirmation, and the 21 days count from then. One trial per mailbox, no throwaway mailboxes. |
| `card`            | Only when set explicitly: the trial of Mercado Pago with a card of the spec 35 (`checkoutUrl`, `requiresCard: true`).          |
| `off`             | Nothing is asked (development and tests). `EMAIL_VERIFICATION=off` still means `off`.                                         |

The default changed from `card` to `email` in the spec 51: a deploy where the variable is set to `card`
keeps the card. Businesses already born with `requiresCard` keep the behavior of the spec 35.

## Businesses added by the owner of the system (spec 51)

`POST /api/platform/tenants` (see `docs/platform.md`) creates a business with the same provisioning
(`PrepareBusinessUseCase`: base and owner; the trial Pro; the mailbox claimed by
`ClaimTrialEmailUseCase`) but no password and no session: the admin gets an invitation by email,
`<PUBLIC_APP_URL>/n/<slug>/activar?token=<token>`. The token is 32 random bytes; only its SHA-256 is
kept in `admin_invitations` (scoped by business, unique `tokenHash`, no TTL so an expired link still
reads as pending). A link lasts 7 days and serves once; "Reenviar invitación" revokes the earlier ones.

### `POST /api/admin/invitation/accept`

Public (no admin guard), in the business of `X-Tenant`, like the login. Body
`{ "token": "...", "password": "..." }` (zod: `token` up to 128 characters, `password` 10 to 128).

| Answer                                                                                             | When                                                    |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `200 { "message": "Listo. Ya puedes entrar a tu negocio." }`                                       | the password is set and the inactive account activated, every session of the account is closed (`ActivateInvitedAdminUseCase`), the email counts as confirmed and the 21 days of the trial Pro start now (`ConfirmBusinessEmailUseCase`, the same step as the link of confirmation) |
| `400 { "statusCode": 400, "message": "Datos inválidos.", "fields": [...] }`                       | a field missing, not a text, or out of its length       |
| `400` `El enlace no es válido o ya venció. Pide uno nuevo al administrador de BookingApp.`         | token unknown, expired, used, revoked or of another business |

No session is opened: the admin logs in with the new password.

## Rate limit

`SignupRateLimiter` (port) with an in-memory sliding window per IP (`request.ip`): 5 attempts
per hour (failed ones count). `SIGNUP_RATE_LIMIT_MAX` overrides the 5 (tests, staging). It is
per process: several instances count on their own, and a restart forgets the counts. Behind a
proxy configure Express `trust proxy`, or every client shares the proxy's IP.

## Trial status

`GET /api/admin/session` with an account cookie answers `{ ok, user, trial }`; with the shared
key it is still exactly `{ ok: true }`.

```json
{
  "trial": {
    "endsAt": "2026-12-09T10:00:00.000Z",
    "daysLeft": 14,
    "bookingsMade": 3,
    "bookingQuota": 20,
    "blocked": false
  }
}
```

`trial` is `null` when the business has no trial. `daysLeft` rounds up and is `0` when the time
is over. `blocked` = time over OR `bookingsMade >= bookingQuota`. `bookingsMade` counts every
booking of the business (cancelled ones too; a deleted booking no longer counts).
The business record is cached for a minute by `TenantService`, the count is live.

## Storage quota (spec 22)

A business made by the signup also gets `storageQuotaBytes` = 50 MB; `GET /api/admin/session` adds
`storage: null | { usedBytes, quotaBytes, percent, level }` and at 100 % new bookings answer
`403 Este negocio alcanzó el límite de almacenamiento de su plan.` See [atlas-limits.md](./atlas-limits.md).

## Blocked business

`POST /api/bookings` (the website uses the same `CreateBookingUseCase`)
answers `403 Este negocio alcanzó el límite de su prueba.` through the `TrialGate` port
(`TenancyTrialGate` asks `GetTrialStatusUseCase`). The check is the first thing the use case does.
Admin routes, catalog, availability reads, accounts and cancellation keep working.

## Layers

`src/signup` (`MIGRATED_MODULES` and `RESULT_MODULES`): `domain/signup.rules.ts`;
`application/` ports `BusinessSeeder`, `WelcomeNotifier`, `SignupRateLimiter`, use cases
`SignUpBusinessUseCase` (tenant + compensation) and `ProvisionBusinessUseCase` (`PrepareBusinessUseCase`
seed + owner, then session and welcome). Spec 51 adds the port `AdminInvitationStore` (Mongo and
in-memory adapters, one shared contract) and `InvitationMailer`, and the use cases
`InviteBusinessUseCase`, `SetUpInvitedBusinessUseCase`, `IssueInvitationUseCase`,
`ClaimInvitationUseCase`, `AcceptInvitationUseCase`, `ResendInvitationUseCase`,
`GetInvitationStatusUseCase` and `ConfirmBusinessEmailUseCase` (shared with `VerifyEmailUseCase`); `infrastructure/` controller, in-memory limiter, catalog seeder adapter,
email welcome adapter. `src/tenancy` also joined both lists: `TenantEraser`,
`TenantBookingCounter`, `GetTrialStatusUseCase`, `trial.rules.ts`.
