# Owner adds businesses + 21-day trial without card (SPEC 51)

Objective: implement `BookingApp_Front/specs/51-owner-adds-business-and-trial-without-card.md` in Back and Front.
Branch: `spec-51-owner-adds-business-and-trial-without-card` (both repos). Delivery: one PR per repo. Runner: Back `npm test` (jest) + `npm run test:int`; Front `npx vitest run` + e2e.

## Specs

- S1: SPEC 51 is the source of truth: `BookingApp_Front/specs/51-owner-adds-business-and-trial-without-card.md`, sections Scope, Data model, Implementation plan, Acceptance criteria. Read it whole.
- S2: "Sin `SIGNUP_TRIAL` definido, `POST /api/signup` responde 201 sin `checkoutUrl`, el negocio queda con `requiresCard` ausente o `false` y se envía el correo de confirmación de la SPEC 34." / "Con `SIGNUP_TRIAL=card`, el alta pública se comporta como en la SPEC 35."
- S3: Owner creation: `POST /api/platform/tenants` (401 without owner session or `X-Platform-Key`; 201 creates business + invitation mail `/n/<slug>/activar?token=…`; 409 when email already used the trial).
- S4: Invitation accept/resend: `POST /api/admin/invitation/accept`, `POST /api/platform/tenants/:id/invitation`, 7-day single-use token, 400 `El enlace no es válido o ya venció. Pide uno nuevo al administrador de BookingApp.`; trial Pro 21 days from acceptance; 404 public and no login before acceptance.
- S5: Front: "Agregar negocio", "Invitación pendiente (vence el <fecha>)", "Reenviar invitación", `/n/<slug>/activar`, `/registro` without plan choice nor Mercado Pago redirect, landing "21 días gratis, sin tarjeta".
- S6: `requiresCard` tenants unchanged; day 22 follows SPEC 32; all suites and `architecture.spec.ts` green.

## Tasks

- T1 [S2, S3, S4, S6] Back steps 1-4 + `.env.example` + docs — delegated (writer reason: parallel unit, disjoint repo from T2) — done (Back 561ad1d, bb91a5b)
- T2 [S5] Front step 5 + e2e — delegated (writer reason: parallel unit, disjoint repo from T1) — done (Front 8fea7ab, b999878, e98fb22)
- T3 [S1-S6] Independent verification (Risk items 2 auth/tokens, 3 default contract change) — delegated verifier — done (1 blocker fixed)
- T4 Commit, push, PRs — inline — done (Back PR #44, Front PR #68)

## Log

- L1 (2026-12-30): "/spec-impl 51-owner-adds-business-and-trial-without-card" then "Dale corrido no pares, revisa, comite, pushea y has los pr"
- L2: Branches created from updated master: Back a6a8c66, Front dee1774.
- L3: T1 done (partial only for missing helmet in node_modules); parent ran `npm ci`. tsc OK; jest 2825/2826 (bookings.validation.http.spec flaky, 30/30 isolated); test:int 355/355.
- L4: T2 done; vitest 1727 passed; build OK. e2e owner-adds-business + business-signup 11/11 after backend compiled. Contract cross-checked: create body {businessName, slug, adminName, email}, 201 {business, invitation, invitationSent}.
- L5: T3 verifier launched; full e2e running in background.
- L6: Verifier: S1-S6 pass except blocker (invited admin could log in via forgot/reset). One correction: invited admin created inactive, activated on accept; admin_invitations in SCOPED_COLLECTIONS. Recheck: owner-invitation int 22/22; jest 2831/2831; test:int 362/362; tsc OK. Full Front e2e 104/104.
- L7: RDD assess high (review_due). Consent granted; START refused `lens_context_budget_exceeded` (4011 lines). No review authority created. Delivery under ordinary policy: Back PR #44, Front PR #68.
