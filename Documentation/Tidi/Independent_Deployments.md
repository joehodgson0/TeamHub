# Independent TeamHub and TiDI deployments

TeamHub and TiDI can run as separate websites while using one TeamHub API and
one database. Replit publishes one deployment per project, so create three
Replit projects from the same repository branch:

1. **API project** — Express routes, authentication, database, payments, and
   background jobs. It does not serve a website.
2. **TeamHub website project** — TeamHub assets plus a small server that
   forwards same-origin `/api` requests to the API project.
3. **TiDI website project** — TiDI assets plus the same kind of `/api` proxy.

Keep the existing full-stack Replit project unchanged until the replacement
deployments have been verified. Publishing from it still updates its current
TeamHub production deployment.

## Project deployment commands

Configure each Replit project's Autoscale build and run commands in its
Publishing settings.

| Project | Build command | Run command |
| --- | --- | --- |
| API | `npm run build:api` | `npm run start:api` |
| TeamHub website | `npm run build:website:teamhub` | `npm run start:website:teamhub` |
| TiDI website | `npm run build:website:tidi` | `npm run start:website:tidi` |

The website processes serve the built files and proxy every `/api` request to
the shared API. They do not run the database, Stripe client, or background
services. The API build skips static website serving.

## Environment configuration

### API project

Use the existing API secrets and database for `DATABASE_URL`, `SESSION_SECRET`,
Replit Auth, Stripe, and email delivery. Add:

- `API_PUBLIC_URL` — the HTTPS origin of this API deployment.
- `AUTH_WEBSITE_ORIGINS` — comma-separated exact origins for both websites,
  such as `https://teamhubuk.net,https://www.teamhubuk.net,https://tidisportsacademy.co.uk,https://www.tidisportsacademy.co.uk`.
- `CORS_EXTRA_ORIGINS` — add any Replit preview or custom origins not already
  allowed in `shared/brand.ts`.

Keep `SESSION_CROSS_SITE` unset or `false`. The API stores the normal
`SameSite=Lax` session cookie. When a user chooses Replit sign-in from a
website, the browser briefly visits the API origin for OIDC and then transfers
the session to the requesting website with a two-minute, encrypted, one-use
handoff. This avoids relying on third-party cookies.

### Website projects

Set `API_ORIGIN` to the API project's HTTPS origin. Do not set
`VITE_API_ORIGIN`; browser requests should remain same-origin and go through the
website proxy. The checked-in `.env.teamhub` and `.env.tidi` files set only
public brand flags and contain no credentials.

The website projects do not need `DATABASE_URL`, `SESSION_SECRET`, Stripe
secrets, or email credentials.

Browser-triggered password resets, welcome emails, team invitations, trial
invitations, and Stripe onboarding links use the requesting website's verified
origin. Background fee reminders still use the API's `APP_URL` default, so
configure that default for the website you want those reminders to open.

## Domains and cutover

1. Publish the API project and verify `/healthz` returns `{"healthy":true,"role":"api"}`.
2. Publish both website projects using their own Replit URLs and test navigation,
   email/password sign-in, Replit sign-in, sign-out, and protected API requests.
3. Add each website's final domains to `AUTH_WEBSITE_ORIGINS` and
   `CORS_EXTRA_ORIGINS`, then republish the API if those settings changed.
4. Attach `teamhubuk.net` and `www.teamhubuk.net` to the TeamHub website project,
   and TiDI's domains to the TiDI website project.

Only the API project should receive database and payment-provider secrets. Keep
the API's `EXPO_PUBLIC_API_URL` pointed at the same API origin for existing
mobile builds. If the API origin changes, mobile binaries need a new build
because they contain that URL.

## Local verification

The existing `npm run dev` remains the combined API + TeamHub development app.
For a standalone website, build the matching brand, set `SITE_BRAND` and
`API_ORIGIN`, and run the corresponding `start:website:*` command.
