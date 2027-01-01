# TiDI website

TiDI Sports Academy is a separate branded website built from the same React client as TeamHub. It talks to the existing TeamHub API. Business rules, memberships and private records stay on the server.

## Run it locally

Start the API (and the TeamHub site) in one terminal:

```sh
npm run dev
```

Start the TiDI site in another:

```sh
npm run dev:tidi
```

Open http://localhost:5174. The TiDI dev server proxies `/api` to the API on port 5000 (or `PORT` from the environment). Sign-in uses the same session cookie as TeamHub because the browser only talks to port 5174.

Build a deployable TiDI site:

```sh
npm run build:tidi
```

Output is `dist/tidi`. The TeamHub build is unchanged: `npm run build` still writes `dist/public`.

## Independent production deployment

For the production setup, use the deployment steps in
[Independent TeamHub and TiDI deployments](./Independent_Deployments.md).
Both websites run a small same-origin API proxy and forward requests to one
shared API deployment. This keeps browser session cookies first-party; do not
set `SESSION_CROSS_SITE=true`.

`GET /api/public/brand` returns a public presentation profile from the caller’s
Origin or Host. It does not read club data. A `clubId` query value is ignored,
and a brand header cannot grant access to another club.

## Squad numbers (FR-06)

Signed-in parents, coaches and club managers use `/squad-numbers` on both the
TeamHub and TiDI websites. Parents can see available numbers for their child’s
team and request one. Assigned coaches and club managers can reserve, approve,
amend, release and carry numbers over. Numbers are unique per team and season.
Apply `migrations/0009_squad_number_allocation.sql` with the other checked-in
SQL migrations, or `npm run db:push` on a local database.

## Targeted communications (FR-09)

Signed-in members use `/messages` on both the TeamHub and TiDI websites.
This is the single place for club notices, team updates, match reports, kit
and event notes, urgent alerts, reminders and attendance requests. `/posts`
redirects to `/messages`. Club managers, admins and secretaries can send to
the club, selected teams, specific children or families holding a membership
package. Welfare officers can message the club, teams or children. Finance
staff can message families on a membership package. Coaches can message every
team they are assigned to, and children in those teams. Send rights come from
`shared/staff-permissions.ts`. Email copies are optional per message, so a
match report stays in the inbox unless the sender ticks the email box. The
inbox also has a team and club feed so updates still read as a timeline.
Messages stay one-way. Older mobile builds can still read `/api/posts`, which
now returns messages in the old post shape. Apply
`migrations/0014_targeted_club_communications.sql`,
`migrations/0017_simplify_staff_roles.sql` and
`migrations/0018_merge_posts_into_messages.sql` (or `npm run db:push`)
before using the inbox. The `posts` table remains as a read-only legacy copy.
Push sending stays out of scope until mobile apps are enabled.

## Brand flag

`VITE_BRAND=tidi` (set by `.env.tidi` when Vite runs with `--mode tidi`)
switches the public pages, colours and product name. The TeamHub build uses
`.env.teamhub`; the regular full-stack build remains unchanged.

## Public features guide

The TiDI website publishes a public features guide at `/features`. Anyone can
open it without signing in. The page describes the club-platform tools that
are already built, with a short demonstration clip for each feature. Each
section starts collapsed and can be opened on its own, from a table-of-contents
link, or from a `#` anchor in the address. Links sit in the TiDI public
navigation and footer. The TeamHub website does not include this route.
