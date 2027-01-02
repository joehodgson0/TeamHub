# TeamHub mobile push setup

Push notifications use Expo's push service. The API stores device tokens and
sends through `expo-server-sdk`. Nothing in this list belongs in git.

Until these steps are done, message delivery still writes inbox rows. Queued
push rows stay `queued` and the server logs that Expo push is not configured.
The rest of TeamHub keeps working.

## 1. Confirm the EAS project ID

The TeamHub Expo app already has an EAS project ID in `mobile/app.json`:

```json
"extra": {
  "eas": {
    "projectId": "ed10bc6f-85ab-46fc-a604-5e10a809e5e6"
  }
}
```

If you recreate the Expo project, replace that value with the new project ID
from [expo.dev](https://expo.dev) → the TeamHub project → Project settings.
The mobile app reads this ID when it asks Expo for a push token. Do not put
server secrets in `app.json` or Expo `extra`; those values ship in the client.

## 2. Apply the database migration

On the API database, apply `migrations/0019_device_push_tokens.sql` after
`0018_merge_posts_into_messages.sql`, or run `npm run db:push` against that
database. Do not run `db:push` against production without an explicit
deployment decision.

The migration adds:

- `device_push_tokens` — one Expo token per user and device
- `user_notification_preferences` — `mute_general` defaults to `false`
- `push_tickets` — Expo ticket IDs used to drop invalid tokens

## 3. iOS: APNs key through EAS credentials

1. Join the Apple Developer Program and open the TeamHub iOS app
   (`com.joehodgson0.teamhub`).
2. In the Apple Developer account, create an APNs Auth Key (`.p8`) with
   Apple Push Notifications enabled. Download the key once and store it
   outside the repository.
3. From `mobile/`, run `eas credentials` (or `eas credentials -p ios`).
4. Choose the production or development profile you are building.
5. Upload the APNs key, Key ID, and Apple Team ID through EAS. EAS stores
   the key; do not commit the `.p8` file.

Push notifications do not work in the iOS Simulator. Use a physical device
or a development/production build.

## 4. Android: FCM server key or Google service account

1. Create or open the Firebase project for `com.joehodgson0.teamhub`.
2. Add an Android app with that package name and download
   `google-services.json`. Keep that file out of git unless it contains
   only public client identifiers and your process already treats it as
   non-secret. Prefer EAS credentials over committing it.
3. In Firebase → Project settings → Service accounts, generate a new
   private key (Google service account JSON). This is the recommended
   FCM V1 credential.
4. From `mobile/`, run `eas credentials -p android` and upload the Google
   service account key so Expo can deliver to FCM.
5. Older projects may still use an FCM server key. Prefer the service
   account. Never commit either secret.

## 5. Server environment variables

Set these on the TeamHub API host. Use placeholders in any checked-in
example file.

| Variable | Required | Purpose |
|---|---|---|
| `EXPO_ACCESS_TOKEN` | Recommended | Expo access token from expo.dev → Access tokens. Lets the API send pushes and read receipts. |
| `EXPO_PUSH_ENABLED` | Optional | Set to `true` to attempt delivery even without an access token. Leave unset to fail closed when the token is missing. |

If neither value is set, `deliverPushForMessage` returns without calling
Expo and leaves `club_message_deliveries` rows with `channel = 'push'` in
`queued`. Inbox and email delivery continue.

Create the access token in the Expo account that owns the EAS project.
Store it only as a server environment variable.

## 6. Build and install the app

Push tokens require a native build. Expo Go can be used for early checks
only when the project ID and credentials match.

```sh
cd mobile
eas build --platform ios --profile production
eas build --platform android --profile production
```

After install, sign in. TeamHub asks for notification permission after
login, not on first launch. The device then registers
`POST /api/push/tokens`. Settings → Notifications can mute general
messages and retry registration.

## 7. What the API sends

The messaging service already queues a `push` delivery for each recipient.
The push worker sends:

- urgent messages, attendance requests, and reminders to every recipient
  with a registered device
- general and post-like messages only when `mute_general` is false

Tapping a notification opens the message, the parent's availability
response, or the coach attendance screen, depending on the message kind
and the signed-in roles.

## 8. Verify

1. Sign in on a physical device and allow notifications.
2. Confirm a row exists in `device_push_tokens` for that user and device.
3. Send an urgent club message. The device should receive it.
4. Mute general messages, send a general message, and confirm no push
   arrives while the inbox still shows the message.
5. Sign out and confirm the token is removed for that device.

If a receipt reports `DeviceNotRegistered`, the API deletes that token.
