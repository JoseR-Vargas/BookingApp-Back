# Tenancy (one database, many businesses)

Every business (tenant) shares the same collections. A `tenantId` on each
document keeps them apart. Isolation is enforced by infrastructure, not by
each repository, so a forgotten filter cannot leak data.

## Model

- `tenants` collection: `slug` (unique), `name`, `status` (`active` or
  `suspended`), `isDefault`, `createdAt`, and the trial of spec 21
  (`trialEndsAt`, `bookingQuota`; both `null` = no trial). It has no `tenantId`.
- Scoped collections: `professionals`, `services`, `locations`,
  `business_settings`, `branding`, `bookings`, `admin_users`, `admin_sessions`
  (spec 20, see [admin-accounts.md](./admin-accounts.md)) and `subscriptions`
  (spec 23, see [billing.md](./billing.md); `payment_events` is the one global exception).
  Each declares
  `tenantId: ObjectId` and applies `tenantScopePlugin`.
- Unique indexes start with `tenantId` (`{tenantId, id}`, `{tenantId, key}`,
  and the booking slot index `{tenantId, professional.id, date, slots}`), so
  two businesses may share an id such as `alex-garcia`. The cancel-token index
  stays global.
- `admin_sessions` also has a TTL index on `expiresAt` (it cannot start with
  `tenantId`).
- There is no shared admin key (spec 41): every business is entered with an
  account of its own (`npm run admin:create`).
- The collections of the bot of WhatsApp were removed with the bot (the owner
  decided): nothing outside the six collections above is scoped.

## Request flow

0. `POST /api/signup` (spec 21) and `POST /api/webhooks/payments` (spec 23: the event names the business) are the exempt routes. Signup: it has no business until
   it creates it, then runs the rest inside the new business's scope. See
   [signup.md](./signup.md). The routes of the owner of the system
   (`/api/platform/*`, spec 25) are exempt too: they read across businesses,
   they have no business of their own and they must answer even when the
   default business is suspended. See [platform.md](./platform.md).
1. `TenantMiddleware` reads the `X-Tenant` header. No header means the default
   business. Unknown or invalid slug: `404 Negocio no encontrado`. Suspended:
   `403 Este negocio no está disponible.`
2. The rest of the request runs inside an `AsyncLocalStorage` scope
   (`TenantContext` / `TenantScope` ports in `src/shared/application`).
3. The Mongoose plugin adds `tenantId` to every query, update, delete, count,
   distinct, exists and aggregate (a `$match` is prepended), and stamps it on
   every saved document. A query that names another tenant, or that runs with
   no scope at all, throws `TenantContextError`: it fails closed.
4. `unscoped(reason, fn)` is the only escape. Use it for the migration, the
   scripts, the tenant resolution itself and the panel of the owner of the
   system (spec 25), which reads across businesses.

Domain and application code never see the tenant: only adapters do.

## Commands

```bash
npm run tenant:create -- --slug barberia-sur --name "Barbería Sur"
npm run tenant:migrate -- --dry-run   # reports what would change, writes nothing
npm run tenant:migrate                 # runs the migration
```

`tenant:create` makes the business, its "Principal" location and its schedule
settings. It has no professionals or services. It rejects invalid, reserved
and duplicate slugs. The migration also runs at startup (before the seeders),
is idempotent, and swaps the old unique indexes for the tenant-first ones.

## Signup and trial (spec 21)

A business can also be created by itself: `POST /api/signup` makes the business
(`trialEndsAt` = +14 days, `bookingQuota` = 20), the same base as `tenant:create`, its
first `owner` and the session. A business whose trial is over (time or quota) answers
`403` to new bookings only. `tenant:create` keeps making businesses without a trial
(`null`/`null`). The failure of a signup deletes the business and its scoped data
(`TenantEraser`). Details in [signup.md](./signup.md).

## Storage quota and limits (spec 22)

`tenants` also keeps `storageQuotaBytes` (50 MB for businesses made by the signup, `null` = no cap),
`storageUsedBytes` and `storageMeasuredAt`. The availability cache is partitioned by the business in
force. Details in [atlas-limits.md](./atlas-limits.md).

## Backup and restore (Atlas free)

Atlas free has no automatic backups. Prefer `npm run db:backup` / `npm run db:restore` (see
[atlas-limits.md](./atlas-limits.md)). Before any migration on real data:

```bash
mongodump --uri "$MONGO_URI" --out ~/Backups/booking-$(date +%F)
mongorestore --uri "$MONGO_URI" --drop ~/Backups/booking-YYYY-MM-DD/<db>
```

## Adding a new collection

1. Add `tenantId?: Types.ObjectId` (with `index: true`) to its schema.
2. Call `tenantScopePlugin(Schema)` right after `SchemaFactory.createForClass`.
3. Start every unique index with `tenantId`.
4. Add the collection to `SCOPED_COLLECTIONS` and `INDEX_PLANS` in
   `src/tenancy/infrastructure/migration/tenant-migration.ts`.
5. Integration tests run inside a business (`int-tenant-scope.setup.ts`); raw
   seeds must carry `TEST_TENANT_ID`.

## The files of a business (photos, logo and hero photo)

An `<img>` tag cannot send the `X-Tenant` header, so the photo of a professional, the logo and the
hero photo (`/api/branding/hero-image`) of a business other than the default one would be asked to the
default business and answer `404`. The files therefore name their business in the URL: `/api/catalog/professionals/<id>/photo?v=7&tenant=sur`.

- `TenantMiddleware` takes the business from the **header** first, and from the **`tenant` query**
  only on a read (`GET` and `HEAD`). A request that changes data never takes its business from the
  query (`slugOfRequest`).
- The front adds `tenant=<slug>` to the URL of a file when the route is `/n/<slug>/...`
  (`backendAssetUrl`). In the default business nothing is added.
