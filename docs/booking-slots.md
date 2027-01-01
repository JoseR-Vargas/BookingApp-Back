# Booking slots (30-minute grid, configurable start interval)

## Rule

- Occupancy is always on a 30-minute grid. Start times offered to the public are every
  `startIntervalMinutes` counted from the opening time (default 30: `09:00`, `09:30`, ...),
  inside the opening hours. `startIntervalMinutes` is a multiple of 30 between 30 and 480,
  stored in `business_settings` next to the hours (`PUT /api/admin/schedule` accepts it as an
  optional field; when omitted the stored value is kept). A document stored without the field
  reads as 30. A day can also carry its own `starts` list (`HH:mm`, on the 30-minute grid, inside
  `[open, close)`, stored sorted): that day offers exactly those starts and ignores the interval;
  a day without `starts` follows the interval. `PUT /api/admin/schedule` replaces the whole week,
  so a day sent without `starts` loses its list. `offeredStarts` in `src/shared/domain/schedule/schedule.rules.ts` (re-exported by `src/availability/availability.calculator.ts`) is the single
  source of this rule: availability, booking creation and booking updates all go through it. The
  occupancy rules (`occupiedSlots`, `freeStartTimes`, `windowSlots`) live in
  `src/availability/domain/occupancy.rules.ts`, re-exported by the same calculator file for the
  modules that are not migrated yet; the availability of a day is `GetAvailabilityUseCase`
  (`src/availability/application/use-cases/`).
  The hours
  are stored per weekday as `HH:mm` strings **in each location** (`locations` collection, see
  [locations.md](./locations.md)) and edited from the admin panel
  (`PUT /api/admin/locations/:id/schedule`; `PUT /api/admin/schedule` edits the default location).
  `business_settings` only keeps the legacy copy that seeded the "principal" location.
  `SCHEDULE` in `src/catalog/catalog.config.ts` is the seed used for a new location and for a
  database without stored hours: Mon-Fri 09:00-20:00, Sat 09:00-18:00, Sun closed.
  Everything above (interval, per-day `starts`) applies **per location**: each location offers its
  own start times.
- A booking occupies `ceil(totalDuration / 30)` consecutive 30-minute blocks from its start.
  The blocks are stored in `booking.slots`.
- There is no gap between bookings: a booking that ends exactly at `:00` or `:30` frees that
  same time for the next client.
- The last start must leave the whole window before closing.
- A booking may end the next day when the location is open on both sides of midnight
  ([Bookings past midnight](#bookings-past-midnight-spec-57)).

| Start | Duration | Blocks occupied     | Next free start |
| ----- | -------- | ------------------- | --------------- |
| 09:00 | 20 min   | 09:00               | 09:30           |
| 09:00 | 50 min   | 09:00, 09:30        | 10:00           |
| 09:00 | 90 min   | 09:00, 09:30, 10:00 | 10:30           |

Example with opening 09:00, closing 20:00 and `startIntervalMinutes: 180`: a 30-minute service
is offered at `09:00`, `12:00`, `15:00`, `18:00`; a 3-hour service at `09:00`, `12:00`, `15:00`
(the last start must still leave the whole window before closing). Booking at `10:00` is
rejected with the usual "horario no disponible" error. Bookings made before the interval
changed stay valid even if they fall off the new starts; they are not counted as out of hours.

`GET /api/availability` returns, per professional, only the free start times. Double booking is
prevented by two partial unique indexes on the confirmed bookings: `{ professional.id, date, slots }`
and `{ professional.id, blocks }`, which also sees a clash between two dates.
The index is per **professional**, not per location: a professional who rotates between
locations cannot be booked at two of them at the same time, and an availability lookup for one
location hides the hours the professional already has booked at another.

## Bookings past midnight (spec 57)

- The day must be open until midnight and the next one from `00:00`, for as long as the booking
  lasts. Otherwise the last start is the one that ends at closing time.
- `date` and `time` are the ones of the start. `slots` keeps counting: a 2-hour booking at `23:00`
  has `23:00`, `23:30`, `24:00`, `24:30`.
- `blocks` (stored, never in the API) has the real date of each slot: `2027-01-09T00:30`. The
  mapper derives it from `date` and `slots`, so both change together.
- Bookings stored before this spec have no `blocks` and need no migration: the check made before
  storing reads `slots` of the day, the day before and the day after.
- Going back to an older backend hides the blocks after midnight: review those bookings first, and
  drop the index `uniq_confirmed_professional_block`, because that backend does not update `blocks`.
  Before coming back, unset `blocks` on the bookings it changed.

## Hours of a day: open/close or blocks (spec 54)

A day of `weekly` is one of:

| Stored                                    | Means                                                              |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `{ closed: true }`                        | Closed                                                             |
| `{ closed: false, open, close, starts? }` | One stretch. `close` is at most `23:30`. Days saved before spec 54 |
| `{ closed: false, blocks, starts? }`      | The 30-minute blocks attended, `00:00` to `23:30`, gaps allowed    |

- Both open variants are accepted by `PUT /api/admin/schedule` and
  `PUT /api/admin/locations/:id/schedule`; a day with `blocks` ignores `open` and `close`. The panel
  writes blocks; nothing is migrated.
- `blocks` off the grid, repeated or empty is a `400`. A full day is the 48 blocks; there is no flag.
- `intervalsOf(day)` turns any variant into stretches `[start, end)` in minutes (0 to 1440) and is the
  only reader of `open`, `close` and `blocks`. Blocks in a row are one stretch.
- A booking fits only if its whole duration is inside one stretch: it never crosses a gap or midnight.
- `startIntervalMinutes` counts from the beginning of **each** stretch. `starts` must be inside them.

Example: with blocks from 09:00 to 11:30 and from 15:00 to 18:30, a 30-minute service is offered
`11:30` and `15:00` but not `12:00`; a 60-minute one is not offered `11:30`.

## Services without professional (spec 52)

- A service with `professionals: []` is booked against its **location**, one booking at a time. The
  mode is decided by the stored list: a service whose professionals are all inactive still needs one.
  `GET /api/catalog` says which is which with `mode: 'professional' | 'location'` in each service.
- `GET /api/availability` adds `mode`. In `location` mode `professionals` is `[]` and the free starts
  come in `times: [{ time, professionals: [] }]`.
- Only the bookings without professional of that location block it; the ones with professional do not,
  and the other way around.
- Services of both kinds are never combined: `400` with `Este servicio se reserva aparte: no se
combina con servicios con profesional.`
- `POST /api/bookings` needs no `professional` for them, and the booking has `professional: null`.
- A professional sent for them is a `400` (`el servicio se reserva sin profesional`), never dropped,
  also when it only has a name. An
  edit that changes the services of a booking without naming a professional does drop the stored one.
- Storage: the unique index is on `professional.id`, so the Mongo adapter stores
  `professional.id = "location:<locationId>"` (`locationAgenda`) and the mapper reads it back as
  `null`. Whoever reads the `bookings` collection without the mapper must skip those ids
  (`isLocationAgenda`).

## Services by the hour (spec 56)

A service has `pricing: 'fixed' | 'hourly'` (absent in the store = `fixed`). With `hourly`, `price`
is the price of ONE hour, `duration` the minimum and `maxDuration` the maximum, in minutes and in
steps of 30. The client chooses the time and the service is always booked alone.

| Request | Field | Without it |
| --- | --- | --- |
| `GET /api/availability` | `duration` | the minimum |
| `POST /api/bookings/availability` | `duration` | `400` |
| `POST /api/bookings` | `services[].duration` | `400` |
| `PATCH /api/bookings/:id` | `services[].duration` | without `services`, the stored time is kept |

The booking stores the chosen `duration` and the price of those hours:
`Math.round(price * duration / 60)`. A `duration` for a service of fixed price is a `400`, except in
`PATCH`, where it is ignored as before. An edit that changes the schedule uses the current price and
limits of the catalog.

## Locations in availability and bookings

- `GET /api/availability?date&serviceIds[&locationId]`: without `locationId` the default
  location is used. An unknown or inactive id is a `404` `Location "<id>" not found`. Only the
  professionals assigned to the location are returned, with that location's schedule. The
  response adds `location: { id, name }`.
- `POST /api/bookings` accepts `location: { id }` (the name is taken from the catalog, never from
  the client). Without it the default location is used while a single location is active; with
  several: `400` `Error de validación: debes elegir un local`. Other errors:
  `Error de validación: <profesional> no trabaja en <local>`, `Error de validación: el local
seleccionado no existe` (unknown or inactive), and the usual "el horario ... no está
  disponible" when the time is not offered by THAT location's schedule. The booking stores
  `location: { id, name }`.
- `POST /api/bookings/availability` accepts an optional `locationId` (default: the default
  location). An unknown or inactive location, or a professional who does not work there, answers
  `{ "available": false }`.
- `PATCH /api/bookings/:id` validates a change of date, time, services or professional against the
  location stored in the booking and cannot change it (a `location` in the body is ignored). A
  booking without `location` is validated against the default location and is not rewritten.
  Rescheduling a booking whose location was deactivated is refused with `el local seleccionado no
existe`; changing only its status still works.

## Deploy: migrate existing bookings

Bookings created before the 30-minute grid store hourly blocks (a 90-minute booking holds 2
blocks instead of 3). Recompute them when deploying, otherwise some times stay free by mistake:

```bash
MONGODB_URI=... node scripts/migrate-slots-30min.js            # dry run (default)
MONGODB_URI=... node scripts/migrate-slots-30min.js --apply    # writes
```

Only confirmed bookings from today on are changed. Re-running is safe.

Its tests are not picked up by the default Jest config:

```bash
npx jest --rootDir . --testRegex 'scripts/.*\.spec\.js$' --transform '{}'
```
