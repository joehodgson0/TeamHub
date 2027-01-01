# Staff roles and safeguarding (FR-14 Phase 1)

Club staff roles are stored on `club_memberships` for one club at a time. The
working permission matrix lives in `shared/staff-permissions.ts`. FR-14-D1 is
still open, so these defaults can be changed in that one module.

## Roles

| Role | Scope | Default access |
|---|---|---|
| Parent | Own linked children | Full child record for those children |
| Coach | Assigned teams | Team registration, consent status, contact details without medical fields, squad numbers, attendance, events, team messages and messages to children in those teams |
| Secretary | Whole club | Registrations, consent, contact fields, squad numbers, club events, policies, kit catalogue and fulfilment, supplier CSV, general exports. No medical fields |
| Welfare officer | Whole club | Medical, contact and welfare fields, welfare exports. No fee management |
| Finance | Whole club | Fees, payments, finance exports, kit order viewing and supplier CSV. No registration medical records |
| Club manager | Whole club | Full club operations, including staff assignment, kit catalogue, fulfilment, supplier CSV and welfare exports |
| Admin | Club-scoped system admin | Same operational access as a club manager inside the active club |

Ordinary onboarding can still choose only coach and parent. Club manager access
stays on the existing application review flow. Nobody can grant themselves a
staff role, and staff management cannot grant `admin`. Admin stays database-only.

A coach may be assigned to more than one team. Coach tools stay limited to the
teams on `users.team_ids`.

## Field visibility

- Medical fields (`doctorName`, `doctorPhone`, `doctorAddress`, additional
  requirements, learning disability notes, medical consent) go to a linked
  parent, welfare officer, club manager or admin.
- Contact fields (address, date of birth, emergency contacts) go to a linked
  parent, assigned coach, secretary, welfare officer, club manager or admin.
- General and finance exports omit medical and welfare fields. Welfare exports
  are limited to welfare officers, club managers and admins.

## Staff management

Club managers use `/staff` to assign or remove coach, secretary, welfare officer
and finance for people already in their club. Assigning a coach also records
one or more club teams. Each role or team change writes a `staff_role_audits`
row with actor, target, club, action, role and, for coach team changes, the
team. The audit row does not store medical or contact payloads.

## Messaging

`/messages` uses the same matrix:

- Club manager, admin and secretary: club, teams, children and packages; they may attach policies
- Welfare officer: club, teams and children
- Finance: membership-package families
- Coach: assigned teams, and children in those teams
- Parent: inbox only

Apply `migrations/0015_staff_roles_safeguarding.sql` and
`migrations/0017_simplify_staff_roles.sql` (or `npm run db:push`) before using
staff roles on an existing database. `0017` converts each remaining `headCoach`
membership into `coach` assigned to every team in that club, removes `director`
from memberships, and keeps the retired names valid in audit history. Parallel
TiDI work uses `0013` for payments, `0014` for communications and `0016` for
the kit shop.
