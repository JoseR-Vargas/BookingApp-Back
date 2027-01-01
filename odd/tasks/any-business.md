# Bookings for any kind of business (SPEC 52, 53, 54)

Objective: implement SPEC 52, 53 and 54 of `BookingApp_Front/specs/` in Back and Front, in that order.
Branch: `spec-52-54-any-business` (both repos; Front is based on `docs/specs-52-54-any-business`). Delivery: `ask-on-risk`; one PR per repo (`size:exception`), chosen by the user; merge is the user's decision, Back first.
Runner: Back `npx jest` + `npm run test:int` + `npx tsc --noEmit`; Front `npx vitest run` + `npm run e2e` (local Mongo on port 27018).

## Specs

The spec files are the source of truth; read each one whole (Scope, Data model, Implementation plan, Acceptance criteria).

- S1: `BookingApp_Front/specs/52-services-without-professional.md`. Exact strings: "Sin profesionales: el cliente reserva directo el servicio", "Este servicio se reserva aparte: no se combina con servicios con profesional.", "Sin profesional", "Experiencia (opcional)".
- S2: `BookingApp_Front/specs/53-editable-home-texts.md`. Exact strings: "Portada", "Restaurar texto original", "Portada guardada".
- S3: `BookingApp_Front/specs/54-full-day-and-hour-grid-schedule.md`. Exact strings: "Todo el día", "Copiar a todos los días", "Abierto las 24 horas", "09:00–12:00 · 15:00–19:00".

## Tasks

- T1 [S1] Back: catalog, availability, bookings, messages — inline — done
- T2 [S1] Front: services tab, selection, booking modal, panel, cards, e2e — inline — done
- T3 [S2] Back: branding `homeTexts` — inline — done
- T4 [S2] Front: home texts, "Portada" tab, e2e — inline — done
- T5 [S3] Back: `blocks` schedule variant — inline — done
- T6 [S3] Front: hour grid, public intervals, e2e — inline — done
- T7 [S1-S3] Independent verification (Risk item 1: persisted format; item 4: booking uniqueness) — delegated verifier — done

## Log

- L1 (2026-12-31): "En esta rama habia subido la spec desde la 52 hasta la 54 si mal no recuerdo, un plan de implementacion a ejecutar, necesitaba aprobarlas para que empezaras a trabajar, permiteme aprobarlas para que empieces."
- L2 (2026-12-31): the user chose "Aprobar las tres": local commits on work branches in both repos; push, PRs and merge stay with the user.
- L3: SPEC 52 assumes `professionalKey` is the uniqueness key. It is only the `_id` of the embedded professional. The unique index is `{ tenantId, professional.id, date, slots }`. A stored `null` would clash across locations, so the Mongo adapter stores `professional.id = location:<locationId>` and the mapper reads it back as `professional: null`. No index changes.
- L4: Baseline: jest 2830/2831 (`catalog.http.spec` "suffixes -2, -3" fails with ECONNRESET under load), test:int 359/362 (billing monthly limit, signup trial limit, seo without PUBLIC_APP_URL fail on the base), vitest 1727/1727. No Docker on this machine: throwaway mongod/mongosh/Chromium live in the opencode temp dir.
- L5: T1/T2: the 11 jest failures after the change were response-shape expectations (`mode`) plus one real regression fixed (`POST /bookings/availability` without professional must stay 400 when the service needs one). RED was not observed separately: tests and code were written in the same batch. Bookings/availability/catalog jest green, bookings+platform int 83/83, e2e 52 4/4.
- L6: The public catalog filters inactive professionals, so an empty list is ambiguous there: `GET /api/catalog` adds `mode` to each service.
- L7: Docker is available since the user installed it: `booking-e2e-mongo` (mongo:latest) runs on port 27018 and replaces the throwaway mongod.
- L8: T3/T4: RED observed on branding jest before the code. Branding+architecture jest 229/229, branding int 20/20, vitest green, e2e branding + home-texts 5/5. `reserveButton` also names the same action in the navbar and in the contact card, so the home never mixes two labels. The contact block (address, phone, hours) is still placeholder text and is outside SPEC 53.
- L9: T5: RED observed (10 failing) before the code. Full jest 2900/2901 and test:int 367/369; the 3 failures are the ones of the baseline (L4). `GET /api/public-availability` days carry `hours` so the page never reads the stored variant; `/api/availability` did not change.
- L10: T6: vitest 1756 green, build ok, full e2e 113/114 (`password-reset` first case failed in the full run only; it passes alone). The touch e2e found a real defect: the summary grew while dragging and moved the grid under the finger, so the grid now publishes once, on release. The checkbox of SPEC 06 reads "Elegir las horas de inicio de este día" to tell it from the grid.
- L11: T7: independent verification found three blockers, all fixed: B1 the branding cache showed the home texts of one business in another (now tied to its slug, and entering a business without reload loads its brand); B2 the "Portada" tab could save over texts it had not loaded (no form until they load); B3 a professional sent for services without professional was dropped (now a 400). The long e2e runs stalled because the Mac went to sleep.
- L12: recheck: B1, B2 and B3 fixed, no regression. Two related gaps closed too: the brand follows the route when navigating between businesses, and an unsaved "Portada" draft does not reach another one. Front vitest 1760 green, full e2e 114/114. The `password-reset` failure of L10 was a race of the test: it typed the email in the login page.
- L13 (2026-12-31): "Si, hace la revision y luego cuando este ok, podes comitear pushear y abrir los PR"
- L14: native review of the Back, one part per spec because the whole range did not fit its budget: SPEC 52, 53 and 54 approved and acknowledged, no blockers. Follow-up, not blocking: tests for the location agenda in `/api/availability` and the public page, `POST /api/bookings` without professional over HTTP, the platform usage filter, all the home text fields over HTTP, and bookings that cross a gap; a professional sent with a name and no id is dropped; home texts accept U+2028.
- L15 (2027-01-01): "si estas spec solo falta mergearlas, entonces abre otra spec y arreglaq los conflictos y losa mergeo asi evitamos conflictos y errores a futura". SPEC 55 (`BookingApp_Front/specs/55-green-tests-and-review-follow-ups.md`), on branch `spec-55-green-tests-and-review-follow-ups` of both repos, based on this one: it closes the follow-ups of L14 and the failures that came from `master`.
- L16: SPEC 55 done: jest 2917/2917 fifteen times in a row, test:int 370/370 twice, e2e 114/114. One earlier e2e run failed once in `delete-service`: the confirmation dialog stayed open for 60 s. Cause not established (Chromium logged 57 display errors in that run and none in the green one); this spec does not touch that code.
- L17: cause of the `delete-service` failure found. Headless UI 2.2.10 loses the end of a transition when the dialog is closed while opening and React renders a frame late (reproduced 3/3 by delaying MessageChannel). Fixed in the Front with `useDialogPresence`, used by `ConfirmDialog` and `Modal`; e2e 115/115, vitest 1763. Runs of 13-15 minutes were the Mac going to sleep (`pmset -g log`), not the app.
