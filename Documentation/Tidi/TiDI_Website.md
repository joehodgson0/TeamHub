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

## Deploying on its own domain

Host `dist/tidi` at the TiDI domain. Point `VITE_API_ORIGIN` at the TeamHub API before `npm run build:tidi` (see `.env.tidi`). On the API set:

- `CORS_EXTRA_ORIGINS` to any extra TiDI origins. `https://tidisportsacademy.co.uk` and `https://www.tidisportsacademy.co.uk` are already allowed.
- `SESSION_CROSS_SITE=true` so the session cookie is `SameSite=None; Secure`. Use this only for a separate HTTPS domain. Leave it unset when the site is served from the same origin as the API.

`GET /api/public/brand` returns a public presentation profile from the caller’s Origin or Host. It does not read club data. A `clubId` query value is ignored, and a brand header cannot grant access to another club.

## Brand flag

`VITE_BRAND=tidi` (set by `.env.tidi` when Vite runs with `--mode tidi`) switches the public pages, colours and product name. The TeamHub build does not set that flag, so its routes and copy stay as they are.
