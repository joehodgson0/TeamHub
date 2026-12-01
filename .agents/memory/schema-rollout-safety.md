---
name: Drizzle schema rollout safety
description: Prevent runtime query failures when code and database schema are deployed at different times.
---

When a Drizzle model gains a column before the matching database migration is applied, queries that select the model can fail because the generated SQL references the missing column. For changes that must remain usable before migration approval, keep new state in a separate related table or coordinate the schema change before deploying model reads.

**Why:** A new player column caused the existing fee-reminder sweep to fail against the still-old database schema.

**How to apply:** Before adding a column to a frequently queried table, confirm the development schema rollout timing. If migration cannot run yet, store feature-specific state separately and add it to the API response only where needed.
