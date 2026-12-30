# TiDI membership payments (FR-04 Phase 1)

Parents pay the first instalment of a confirmed membership package, including
start-day bolt-on charges, by card on the club's Stripe Connect account. Later
instalments can be collected only after the parent saves a card and gives
explicit consent.

## Defaults chosen in this delivery

- The first instalment is every schedule item due on the membership start day:
  the initial fee if present, the first recurring charge, and any bolt-on
  charges due that day.
- Registration "initial payment" is satisfied only when those start-day items
  are fully paid, or when staff record a waiver. A confirmed schedule alone is
  not enough.
- Missed or failed payments do not change subscription status or entitlements.
  Staff see failures on `/administration`.
- Entitlement gates are club-configurable JSON on `clubs.membership_entitlement_gates`.
  If a feature is not listed, access is unchanged. This delivery gates
  `squad_numbers` when the club maps that feature to a purchased key.
- Reminder emails start 7 days before the due date and repeat at most every 7 days.
- Mock membership payments stay development/test only.

## Stripe sandbox configuration the owner must complete

Do not create or delete webhook endpoints from this repository. In the Stripe
Dashboard, test mode:

1. Keep Connect direct-charge onboarding for the club, as in
   `Documentation/stripe-direct-charge-sandbox.md`.
2. Use a Connect webhook that listens to connected accounts and posts to
   `/api/webhooks/stripe/connect`.
3. Subscribe that endpoint to:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `payment_intent.canceled`
   - `charge.refunded`
   - `refund.updated`
   - `account.updated`
   - `account.application.deauthorized`
   - `setup_intent.succeeded` if saved-card setup is confirmed from Stripe
     rather than the in-app confirm route
4. Store the endpoint signing secret as `STRIPE_CONNECT_WEBHOOK_SECRET_TEST`.
5. Set `PAYMENT_MODE=test` and test-mode Stripe keys. Never use live cards or
   live secrets for this journey.
6. Apply `migrations/0013_membership_payments.sql` after `0012`.

TeamHub does not store card numbers. Application fees use `clubs.platform_fee_bps`.
Refunds continue to return the commission share through the existing refund rules.

## Collecting due instalments

Club managers can run `POST /api/memberships/collect-due` with `{ "clubId": "..." }`.
The same collection can be scheduled by calling that endpoint. A saved card is
charged only when `membership_saved_payment_methods.consent_granted` is true and
a payment method is stored.
