---
name: teamhub-feature-delivery
description: Refine a TeamHub feature brief into testable changes, or carry an agreed feature through implementation and handoff across the API, web and mobile.
---

# TeamHub feature delivery

## Shape the change

Locate the nearest product scenario in [Documentation](../../Documentation/) and follow the current journey through its screen, API handler and storage. Identify who takes the action, which record they may act on, and who can observe the result. For example, when changing guardian access, check the [shared dependant rules](../../Documentation/SharedDependantsFeature.md) before assuming each child has a single parent.

Use the brief or existing issue to capture decisions that affect the outcome. Resolve factual questions from the repository first. If two plausible product rules remain, describe a concrete case where they give different results and ask whoever owns that decision. For planning requests, return the proposed scope, open decisions and checks.

## Deliver an agreed change

Choose the smallest end-to-end journey that gives the user a usable outcome. Identify the affected clients, the server rule they share, and a way to observe it. For an integration, trace who produces the event, how it is verified, what becomes durable, who retries a failure, and what the user sees while the result is pending.

Start a behavior change with a focused example that fails for the expected reason where practical. Exercise the changed path through its normal entry point. For a client mutation, check the pending state, a recoverable failure and the value after a fresh fetch where relevant.

When an API or schema changes, consider an installed mobile client still using the previous contract. Record any required deployment order, how to verify existing records after migration, and a recovery path that preserves completed writes. At handoff, give the evidence for each outcome and identify any step that still needs verification in the target environment.
