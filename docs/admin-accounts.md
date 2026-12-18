# Admin accounts (spec 20)

Each business has its own admin accounts with a password and a role. The panel
signs in with a session cookie. Since spec 41 it is the only way in: the shared
admin key was removed.

## Model

- `admin_users`: `tenantId`, `email` (lowercase, unique per business), `name`,
  `passwordHash`, `role` (`owner` | `staff` | `viewer`), `active`, `createdAt`,
  `lastLoginAt`. Indexes: `{tenantId, email}` unique, `{tenantId, role}`.
- `admin_sessions`: `tenantId`, `userId`, `tokenHash`, `expiresAt`, `createdAt`,
  `userAgent`. Indexes: `{tenantId, tokenHash}` unique, `{tenantId, userId}` and
  a TTL on `expiresAt` (MongoDB removes expired sessions, no cron). The TTL index
  cannot be compound, so it is the one index without `tenantId`.
- Both collections are tenant-scoped (`tenantScopePlugin`, `SCOPED_COLLECTIONS`,
  `INDEX_PLANS`). The same email in two businesses is two accounts.

## Security

- Passwords: Node's `crypto.scrypt` (N=16384, r=8, p=1, 16-byte salt), stored as
  `scrypt$N$r$p$salt$hash`, compared with `timingSafeEqual`. 10 to 128 characters.
- Session token: 32 random bytes (base64url). Only its SHA-256 is stored. It lives
  in the cookie `admin_session` (`HttpOnly; SameSite=Lax; Path=/`, plus `Secure` when
  `NODE_ENV=production`), 7 days.
- A token only works in the business that issued it: the lookup runs inside the
  request's tenant scope (`X-Tenant`), so business B never finds the session of A.
- Login failures (unknown email, wrong password, inactive account, malformed input)
  answer the same `401 Correo o contraseña incorrectos` and do the same work (a
  dummy scrypt runs when there is no account).
- No response carries `passwordHash` or the token (only the cookie of the login).
- Deactivating an account or rotating its password revokes its sessions.
- The last active owner cannot be demoted or deactivated (`409`).

## Roles

| Action | owner | staff | viewer |
| --- | --- | --- | --- |
| Read bookings, statistics, admin catalog | yes | yes | yes |
| Update / delete bookings (`PATCH`, `DELETE /bookings/:id`) | yes | yes | no |
| Professionals, services, locations, schedules, branding, public availability | yes | no | no |
| User administration | yes | no | no |

`@Roles(...)` (`src/auth/infrastructure/http/roles.decorator.ts`) sets the roles of
a route or controller. A guarded route without it is readable by every role and
owner-only for any mutating method, so a new route is closed by default. A forbidden
role answers `403 No tienes permiso para realizar esta acción.`; no credential
answers `401`. The legacy key counts as owner.

## HTTP

| Route | Who | Notes |
| --- | --- | --- |
| `POST /api/admin/session` | public | `{email, password}` -> `200 {ok, user}` + cookie |
| `GET /api/admin/session` | any credential | key: `{ok: true}`; session: `{ok: true, user, trial}` (`trial` is `null` without a free trial, spec 21) |
| `DELETE /api/admin/session` | public | revokes the cookie's session, clears it, `{ok: true}` |
| `GET /api/admin/users` | owner | list |
| `POST /api/admin/users` | owner | `{email, name, password, role}` -> 201 |
| `PATCH /api/admin/users/:id/role` | owner | `{role}` |
| `POST /api/admin/users/:id/deactivate` | owner | revokes its sessions |
| `PUT /api/admin/users/:id/password` | owner | `{password}`, revokes its sessions |
| `POST /api/admin/password/forgot` | public (`X-Tenant`) | `{email}` -> always `202 {message}` (spec 42) |
| `POST /api/admin/password/reset` | public (`X-Tenant`) | `{token, password}` -> `200 {message}`; opens no session (spec 42) |

## No shared key (spec 41)

`AdminAuthGuard` accepts only the session cookie of an account of the business.
An `Authorization: Bearer …` header never authenticates (401). The WebSocket
handshake (`BookingsGateway`) also accepts only the session cookie.

`POST /api/admin/session` has two limits, counted in the `rate_limits` collection:

- At most 20 attempts per client IP every 15 minutes, successful or not (scope
  `admin-login-ip`). `ADMIN_LOGIN_IP_LIMIT_MAX` overrides the 20 (tests,
  staging; the e2e raises it). A successful login does not clear the count. The IP is
  checked first: a refused IP never counts a failure for the email.
- At most 5 failed logins per email (trimmed, lowercase) every 15 minutes (scope
  `admin-login-email`).

Past either limit it answers 429 with `Retry-After` and
`Demasiados intentos. Probá de nuevo en unos minutos.`, whether the email exists
or not. When a counter cannot be reached the login answers 503.

The client IP is `clientIp(request)` (`src/shared/infrastructure/http/client-ip.ts`),
the key of every per-IP limit. On Vercel, X-Forwarded-For carries only the
visitor's address, also through the front's `/api` rewrite, and Vercel overwrites
the value a visitor sends (checked on preview deploys, spec 41).

## Forgotten password (spec 42)

Only the accounts of a business use it; the owner of the platform (`/owner`) does not.

- `POST /api/admin/password/forgot` with `X-Tenant` and `{ "email": "ana@example.com" }` always
  answers `202 { "message": "Si el email tiene una cuenta, te enviamos un enlace para cambiar la contraseña." }`,
  whether the account exists, is inactive or not. Only an active account gets a mail.
  - The token is 32 random bytes (base64url); only its SHA-256 (hex) is stored, in
    `admin_password_resets` (tenant plugin; unique `tokenHash`; TTL on `expiresAt`). It lasts
    30 minutes, serves once (`usedAt`) and a new request deletes the earlier links of the account.
  - The mail (`Cambiá tu contraseña de BookingApp`) leaves in the background: the answer never
    waits for it, and a failure is only logged. The link is the public address of the business
    plus `/restablecer?token=<token>` (`<url>/n/<slug>/restablecer?...`; the default business keeps
    the plain URL, like every other mail).
  - At most 3 requests per email (trimmed, lowercase) every hour, counted in `rate_limits` under
    the scope `password-forgot`: then `429` with `Retry-After` and
    `Demasiados intentos. Probá de nuevo en unos minutos.` When the counter cannot be reached: `503`.
- `POST /api/admin/password/reset` with `X-Tenant` and `{ "token": "...", "password": "..." }`:
  - `200 { "message": "Listo. Ya podés entrar con tu contraseña nueva." }`: the password changes
    through `RotateAdminPasswordUseCase`, which closes every session of the account. No session is
    opened; the person logs in again.
  - `400 "La contraseña debe tener al menos 10 caracteres."` for a short password (nothing changes,
    the link keeps working).
  - `400 "El enlace no es válido o ya venció. Pedí uno nuevo."` for an unknown, expired, used or
    other-business token, or an account that is no longer active.

## Bootstrap

```bash
npm run admin:create -- --tenant barberia-sur --email ana@example.com --name "Ana" --password "a-long-password"
```

Creates the first owner of the business (`--tenant` is the slug). The owner creates
the rest from the panel.

## Layers

`src/auth` follows the light hexagonal layout (`MIGRATED_MODULES` and
`RESULT_MODULES` include `auth`): `domain/` (rules, errors), `application/` (ports
`AdminUserReader/Writer`, `AdminSessionReader/Writer`, `PasswordHasher`,
`SessionTokens`, one use case per action) and `infrastructure/` (Mongo and
in-memory repositories, scrypt hasher, token generator, controllers, guard).
Contract suites: `admin-user-repository.contract.ts` and
`admin-session-repository.contract.ts`. The auth errors have kind `forbidden`
(the shared kinds have no "unauthorized"); `respondAuth` answers them as 401.
