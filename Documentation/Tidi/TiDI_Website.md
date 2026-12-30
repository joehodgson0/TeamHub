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
Club managers, admins and secretaries can send a general message, urgent alert,
scheduled reminder or event-linked attendance request to the club, selected
teams, specific children or families holding a membership package. Head coaches
can message any club team or specific children. Welfare officers can message
the club, teams or children. Directors can message the club or teams. Finance
staff can message families on a membership package. Coaches can message only
their assigned teams. Send rights come from `shared/staff-permissions.ts`. The server resolves recipients and writes inbox, email and
queued push delivery rows. Parents see unread messages in the inbox and never
receive other families' contact details. Apply
`migrations/0014_targeted_club_communications.sql` (or `npm run db:push`)
before using the inbox. Push sending stays out of scope until mobile apps are
enabled.

## Brand flag

`VITE_BRAND=tidi` (set by `.env.tidi` when Vite runs with `--mode tidi`)
switches the public pages, colours and product name. The TeamHub build uses
`.env.teamhub`; the regular full-stack build remains unchanged.
