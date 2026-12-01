---
name: EAS preview API domains
description: Keep EAS preview and development builds connected to the current Replit development server.
---

Before creating an EAS development or preview build, compare the profile's `EXPO_PUBLIC_API_URL` with the current Replit development domain. The mobile API URL is embedded at build time, so an older installed build keeps calling its old host.

**Why:** The Replit development domain changed while Stripe test mode was healthy, making a stale mobile API target look like a Stripe account restriction.

**How to apply:** Check `$REPLIT_DEV_DOMAIN`, update both EAS development and preview profile URLs if they differ, then build a fresh client. A server-side domain change alone does not update an installed app.
