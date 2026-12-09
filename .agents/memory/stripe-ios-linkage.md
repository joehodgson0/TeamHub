---
name: Stripe iOS framework linkage
description: Stripe React Native's Swift Package integration requires dynamic iOS frameworks.
---

Stripe React Native 0.82 resolves Stripe through Swift Package Manager by default and requires dynamic iOS frameworks. If an Expo app needs to keep static linkage, its current SDK supports a temporary CocoaPods fallback.

**Why:** Stripe's pod install rejects static linkage when using its Swift Package integration. Switching all Expo pods to dynamic linkage can also trigger Swift import-visibility conflicts in the generated app provider.

**How to apply:** For Stripe 0.82 pod-install failures in an Expo app using static pods, set `$StripeDisableSPM = true` at the top of the Podfile. Treat this as a temporary compatibility choice because later Stripe SDK versions may remove the CocoaPods fallback.
