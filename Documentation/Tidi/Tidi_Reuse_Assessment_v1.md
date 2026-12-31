# TiDI - TeamHub reuse and remaining-work assessment

Date: 26 December 2026. Status: updated after Phase 1 delivery on the `tidi` branch. The December planning scores below are retained as the original baseline; the Phase 1 status section records what is now implemented. This remains a source-based assessment, not runtime acceptance or a fixed quote.

## Phase 1 implementation status

Six Phase 1 features are now implemented and merged on `tidi`:

| Phase 1 feature | Functional area | Current status on `tidi` |
|---|---|---|
| TiDI website | FR-15 | Implemented. Separate TiDI public site, brand presentation, marketing pages and `build:tidi` / independent website deployment path. Some visitor pages remain coming-soon where live programme, store or contact details are not yet published. |
| Registration, trialists and consent | FR-01, FR-02 | Implemented. Draft registration, trialist status and configurable expiry, promotion gated by registration/payment/waiver readiness, versioned club policies, guardian acceptance history and re-acceptance. |
| Club calendar | FR-08 | Implemented. Existing team events plus club-wide events and a club calendar for club managers. Trialists can see training and are blocked from matches and tournaments. |
| Squad numbers | FR-06 | Implemented. Available-number view, parent requests, staff reservation/approval/release, uniqueness per team and season, and allocation history. Kit orders snapshot the approved number used at purchase. |
| Admin dashboard and exports | FR-12 | Implemented. Club-scoped administration dashboard, work-queue totals, CSV exports and privileged export audit. Kit order totals, queues and supplier exports are included with FR-05. |
| Kit shop and orders | FR-05 | Implemented. Club catalogue, parent basket and checkout, verified payment settlement, order status, supplier CSV and retained order snapshots. |
| Membership packages and subscriptions | FR-03 | Implemented. Versioned packages and benefits, bolt-ons, child subscriptions, integer-pence payment schedules, entitlements, and pause/cancel/change lifecycle. Automatic provider collection remains under FR-04. |

These deliveries change the original planning picture: FR-01, FR-02, FR-03, FR-06, FR-08, FR-12 and FR-15 are no longer at the December baseline coverage. Remaining quoted work is concentrated in kit shop/orders (FR-05), payment-provider collection and reconciliation (FR-04), remaining communication templates (FR-09), residual multi-club restrictions (FR-13), release hardening (FR-14), and launch copy/inbox/checkout details on the public site.

## Companion documents

- Tidi Functional Specification_v1.docx: functional behaviour, implementation descriptions, acceptance checks and functional decisions.
- Tidi Cost Analysis_v1.docx: deliverable coverage and remaining-work estimates, pricing, operating costs, subscriptions and commercial decisions. These sections were moved out of the specification on 4 December 2026.

## Scope and scoring

The estimate covers the TiDI website and core membership operations only: FR-01 to FR-06, the basic parts of FR-08/09/12/13/14, and website work under FR-15. New sporting tools (FR-10/11), league integrations (FR-07), enhanced integrations, advanced communication and mobile work are excluded. Existing sporting functions remain reusable, but their expansion is not priced.

Each of 12 scoped function groups has five explicit checkpoints. Score 1 = code-backed functional implementation found, 0.5 = a limited/partial implementation, 0 = the required workflow was not found in the reviewed code. This is an equal-checkpoint coverage index, not a percentage of code, build hours saved, or production readiness. Shared accounts/payments used by a new module do not count as an implemented shop or number-allocation workflow. Negative findings mean not located in the reviewed repository, not proof about separate deployments.

December 2026 baseline result: **27/60 points = 45% existing functional coverage**, with **55% remaining or partial**. Both high-coverage features and new features still need integration and validation. Percentages are independent of effort estimates.

That baseline predates the six Phase 1 features now merged on `tidi`. Use the Phase 1 implementation status above for current coverage; do not treat the December checkpoint tables as a statement that those workflows are still missing.

## Confirmed launch and scale

Confirmed: **12 teams and 200 players** initially, with launch required **before the September 2027 season**. Use 31 August 2027 as the latest planning boundary; confirm the actual season/registration opening and exact go-live. Proposed milestones (not commitments): build ready by 30 June 2027, user acceptance during July, pilot/onboarding during August. Paying-player count, number of clubs and first-year growth remain to confirm.

At GBP 10/team/month, revenue is GBP 120/month, below the illustrative GBP 130 operating allowance. The proposed GBP 150 minimum leaves only GBP 20 before provider fees, build recovery and profit. It requires agreement and validation. With GBP 1,000 upfront and GBP 12,200 build recovery, that minimum gives approximately GBP 658.33/month over 24 months or GBP 488.89/month over 36 months, then GBP 150/month at this scale; provider fees and applicable taxes are separate and a final rounding adjustment applies.

Illustration only: if all 200 players pay GBP 30 once monthly on standard UK cards, GBP 6,000 collected incurs GBP 130 at 1.5% + GBP 0.20 per payment; Billing at 0.7%, if used, adds GBP 42. Payment amount, frequency, payer count and card mix are not confirmed. Sources remain the Stripe pages cited in the cost analysis document.

## Function summary and remaining AI-assisted person-hours

| Function | Coverage | New work | Adaptation | Feature validation | Total | Planning range |
|---|---:|---:|---:|---:|---:|---:|
| FR-01 Registration and trialists | 60% | 10 | 6 | 4 | 20 | 16-28 |
| FR-02 Consent and policies | 30% | 8 | 2 | 4 | 14 | 10-20 |
| FR-03 Packages and subscriptions | 40% | 12 | 6 | 4 | 22 | 16-32 |
| FR-04 Payments and financial management | 80% | 8 | 6 | 6 | 20 | 14-30 |
| FR-05 Kit shop and orders | 0% | 16 | 4 | 4 | 24 | 18-36 |
| FR-06 Squad-number allocation | 0% | 6 | 2 | 2 | 10 | 6-16 |
| FR-08 Basic events and participation | 80% | 0 | 2 | 4 | 6 | 4-10 |
| FR-09 Basic communication | 60% | 2 | 2 | 4 | 8 | 6-12 |
| FR-12 Core administration and exports | 50% | 4 | 4 | 2 | 10 | 8-16 |
| FR-13 Multi-club and brand configuration | 40% | 4 | 8 | 4 | 16 | 12-24 |
| FR-14 Permissions and release hardening | 60% | 0 | 16 | 8 | 24 | 18-36 |
| FR-15 TiDI responsive website | 40% | 8 | 6 | 4 | 18 | 12-28 |
| Function subtotal | | 78 | 64 | 50 | 192 | |
| Scope confirmation | | | | | 8 | 6-12 |
| Cross-feature acceptance, deployment and handover | | | | | 20 | 14-28 |
| **Total** | **45%** | | | | **220** | **160-328** |

These are AI-assisted developer/person-hours, including directing AI and checking the results; not unattended model runtime. Feature validation is costed once. Cross-feature acceptance covers interactions and release only. Central security fixes are in FR-14, core cross-club corrections in FR-13, recurring collection in FR-04, and basic calendar trial filtering in FR-08; do not charge these again inside every consuming feature.

## Estimate and price implications

At the proposed rate of GBP 50/hour, 220 hours gives GBP 11,000; a 20% allowance adds 44 hours / GBP 2,200, giving **GBP 13,200 provisional**. The underlying range is 160-328 hours before contingency, so the 20% allowance does not guarantee the upper bound is covered. The earlier 140-hour / GBP 8,400 estimate is superseded: the source review found material workflows and hardening not adequately allowed for. Validate a representative function and resolve open scope before a binding quote.

A same-scope conventional comparison is separately estimated at 374 hours, GBP 18,700 before allowance and GBP 22,440 with 20%. It is a planning comparator, not a market quote or measured AI saving. Both routes reuse TeamHub; neither pays to rebuild existing screens unchanged.

GBP 1,000 upfront leaves GBP 12,200 build recovery: approximately GBP 508.33/month over 24 months or GBP 338.89/month over 36 months, with a final rounding adjustment. Ongoing team subscription is additional. No finance uplift or tax is assumed.

## Detailed evidence and scored checkpoints

### FR-01 Registration and trialists - 60% at December baseline; implemented in Phase 1

December baseline existing: Accounts, detailed dependant forms, emergency/medical fields, team codes and shared guardians.

December baseline remaining: Add draft/completion state, trial membership, configurable expiry, coach promotion and payment/consent/waiver readiness. Cross-club access is costed under FR-13; event enforcement is shared with FR-08.

Phase 1 on `tidi`: draft registration, trial membership, club-configurable trial expiry, staff promotion, and readiness checks for form completion, required consent, payment schedule and waiver are now in `server/services/registrationService.ts`, `shared/registration-readiness.ts` and `migrations/0007_registration_trialists_consent.sql`. Residual same-club invitation checks remain under FR-13.

| Checkpoint | Score |
|---|---:|
| Accounts and multiple child records | 1 |
| Detailed player, medical and emergency forms | 1 |
| Shared guardian records | 1 |
| Draft registration and trial status/expiry | 0 |
| Promotion gated by registration/payment/waiver | 0 |

Evidence: `shared/schema.ts:123`, `shared/schema.ts:433`, `server/routes.ts:148`, `server/routes.ts:1130`, `client/src/components/modals/dependent-details-modal.tsx:105`.

Hours: 10 new + 6 adaptation + 4 validation = 20 AI-assisted hours; range 16-28. Conventional comparison: 36 hours.

### FR-02 Consent and policies - 30% at December baseline; implemented in Phase 1

December baseline existing: Photography, social-media and medical consent fields and form inputs. Form requires a response, but this is not a versioned policy system.

December baseline remaining: Build policy configuration, versions, guardian acceptance history, required/optional checks and reacceptance actions. Preserve the agreed one-guardian and existing-team-access rules.

Phase 1 on `tidi`: club policy configuration, version publishing, guardian/version/time acceptance history, required versus optional rules, and re-acceptance after a new version are now in `server/services/consentService.ts`, `shared/consent-rules.ts` and the `/policies` screens.

| Checkpoint | Score |
|---|---:|
| Basic consent responses stored on player | 1 |
| Configurable/versioned policies | 0 |
| Guardian/version/time acceptance history | 0 |
| Required versus optional registration rules | 0.5 |
| Reacceptance and retained prior responses | 0 |

Evidence: `shared/schema.ts:164`, `shared/schema.ts:454`, `client/src/components/modals/dependent-details-modal.tsx:396`.

Hours: 8 new + 2 adaptation + 4 validation = 14 AI-assisted hours; range 10-20. Conventional comparison: 28 hours.

### FR-03 Packages and subscriptions - 40% at December baseline; implemented in Phase 1

December baseline existing: Fee plans, schedules, full/instalment options, enrolments and management screens.

December baseline remaining: Add package/benefit definitions and comparison, bolt-ons, child-specific entitlements and agreed renewal/cancellation/change behaviour. Reuse existing fee generation; automatic collection is costed under FR-04.

Phase 1 on `tidi`: versioned packages, published offers, bolt-ons, child subscriptions, entitlement keys, integer-pence schedules, and pause/resume/cancel/change behaviour are now in `server/services/membershipPackageService.ts`, `shared/membership-package-rules.ts`, `client/src/pages/memberships.tsx` and `migrations/0011_membership_packages_subscriptions.sql`. Automatic card collection is still FR-04.

| Checkpoint | Score |
|---|---:|
| Configurable fee plans | 1 |
| Season enrolments and instalments | 1 |
| Tier/benefit comparison and selection | 0 |
| Bolt-ons and API entitlements | 0 |
| Package lifecycle and renewal/change rules | 0 |

Evidence: `shared/schema.ts:614`, `shared/schema.ts:663`, `server/services/clubFeeService.ts:55`, `client/src/pages/fees.tsx:405`.

Hours: 12 new + 6 adaptation + 4 validation = 22 AI-assisted hours; range 16-32. Conventional comparison: 40 hours.

### FR-04 Payments and financial management - 80%

Existing: Stripe/Connect setup, payment intents, signed-webhook processing, balance updates, receipts, refund services and reminders.

Remaining: Connect package/registration/kit purchases; implement or configure recurring collection and failed-payment handling; expose agreed waiver/adjustment behaviour; verify live configuration and reconciliation. A due-date schedule and saved-card setup are not proof of an automatic collection service.

| Checkpoint | Score |
|---|---:|
| Provider payment creation and settlement | 1 |
| Balances/history and provider receipts | 1 |
| Refund service and review routes | 1 |
| Fee reminders | 1 |
| Recurring automatic collection and failed-collection workflow | 0 |

Evidence: `server/payments/stripe-connect-service.ts:243`, `server/payments/stripe-webhooks.ts:30`, `server/payments/stripe-connect-service.ts:658`, `server/services/feeReminderService.ts:36`, `server/routes.ts:3306`.

Hours: 8 new + 6 adaptation + 6 validation = 20 AI-assisted hours; range 14-30. Conventional comparison: 32 hours.

### FR-05 Kit shop and orders - 0%

Existing: Generic fee/payment infrastructure and kit-request posts are reusable dependencies, but not a shop.

Remaining: Build basic catalogue, variants, personalisation, order records, payment linkage, status management and supplier export. No stock system or direct supplier integration is assumed.

| Checkpoint | Score |
|---|---:|
| Product catalogue | 0 |
| Sizes and personalisation | 0 |
| Checkout tied to order records | 0 |
| Order status/fulfilment | 0 |
| Consolidated supplier export | 0 |

Evidence: `shared/schema.ts:259`, `shared/schema.ts:531`, `shared/schema.ts:744`, `client/src/pages/posts.tsx`.

Hours: 16 new + 4 adaptation + 4 validation = 24 AI-assisted hours; range 18-36. Conventional comparison: 44 hours.

### FR-06 Squad-number allocation - 0% at December baseline; implemented in Phase 1

December baseline existing: Player/team records and generic permissions can be reused; no squad-number allocation model was found.

December baseline remaining: Build allocation records and uniqueness constraint, requests, approval/reservation UI and ordered-number history. Final uniqueness scope and release rules need agreement.

Phase 1 on `tidi`: available-number view, parent requests, staff reservation/approval/amend/release, uniqueness per team and season, and allocation history are now in `server/services/squadNumberService.ts`, `client/src/pages/squad-numbers.tsx` and `migrations/0009_squad_number_allocation.sql`. Linking a number to a kit order remains outstanding until FR-05 exists.

| Checkpoint | Score |
|---|---:|
| Available-number view | 0 |
| Parent number request | 0 |
| Staff reservation/approval | 0 |
| Database uniqueness for allocations | 0 |
| Kit-order link and number history | 0 |

Evidence: `shared/schema.ts:399`, `shared/schema.ts:433`, `server/routes.ts`.

Hours: 6 new + 2 adaptation + 2 validation = 10 AI-assisted hours; range 6-16. Conventional comparison: 20 hours.

### FR-08 Basic events and participation - 80% at December baseline; club calendar implemented in Phase 1

December baseline existing: Event screens, recurrence, arrival offsets, directions helpers, availability and attendance logic.

December baseline remaining: Apply trialist visibility and audit all event/direct-link paths. Fix legacy access gaps as part of the central hardening work, rather than rebuilding calendar screens. No new league feed, external calendar subscription or league table is assumed.

Phase 1 on `tidi`: club-wide events and a club calendar are now in `server/services/clubCalendarService.ts` and `migrations/0008_club_wide_events.sql`. Trialist match/tournament visibility is enforced in `shared/trialist-event-access.ts` and `server/services/eventVisibilityService.ts`. Legacy route hardening remains under FR-14.

| Checkpoint | Score |
|---|---:|
| Event/fixture create and update | 1 |
| Arrival times, venue and directions | 1 |
| Guardian/coach availability before start | 1 |
| Assigned-coach attendance | 1 |
| Trialist match visibility across endpoints | 0 |

Evidence: `shared/schema.ts:212`, `server/routes.ts:1490`, `server/routes.ts:1549`, `server/routes.ts:1726`, `server/routes.ts:1785`, `shared/map-directions.test.ts`.

Hours: 0 new + 2 adaptation + 4 validation = 6 AI-assisted hours; range 4-10. Conventional comparison: 10 hours.

### FR-09 Basic communication - 60%

Existing: Posts, email services, invitations, welcome emails and fee reminders.

Remaining: Add basic event/registration templates and triggers, trial-safe targeting and appropriate delivery/retry handling. Post ownership fixes are costed under FR-14. Push, surveys, individual chat and advanced notification preferences are future scope.

| Checkpoint | Score |
|---|---:|
| Club/team announcement posts | 1 |
| Email provider abstraction | 1 |
| Fee/invitation email workflows | 1 |
| Event and registration-change email workflow | 0 |
| Trial-safe recipient targeting | 0 |

Evidence: `server/routes.ts:2193`, `server/routes.ts:2402`, `server/services/teamInvitationService.ts`, `server/services/welcomeEmailService.ts`, `server/email/index.ts`, `server/services/feeReminderService.ts`.

Hours: 2 new + 2 adaptation + 4 validation = 8 AI-assisted hours; range 6-12. Conventional comparison: 14 hours.

### FR-12 Core administration and exports - 50% at December baseline; implemented in Phase 1

December baseline existing: Club-manager workflows, team/player screens, fee overview and a financial CSV export.

December baseline remaining: Add a consolidated core action view and export adjustments, connect new registration/consent/kit/number records and record privileged actions. Individual feature administration remains in its own estimate.

Phase 1 on `tidi`: the `/administration` dashboard, scoped filters, registration/consent/squad-number/calendar/fee totals, CSV exports and `admin_export_audits` are now in `server/services/adminDashboardService.ts`, `client/src/pages/administration.tsx` and `migrations/0010_admin_dashboard_exports.sql`. Kit/order queues remain outstanding with FR-05.

| Checkpoint | Score |
|---|---:|
| Team/player administration | 1 |
| Club finance overview | 1 |
| Required scoped operational exports | 0.5 |
| Registration/consent/order work queues | 0 |
| Privileged change/export audit | 0 |

Evidence: `server/services/clubManagerService.ts`, `server/services/clubFeeService.ts:214`, `server/routes.ts:3409`, `client/src/pages/club.tsx`, `client/src/pages/fees.tsx:405`.

Hours: 4 new + 4 adaptation + 2 validation = 10 AI-assisted hours; range 8-16. Conventional comparison: 18 hours.

### FR-13 Multi-club and brand configuration - 40%

Existing: Club memberships, active-club endpoint/hook and club-manager approval flow.

Remaining: Remove explicit same-club restrictions through an authorised membership design, update dependant/team/header context, add initial brand configuration and test two-club journeys. This is functional work, not only a branding change.

| Checkpoint | Score |
|---|---:|
| Club membership relationships | 1 |
| Active-club selection infrastructure | 1 |
| Children and guardians can join different clubs | 0 |
| TiDI brand/programme configuration | 0 |
| Consistent context across screens/caches | 0 |

Evidence: `shared/schema.ts:362`, `server/routes.ts:163`, `server/routes.ts:1261`, `server/storage.ts:216`, `client/src/hooks/use-auth.ts:60`, `client/src/pages/dependents.tsx:31`, `client/src/components/layout/header.tsx:12`.

Hours: 4 new + 8 adaptation + 4 validation = 16 AI-assisted hours; range 12-24. Conventional comparison: 28 hours.

### FR-14 Permissions and release hardening - 60%

Existing: Dual-session helper, limited role selection, scoped checks on some routes, browser protection middleware and logout cache clearing.

Remaining: Unify access checks across reused routes, add narrow response fields and validation, correct post/team/event ownership gaps, review request protection/logging and make production mock guards robust. Test the agreed launch roles; wider future staff-role design is excluded.

| Checkpoint | Score |
|---|---:|
| Existing session authentication | 1 |
| Ordinary role selection limits | 1 |
| Uniform resource/action authorisation | 0.5 |
| Narrow sensitive-field responses | 0 |
| Production guards, safe logging and session/request protections | 0.5 |

Evidence: `server/routes.ts:79`, `server/routes.ts:83`, `server/routes.ts:1018`, `server/routes.ts:1340`, `server/routes.ts:2402`, `server/index.ts:99`, `server/index.ts:132`, `server/paymentEnvironment.ts:9`, `client/src/hooks/use-auth.ts:68`.

Hours: 0 new + 16 adaptation + 8 validation = 24 AI-assisted hours; range 18-36. Conventional comparison: 32 hours.

### FR-15 TiDI responsive website - 40% at December baseline; implemented in Phase 1

December baseline existing: React/Vite application, shared UI components, routing and TeamHub landing page.

December baseline remaining: Create the agreed small TiDI public site, adapt branding/navigation, wire in completed core journeys and configure TiDI deployment. Website integration/accessibility checks are included; feature-specific screens belong in their own estimates. Client supplies approved copy and brand assets.

Phase 1 on `tidi`: the TiDI public site, brand flag, marketing pages, signed-in TiDI routing and independent website build/deploy path are now in `client/src/brand/tidi/`, `Documentation/Tidi/TiDI_Website.md` and `Documentation/Tidi/Independent_Deployments.md`. Remaining public-site work is launch hygiene: visitor-facing copy for unfinished programme/store/contact pages, a contact inbox, store checkout, and production domain cutover. TiDI is desktop-first for this launch; new mobile work stays outside the quoted scope.

| Checkpoint | Score |
|---|---:|
| Reusable app shell and signed-in screens | 1 |
| Responsive component foundations | 1 |
| TiDI public pages/content | 0 |
| TiDI navigation and brand presentation | 0 |
| TiDI deployment/domain setup | 0 |

Evidence: `client/src/App.tsx`, `client/src/pages/landing.tsx`, `client/src/components/layout/header.tsx`, `client/src/components/ui`, `server/index.ts:44`.

Hours: 8 new + 6 adaptation + 4 validation = 18 AI-assisted hours; range 12-28. Conventional comparison: 32 hours.

## Material findings affecting the estimate

December 2026 findings, retained for history:

- Multi-club parents are not currently complete: server/routes.ts explicitly rejects adding a dependant or guardian across different clubs; some client screens use a single clubId.
- Basic consent fields exist, but versioned policy wording, guardian acceptance audit and reacceptance records were not located.
- No trialist status, configurable expiry, promotion gate or registration-specific payment waiver was located.
- Kit-request posts and kit fee categories are not a product catalogue, order or fulfilment system; no squad-number model was located.
- Fee schedules and saved-card setup exist, but an application-level recurring automatic collection/subscription lifecycle was not located; confirm the actual configured provider setup.
- Some reused event/team/post routes lack local resource checks; middleware inspection did not establish blanket authentication/authorisation. Broader admin scope, sensitive response bodies, full-response logging, request-protection exemptions and production mock guards need review. This is a static finding, not a live exploit test.

Current findings after Phase 1 on `tidi`:

- Registration, trialists, versioned consent, club calendar, squad numbers, administration exports and membership packages/subscriptions are implemented. The December “not located” findings for those workflows are superseded.
- Membership packages now store a subscription lifecycle and integer-pence schedules. Automatic provider collection, failed-collection handling and live reconciliation remain FR-04 work.
- Squad-number allocation exists, including uniqueness and history. A kit shop, orders and number-to-order linkage are still absent (FR-05).
- Residual same-club checks remain on some invitation, guardian and fee paths. Membership packages can already attach two children under one parent to different clubs; broader multi-club parent journeys are still FR-13.
- Mock payments must stay limited to explicit development/test mode and must not render in production builds.
- Public TiDI pages should show visitor-facing copy only. Contact delivery, store checkout and some programme details remain unpublished.

## Verification and limitations

Read schema, relevant web forms/screens, API handlers, storage, payment/webhook services, fee/email services and server middleware. Searched relevant code for trial/promotion, policy versions, entitlements, catalogue/order/number allocation and recurring collection. Historical documents were used as context, with current code taking precedence.

Attempted checks:

- `npm.cmd run check` - could not run: local `tsc` executable unavailable.
- `npm.cmd run test:payments` - could not run: local `tsx` executable unavailable.
- `npm.cmd run build` - could not run: local `vite` executable unavailable.

The initial `npm` invocations were blocked by PowerShell script execution policy; reruns used npm.cmd. No dependencies were installed, database changed, real payment made or application source edited. Mobile lint/tests were not run because new mobile work is outside the quoted scope and mobile implementation was not changed. No production configuration, app walkthrough, end-to-end acceptance, live payment-provider integration or exhaustive security audit was performed. Deployment readiness remains unverified.

The 26 December 2026 update is based on the Phase 1 code and migrations now merged on `tidi`, plus the public-site hygiene work that removes internal TODO notes from visitor pages. It does not replace user-acceptance testing, live payment-provider checks or a production security review.
