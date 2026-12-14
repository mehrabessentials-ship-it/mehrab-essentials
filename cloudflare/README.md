# Cloudflare D1 migration

This branch adds the schema, catalog seed and read-only catalog endpoint.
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

## Before a store cutover

Port checkout and customer order tracking. Checkout needs a D1 transaction
that preserves stock and idempotency together. Port Admin login, sessions and
authenticated write routes. Run an end-to-end checkout, stock adjustment and
admin test on a separate preview before any production domain change.
