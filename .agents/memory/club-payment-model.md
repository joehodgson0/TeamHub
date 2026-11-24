---
name: Club payment model
description: Product and privacy decisions for TeamHub fees, Stripe Connect, commissions, and payment consent.
---

TeamHub absorbs Stripe processing costs. Each club's platform commission is controlled by an admin and can be set to 0%. Stripe Connect manages club payout recipients and their bank details; TeamHub must not store raw bank details. Saved payment methods require an explicit opt-in, and future instalments must not be charged automatically unless the user asks for that separately. Simulated payments are restricted to development/test environments; real test/live mode is selected through server configuration.

**Why:** These are the user's stated business model, privacy boundary, and payment-consent requirements.

**How to apply:** Preserve these constraints in payment screens, refund flows, Connect onboarding, commission settings, and any future billing work. Do not enable live charges or off-session collection by default.
