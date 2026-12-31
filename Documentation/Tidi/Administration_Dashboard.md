# Administration dashboard, reporting and exports (FR-12)

Club staff use `/administration` on both the TeamHub and TiDI websites. The page
reads live source records through the shared TeamHub API; it does not keep a
separate copy of members, registrations, squad numbers, events, or fees.

## Who can open it

- Club managers and club-scoped administrators see their own club.
- Coaches see only teams assigned to them.
- Finance staff see fee totals and finance-scoped exports for their club.
- Parents cannot open the dashboard or export club reports.

A club manager or administrator who requests another club’s `clubId` is rejected
on the server.

## Filters and totals

Staff can filter by permitted club, team, programme, and season. Summary totals
are counted from the same records shown in the work queues:

- members, active teams, trialists, and full members
- registrations ready for promotion
- outstanding policy re-acceptances
- pending squad-number requests for the selected season
- upcoming club and team events in the selected season
- fee amounts in integer pence
- paid kit orders, kit orders awaiting fulfilment, and kit amounts paid in integer pence

Work-queue links open the matching record:

- registration rows open `/registration/:playerId`
- policy rows open `/policies` filtered to that player and club for club managers; coaches open the player's registration record because `/policies` is club-manager only
- fee rows open `/fees` with the assignment and player
- event rows open `/events` focused on that event

Finance staff land on `/administration` and see fee queues only. Coaches do not
see club fee totals or fee exports. A programme filter keeps club-wide events in
the upcoming list. Club managers can export welfare fields when they choose the
welfare toggle.

## Exports and audit

`GET /api/admin/exports` returns a CSV for members, registrations, squad numbers,
or fees. Each file starts with the applied filters, field scope, generation
timestamp, and row count.

General and finance exports omit medical and welfare fields. Welfare exports are
limited to welfare officers, club managers and club-scoped administrators.

Every privileged export writes an `admin_export_audits` row with the actor, club,
report type, filters, row count, and timestamp. The audit row does not store
player names, medical details, or other personal payloads.

Apply `migrations/0010_admin_dashboard_exports.sql` (or `npm run db:push`) before
using the dashboard on an existing database.
