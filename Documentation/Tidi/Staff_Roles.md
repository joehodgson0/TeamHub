# Staff roles and safeguarding (FR-14 Phase 1)

Club staff roles are stored on `club_memberships` for one club at a time. The
working permission matrix lives in `shared/staff-permissions.ts`. FR-14-D1 is
still open, so these defaults can be changed in that one module.

## Roles

| Role | Scope | Default access |
|---|---|---|
| Parent | Own linked children | Full child record for those children |
| Coach | Assigned teams | Team registration, consent status, emergency contacts, squad numbers, events. No medical fields |
| Head coach | Whole club | Coach tools across every club team. No medical fields |
| Secretary | Whole club | Registrations, consent, contact fields, squad numbers, club events, policies, kit catalogue and fulfilment, general exports. No medical fields |
| Welfare officer | Whole club | Medical, contact and welfare fields, welfare exports. No fee management |
| Director | Whole club | Club overview, general and finance exports, club events. No contact or medical fields |
| Finance | Whole club | Fees, payments and finance exports. No registration medical records |
| Club manager | Whole club | Full club operations, including staff assignment and welfare exports |
| Admin | Club-scoped system admin | Same operational access as a club manager inside the active club |

Ordinary onboarding can still choose only coach and parent. Club manager access
stays on the existing application review flow. Nobody can grant themselves a
staff role, and staff management cannot grant `admin`.

## Field visibility

- Medical fields (`doctorName`, `doctorPhone`, `doctorAddress`, additional
  requirements, learning disability notes, medical consent) go to a linked
  parent, welfare officer, club manager or admin.
- Contact fields (address, date of birth, emergency contacts) go to a linked
  parent, assigned coach, head coach, secretary, welfare officer, club manager
  or admin.
- General and finance exports omit medical and welfare fields. Welfare exports
  are limited to welfare officers, club managers and admins.

## Staff management

Club managers use `/staff` to assign or remove coach, head coach, secretary,
welfare officer, director and finance for people already in their club. Each
change writes a `staff_role_audits` row with actor, target, club, action and
role. The audit row does not store medical or contact payloads.

## Messaging

`/messages` uses the same matrix:

- Club manager, admin and secretary: club, teams, children and packages; secretaries and managers may attach policies
- Head coach: any club team, and specific children
- Welfare officer: club, teams and children
- Director: club and teams
- Finance: membership-package families
- Coach: assigned teams only
- Parent: inbox only

Apply `migrations/0015_staff_roles_safeguarding.sql` (or `npm run db:push`)
before using staff roles on an existing database. Parallel TiDI work uses
`0013` for payments and `0014` for communications.
