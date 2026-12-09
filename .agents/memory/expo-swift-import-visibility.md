---
name: Expo Swift import visibility
description: Resolve Swift compiler errors when Expo modules use conflicting implicit import access levels.
---

Keep TeamHub's committed iOS native project aligned with its installed Expo SDK. Expo SDK 58's app delegate uses `internal import Expo`, conforms to `ExpoReactNativeFactoryProvider`, and starts the app through a scene delegate; the older `bindReactNativeFactory` API is gone.

**Why:** The iOS directory is checked in, so Expo does not automatically regenerate app-delegate and scene-lifecycle code when the SDK changes. Blindly making the import `public` may suppress one compiler error while leaving the obsolete factory call or startup lifecycle broken.

**How to apply:** Generate a temporary prebuild for the installed SDK and compare its AppDelegate, SceneDelegate, Info.plist, entitlements, and Xcode project entries. Preserve app-specific version, privacy, merchant, and Stripe settings when syncing.
