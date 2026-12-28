---
name: Club payment model
description: Product and privacy decisions for TeamHub fees, Stripe Connect, commissions, and payment consent.
---

Use the simplest direct-charge Connect model: clubs bear Stripe processing costs, and TeamHub receives only its configurable application-fee commission, which can be set to 0%. The user may lower TeamHub's commission where appropriate, but lowering it does not change who pays Stripe's processing fees. Stripe Connect manages club payout recipients and their bank details; TeamHub must not store raw bank details. Saved payment methods require explicit opt-in, and future instalments must not be charged automatically unless the user asks for that separately. Simulated payments are restricted to development/test environments; real test/live mode is selected through server configuration. The user confirmed the Apple Pay Merchant ID `merchant.com.joehodgson0.teamhub`.

**Why:** The user wants club funds to go directly through the club's Stripe account, with TeamHub receiving only its own fee, to keep the flow simple and avoid holding club funds. This is a product preference, not a legal conclusion about FCA status. It also preserves the user's privacy boundary, payment-consent requirements, and selected Apple Pay identifier.

**How to apply:** Use direct charges and configure Stripe fee responsibility to match the club-paid processing-cost model. Preserve these constraints in payment screens, refunds, Connect onboarding, commission settings, and future billing work. Do not claim the flow avoids FCA regulation; legal status depends on the actual arrangement and needs qualified review. Do not enable live charges or off-session collection by default. Configure the confirmed Merchant ID in Expo and runtime payment settings before creating the next iOS build.
