# Cloudflare D1 migration

This branch adds the catalog seed, checkout, order tracking and owner APIs.
The seed contains 65 SKUs, including 27 custom variants. Historical orders,
customer information and admin credentials are excluded.

## Local check

Run from this `cloudflare` directory:

```sh
npx wrangler d1 migrations apply mehrab-d1-preview --local
npx wrangler dev --local
```

Request `/catalog.js` to check product details, Cloudinary photo URLs, prices,
discounts and stock. The database ID is for local development. The Worker
configuration disables public preview URLs. A dedicated remote D1 database
and its real binding are needed for a hosted preview.

## Admin preview

Open `/admin` to sign in as owner, view recent orders, map product sizes to
stock pools and adjust quantities. The admin frontend uses the APIs below.

## Checkout and owner APIs

For local admin testing, put a password of at least 16 characters in
`cloudflare/.dev.vars` as `ADMIN_PASSWORD`. Use a Cloudflare secret for hosted testing.
Never commit this file. `POST /admin/login` accepts JSON with `username` set to
`owner` and `password`. Preserve the session cookie, and use the returned
`csrf` value as the `X-CSRF-Token` header on protected writes.
All POST requests must send the Worker origin in the `Origin` header.

- `GET /admin/orders` lists recent orders.
- `GET /admin/stock` lists pools.
- `POST /admin/stock/mapping` accepts `slug`, `size` and `pool` and creates a zero-stock pool if necessary.
  For a product with no selectable sizes, use `-`.
- `POST /admin/stock` accepts `pool`, `before`, `quantity` and `reason` and records a stock adjustment.
- `POST /admin/logout` ends the session.

Checkout stores each order and deducts assigned stock in one SQLite statement.
Orders submitted twice with the same request ID return the original receipt.
As with the existing local app, products without a stock mapping have no
quantity limit. Configure mappings before accepting live orders.

## Before a store cutover

Port the remaining owner features
including status changes, product editing, promotions and notification flows.
Test the complete checkout and admin experience in a hosted preview before
any DNS change.
