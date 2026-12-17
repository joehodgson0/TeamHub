---
name: EAS release version sources
description: Separate store-facing app versions from platform-specific build numbers in Expo projects.
---

EAS remote versioning manages the developer-facing iOS build number and Android version code; it does not set the store-facing version string. In existing native projects, a literal `CFBundleShortVersionString` in `Info.plist` can override Expo `version` and Xcode's `MARKETING_VERSION`.

**Why:** TeamHub’s Android builds reflected 1.0.9 while its iOS build still reported 1.0.7 because the iOS plist still contained the older literal version.

**How to apply:** Inspect both platforms’ actual build records. Align the Expo config, native version strings, and Xcode settings; let remote EAS versioning increment build numbers when enabled.
