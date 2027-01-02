# Atlas free limits (spec 22)

The free Atlas tier has 0.5 GB of data and indexes, about 100 operations per
second shared by every business, no automatic backups, and it pauses the cluster
after 30 days without connections. This is how the app stays inside it.

## Defaults and environment variables

| What                         | Default            | Variable                           |
| ---------------------------- | ------------------ | ---------------------------------- |
| Availability cache (per process) | 60 s           | `AVAILABILITY_CACHE_TTL_SECONDS` (`0` turns it off) |
| Public requests per IP       | 120 per minute     | `PUBLIC_RATE_LIMIT_PER_MINUTE`     |
| Signup attempts per IP       | 5 per hour         | `SIGNUP_RATE_LIMIT_MAX`            |
| Admin login attempts per IP  | 20 per 15 minutes  | `ADMIN_LOGIN_IP_LIMIT_MAX`         |
| Storage quota of a new business | 50 MB (constant) | `DEFAULT_STORAGE_QUOTA_BYTES` in `src/tenancy/domain/storage.rules.ts` |
| Storage measurement reuse    | 10 min (constant)  | `STORAGE_MEASUREMENT_TTL_MS`       |

Tests that hammer the public routes (e2e) raise `PUBLIC_RATE_LIMIT_PER_MINUTE`.

## Availability cache

`GetAvailabilityUseCase` keeps each good answer for 60 s in the memory of the
process (`AvailabilityCache` port, `InMemoryAvailabilityCache`). The key is
**business + date + service ids (in order) + location + chosen duration**; entries are never shared
between businesses. Errors are never cached. The HTTP response does not change.

Invalidation is per business and happens after every write of the bookings
(`create`, `update`, `delete`, `cancelIfConfirmed`), of locations (including their
schedule), professionals and services (`invalidatingWriter` decorates the writer
ports in the modules). A read that was computing while a write happened does not
store its stale answer. Public settings (`/disponibilidad` on/off, days, published
services) are read on every request; only the per-day answers are cached.

With several instances each one has its own cache: a change made on another
instance can show up after at most one TTL (60 s). The booking itself is always
checked against the database, which stays the authority.

## Rate limit per IP

`GET /api/availability`, `GET /api/public-availability` and `POST /api/bookings`
share one fixed window per IP (`request.ip`), 120 per minute
(`PUBLIC_RATE_LIMIT_PER_MINUTE` overrides it). Over the limit:
`429 { "statusCode": 429, "message": "Demasiadas peticiones. Intenta más tarde." }`.
Admin routes and the rest are not limited (signup has its own
limit). Since spec 41 the counters live in MongoDB (collection `rate_limits`, one
document per scope, IP and window), so every instance of the backend shares them;
a TTL index on `expiresAt` deletes each counter once its window is over. If MongoDB
cannot be reached the request passes and the failure is logged. `configureApp`
sets Express `trust proxy` to one hop (Vercel), so `request.ip` is the visitor's
address, not the proxy's.

## Storage quota per business

A business created by the signup gets `storageQuotaBytes` = 50 MB; the default
business, `tenant:create` and older businesses have `null` (no cap). The size is
the sum of `$bsonSize` of the business's documents in the scoped collections
(photos, logos and hero photos are what weigh; each is capped at 200 KB, and a
business has one hero photo, whose bytes are not read with the branding). **Indexes are
not counted** (Mongo reports them per collection, not per business) and the bot collections are not scoped.
It is measured on demand when the panel reads `GET /api/admin/session` and reused
for 10 minutes (kept in `storageUsedBytes` / `storageMeasuredAt` of the `tenants`
record): no cron, one aggregation per scoped collection per business per 10 min.

```json
{ "storage": { "usedBytes": 36700160, "quotaBytes": 52428800, "percent": 70, "level": "warning" } }
```

`storage` is `null` without a cap. `level`: `ok` (<70 %), `warning` (>=70 %),
`critical` (>=90 %), `blocked` (>=100 %). When `blocked`, `POST /api/bookings` answers
`403 Este negocio alcanzó el límite de almacenamiento de su plan.` (website and bot)
and uploading a professional photo is refused with the same message. Removing
photos, cancelling, reading and the admin keep working so the owner can free space.

## Bot data retention

`processed_messages` (48 h on `createdAt`) and `conversation_states` (24 h on
`updatedAt`) already expire through TTL indexes defined in their schemas; both are
shorter than the 90 days of the spec, so they stay. `bookings` and the catalog
never expire. The tests check the index definitions (`listIndexes`); a test that
waits for the TTL monitor (runs every 60 s) would be slow and flaky.

## Backup and restore

Needs the MongoDB Database Tools (`mongodump`, `mongorestore`) and `MONGO_URI`
(in `.env` or the environment, naming the database).

```bash
npm run db:backup                         # dumps to backups/<date>_<time>
npm run db:restore -- backups/2026-11-26_100509 --yes
npm run db:restore -- bookingapp-2026-12-27.archive.gz --yes   # a gzip archive
```

Both print the database they touch (credentials hidden). The backup refuses a
destination that exists; the restore needs `--yes`, replaces (`--drop`) only that
database's collections and refuses a folder without a dump of it (or an archive
file that does not exist). Try the restore on a test database first. `backups/`
holds customer data: do not commit it.

### Daily encrypted backup (spec 47)

`.github/workflows/db-backup.yml` runs every day at 07:00 UTC (04:00 in
Montevideo) and on demand (`gh workflow run db-backup.yml`). It pipes
`mongodump --archive --gzip` into `age -r <public key>`, so the plain dump never
touches the runner's disk, and uploads `bookingapp-<YYYY-MM-DD>.archive.gz.age`
as an artifact kept 30 days. The job fails if the encrypted file is under 1 KB
(empty dump) or if `MONGO_URI` / `BACKUP_AGE_RECIPIENT` are missing. Setup of the
secret and the variable: `docs/deployment.md`.

The repository is **public**: anyone signed in to GitHub can download its
artifacts. That is why the backup is always encrypted; never upload a plain dump.

**The key pair (once).** Generate it with [age](https://age-encryption.org):

```bash
age-keygen -o key.txt     # prints "Public key: age1..."
```

- The public key (`age1...`) goes into the GitHub variable `BACKUP_AGE_RECIPIENT`.
  It can only encrypt; it is safe to have it in GitHub.
- The private key (`key.txt`, the `AGE-SECRET-KEY-...` line) is the only way to
  read the backups. Keep it in a password manager, **outside the repository and
  outside the development machine**, and delete the local `key.txt`. If it is
  lost, every backup becomes unreadable.

**Restore a daily backup.**

```bash
gh run list --workflow db-backup.yml --limit 5         # pick a green run
gh run download <run-id> --name bookingapp-2026-12-27.archive.gz.age --dir restore/
age -d -i key.txt -o bookingapp-2026-12-27.archive.gz \
  restore/bookingapp-2026-12-27.archive.gz.age
npm run db:restore -- bookingapp-2026-12-27.archive.gz --yes
```

The archive keeps the namespaces of the production database and the restore
selects them with `--nsInclude=<database>.*`, where `<database>` is the one named
in `MONGO_URI`. So `db:restore` only restores an archive into a database with the
**same name** (on another cluster, or production itself). To restore it into a
database with another name (`booking_restore_test`), call `mongorestore` directly:

```bash
mongorestore --uri="mongodb+srv://.../booking_restore_test" \
  --archive=bookingapp-2026-12-27.archive.gz --gzip --drop \
  --nsFrom='<prod-database>.*' --nsTo='booking_restore_test.*'
```

**Restore drill.** Before trusting the backups (and after changing the key), run
the whole chain on `booking_restore_test` first, never on production: trigger the
workflow, download, decrypt, restore, check that it has the same collections as
production (`db.getCollectionNames()` in `mongosh`), then drop that database and
delete the local files (`key.txt`, the `.archive.gz`, `restore/`). The decrypted
archive holds customer data: never commit it.

**Scheduled runs stop after 60 days without activity.** GitHub disables scheduled
workflows in a public repository after 60 days without commits, and emails a
warning before. Re-enable it in Actions > DB backup > Enable workflow, or with
`gh workflow enable db-backup.yml`.

## Measure the real usage

Atlas UI: Cluster > Metrics (operations per second, data size). From a shell:
`db.stats()` in `mongosh`. A business's own size is in `tenants.storageUsedBytes`.

## The 30-day pause

Atlas pauses a free cluster after 30 days without connections. Resume it from the
Atlas UI (data is kept). A weekly uptime ping to `/health` keeps it awake only if
the app connects to the database; do a `db:backup` before leaving it idle.

## Checklist before migrating (schema or provider)

1. `npm run db:backup` and check that the folder has the database.
2. `npm run tenant:migrate -- --dry-run`.
3. Restore the dump on a `*_test` database and start the app on it.
4. Check `db.stats()` stays under 0.5 GB with indexes.
5. Run the migration, then the smoke checks, keep the backup.
