# Kit shop and orders (FR-05 Phase 1)

Parents order club kit for a linked child. Club staff maintain a configurable
catalogue, fulfil orders, and export a supplier CSV. The kit supplier is not
agreed, so items, sizes, images, prices and personalisation are club-managed.

## Defaults chosen in this delivery

- Catalogue management is limited to club managers, club-scoped admins and
  secretaries (`kit.catalogue.manage`).
- Secretaries and club managers can fulfil orders. Finance and directors can
  view orders. Finance, secretaries, club managers and admins can export the
  supplier CSV.
- Baskets are stored per parent and child. Checkout snapshots item name, size,
  personalisation and price in integer pence.
- Squad-number personalisation defaults to the child's approved number for the
  current season and rejects any other number.
- Payment uses the existing Stripe Connect direct-charge path and
  `clubs.platform_fee_bps`. An order is marked paid once from a verified
  webhook or the existing confirm-intent route. Mock payments stay
  development/test only.
- Collection is the default fulfilment path. Staff can mark an order
  dispatched when needed. Delivery charges, returns windows and a named
  supplier remain open (FR-05-D1 to D3).
- Images may be an http(s) URL or a small uploaded data URL.

## Order status

Payment state stays separate from fulfilment state. Parents and staff see:
pending payment, paid, sent to supplier, ready for collection or dispatched,
completed, cancelled or refunded.

## Apply the schema

Apply `migrations/0016_kit_shop_orders.sql` after `0012`, `0013` and `0015`
(or `npm run db:push`). `0014` remains reserved for communications.
