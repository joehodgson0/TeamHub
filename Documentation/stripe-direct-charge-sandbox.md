# TeamHub Stripe direct-charge sandbox

TeamHub uses Stripe Connect direct charges for new fee payments. The charge and
Customer exist on the club's connected Stripe account. Stripe collects its processing
fee from that account; TeamHub receives only the configured application fee.

Legacy destination-charge accounts and payments remain separate. Existing Stripe
payment records keep their destination-charge type so refunds continue through the
platform account. Clubs must complete a new Connect onboarding for direct charges.

## Required development configuration

- Set `PAYMENT_MODE=test` only in the development environment.
- Keep the Stripe connector configured with test-mode credentials.
- Create a Stripe Connect webhook in test mode that listens to connected accounts and
  posts to `/api/webhooks/stripe/connect`.
- Subscribe the webhook to:
  - `payment_intent.succeeded`
  - `payment_intent.payment_failed`
  - `payment_intent.canceled`
  - `charge.refunded`
  - `refund.updated`
  - `account.updated`
  - `account.application.deauthorized`
- Store that endpoint's signing secret in Replit Secrets as
  `STRIPE_CONNECT_WEBHOOK_SECRET_TEST` in the development environment. Never put the
  signing secret in source control or client configuration.
- Apply the additive schema update with `npm run db:push`, or apply
  `migrations/0012_stripe_direct_charges.sql` after the earlier numbered SQL files,
  against development before running checkout tests. On `tidi`, this Stripe migration
  is `0012` because `0007` through `0011` already cover registration, calendar, squad
  numbers, administration, and membership packages.

Stripe's dashboard must allow the platform to create Express connected accounts with
Stripe-owned pricing and Stripe-managed negative-balance liability. TeamHub does not
accept Stripe's dashboard acknowledgements on the user's behalf.

## End-to-end sandbox check

1. Use the development API and a custom iOS or Android development/preview build.
   Expo Go does not include TeamHub's native Stripe SDK.
2. As a club manager, start the Stripe setup from the club fees page and complete the
   new test-mode connected-account onboarding.
3. Confirm the account status shows payouts ready.
4. As a parent with an assigned fee, pay using Stripe test payment details only.
5. Confirm the fee is marked paid, the connected-account payment has a TeamHub
   application fee, and Stripe records its processing fee against the club account.
6. If needed, issue a partial and then full test refund; confirm the fee balance and
   application-fee refund reconcile correctly.

Test-mode payments do not move real money. Do not use live credentials, live cards,
or a production webhook for this test.
