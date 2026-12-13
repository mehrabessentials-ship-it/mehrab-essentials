# Mehrab on Vercel

Import this repository into Vercel as a Flask project. Use a new PostgreSQL
database for the first deployment, for example a Neon integration.

Set these variables under Project Settings → Environment Variables:

- `DATABASE_URL` (or `POSTGRES_URL`): PostgreSQL connection string.
- `MEHRAB_ADMIN_PASSWORD`: at least 12 characters. The first request creates the
  admin account named `owner`. Use a fresh password.
- `MEHRAB_ALLOWED_ORIGINS`: comma-separated public origins for checkout and admin
  POST requests. Include your custom domain and the stable Vercel project URL.
  The Vercel deployment URL is allowed automatically when `VERCEL_URL` is present.
- `MEHRAB_CLOUDINARY_JSON`: optional server-side JSON with `cloud_name`,
  `api_key`, and `api_secret`, required to upload new images from Admin.
- `MEHRAB_MESSAGING_JSON`: optional server-side email/SMS settings from your
  private messaging configuration. WhatsApp uses manual drafts from Admin.

Open the Vercel URL once to initialize the database. This seeds the 65 products,
existing catalog photos, discounts, slide assets and stock settings from the
supplied ZIP. Historical orders, test orders, staff credentials and private
Control Center data are excluded. Nine new colors retain their Cloudinary photos.
Use separate databases for Preview and Production if both environments are used.
Verify catalog, admin login, checkout and stock before pointing the domain at it.

Vercel request size limits apply to Admin photo uploads. Compress large images
or upload to Cloudinary separately.
