---
name: EAS release version sources
description: Separate store-facing app versions from platform-specific build numbers in Expo projects.
---

EAS remote versioning manages the developer-facing iOS build number and Android version code; it does not set the store-facing version string. In existing native projects, native project settings can take precedence over `app.json`, so keep `MARKETING_VERSION`/`versionName` and Expo `version` aligned.

**Why:** TeamHub’s Android builds reflected 1.0.9 while its iOS build still reported 1.0.7, despite the shared Expo config being newer.

**How to apply:** Inspect both platforms’ actual build records. For each release, align the app config and native project’s marketing/versionName settings; let remote EAS versioning increment build numbers when enabled.
