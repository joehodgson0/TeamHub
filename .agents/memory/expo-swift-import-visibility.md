---
name: Expo Swift import visibility
description: Resolve Swift compiler errors when Expo modules use conflicting implicit import access levels.
---

If Xcode reports an ambiguous implicit access level for `Expo` in TeamHub's app delegate, explicitly import Expo at the access level required by the app delegate's public API.

**Why:** The generated Expo modules provider can import Expo internally while the public app delegate exposes Expo types, making Swift's inferred import access level ambiguous.

**How to apply:** For this specific error at the app delegate import, use `public import Expo` and rebuild with EAS; do not change framework linkage to address it.
