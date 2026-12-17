---
name: precise-concrete-tests
description: Write or review behavior-focused tests when a TeamHub regression needs a concrete fixture and assertions that distinguish correct outcomes from plausible bugs.
---

# Precise, concrete tests

1. Name the behavior in TeamHub terms. Pick the lowest test surface that can actually observe it. A route test can verify the fields sent to a parent. A component test can verify what happens after that parent taps Save.
2. Build a small synthetic fixture where the wrong behavior would be visible. To test team scoping, give a coach access to one team and put a second team in the same club. A fixture with just the coach's team cannot expose a club-wide query.
3. Assert the promised result. For a scoped list, compare the returned IDs with the exact allowed set. Compare order only when the API promises one. For a rejected write, check the response and read the affected record again to verify its original value.
4. Challenge the test with one plausible mistake. Would a duplicate credit still pass a check for a positive balance? Use exact pence before and after the replay. Would a private field set to null pass a truthiness check? When the contract omits the field, assert that the key is absent.

For a regression, run the example against the faulty behavior where practical, then against the fix. Keep fixture setup and expected values readable enough that a reviewer can tell why the original defect fails the test.
