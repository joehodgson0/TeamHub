---
name: Separate brand deployments
description: Architecture choice for the TeamHub and TiDI websites sharing one API.
---

Deploy TeamHub and TiDI as separate website projects with same-origin `/api` proxies to one shared API. For Replit OIDC sign-in across the separate website origins, use a short-lived, one-use encrypted session handoff; do not depend on third-party cookies.

**Why:** The sites use different registrable domains, where browsers can block third-party cookies. The user explicitly chose the first-party proxy approach. Replit also publishes one deployment per project, so separate site deployments need separate projects.

**How to apply:** Keep database, session, payment, and email secrets on the API project. Keep each website project static plus its API proxy, and test both email/password and Replit OIDC sign-in before changing production domains.
