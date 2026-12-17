# Mobile dependency security review

Reviewed November 10, 2026 with `npm audit --omit=dev`.

## Expo SDK upgrade

- Upgraded Expo to `~58.0.23` and Expo Router to `~58.0.30`, then aligned the SDK-managed native, web, and development packages.
- The workspace now uses Node.js 22, which satisfies Expo SDK 58's minimum Node.js version.
- `npx expo install --check` reports that dependencies are up to date.
- Android, iOS, and web exports all pass. The SDK 54 Router/query-string advisory chain is no longer reported.
- The previous `image-size` high advisory is also absent from the current audit after the SDK-aligned Metro update.

## Current production audit

`npm audit --omit=dev` reports **0 critical, 0 high, 8 moderate, and 0 low findings**.

Remaining moderate findings:

- `@expo/cli`, `@expo/fingerprint`, and `expo`: advisories in their `glob`/`minimatch` dependency chain. npm suggests Expo `53.0.11`, which would downgrade the SDK and is not a compatible fix for this SDK 58 app.
- `babel-plugin-module-resolver`, `glob`, and `minimatch`: glob cancellation and minimatch denial-of-service advisories. npm's suggested module-resolver version is a major downgrade to `5.0.0`; assess an SDK-compatible update separately.
- `@expo/ngrok` and `uuid`: a moderate UUID buffer-bounds advisory; npm reports no available fix.

The remaining moderate items are documented, not treated as resolved. Re-run the production audit after future Expo or Metro updates.
