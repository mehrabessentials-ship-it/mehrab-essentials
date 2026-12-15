import { studioImage } from "./studio.mjs";
import originalCatalog from "../catalog-source.json";
import { admin } from "./admin.mjs";
import { checkout, delivery, discount, InputError, json, POLICY_VERSION, track } from "./checkout.mjs";

const originals = new Map(originalCatalog.map(product => [product.slug, product]));

async function publicCatalog(db) {
  const [products, collections, settings, stock] = await db.batch([
    db.prepare(`SELECT p.*, d.data, pd.rate FROM products p
      LEFT JOIN product_details d ON d.slug = p.slug
      LEFT JOIN product_discounts pd ON pd.slug = p.slug WHERE p.available=1 ORDER BY p.slug`),
    db.prepare("SELECT slug, name FROM shop_collections ORDER BY name"),
    db.prepare("SELECT value FROM config WHERE key = 'store_discount'"),
    db.prepare(`SELECT s.slug, s.size, p.quantity FROM stock s
      JOIN stock_pools p ON p.name = s.pool`),
  ]);

  const quantities = new Map();
  for (const row of stock.results) {
    if (!quantities.has(row.slug)) quantities.set(row.slug, new Map());
    quantities.get(row.slug).set(row.size, row.quantity);
  }

  const defaultRate = Number(settings.results[0]?.value ?? 0);
  const catalog = products.results.map(row => {
    const details = row.data ? JSON.parse(row.data) : originals.get(row.slug);
    const sizes = JSON.parse(row.sizes);
    const unstitched = details?.collectionSlugs?.includes("unstitched") ||
      row.name.toLowerCase().includes("unstitched");
    const sizeStock = quantities.get(row.slug);
    const orderSizes = unstitched || !sizes.length ? ["-"] : sizes;
    const rate = row.rate ?? defaultRate;

    return {
      ...details,
      slug: row.slug,
      name: row.name,
      sizes,
      price: discount(row.price, rate),
      originalPrice: row.price,
      discountPercent: rate / 100,
      inStock: Boolean(row.available) && orderSizes.some(size => (sizeStock?.get(size) ?? 1) > 0),
      soldOutSizes: sizes.filter(size => sizeStock?.get(size) === 0),
    };
  });
  return { catalog, adminCollections: Object.fromEntries(collections.results.map(row => [row.slug, row.name])) };
}

function escapeHtml(text) {
  return String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

async function template(env, request, file, marker, value) {
  const asset = await env.ASSETS.fetch(new URL(file, request.url));
  if (!asset.ok) return asset;
  return new Response((await asset.text()).replaceAll(marker, escapeHtml(value)), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const db = env.DB;
    if (request.method === "POST" && request.headers.get("Origin") !== url.origin) {
      return json({ error: "Open the store before submitting." }, 403);
    }

    try {
      if(request.method==="GET" && path.startsWith("/media/uploads/studio/")) return await studioImage(db,path);
      if (path === "/catalog.js") {
        if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, { Allow: "GET" });
        const { catalog, adminCollections } = await publicCatalog(db);
        return new Response(
          `const catalog = ${JSON.stringify(catalog)}; const adminCollections = ${JSON.stringify(adminCollections)};`,
          { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      if (path === "/checkout/fee" && request.method === "GET") {
        const raw = url.searchParams.get("subtotal") ?? "";
        if (!/^[0-9]{1,10}$/.test(raw)) throw new InputError("Invalid subtotal.");
        return json({ fee: await delivery(db, (url.searchParams.get("city") || "").trim().slice(0, 60), Number(raw)) });
      }
      if (path === "/checkout" && request.method === "POST") return await checkout(request, db, originals, env);
      if (path === "/checkout" && request.method === "GET" && env.ASSETS) {
        return await template(env, request, "/checkout.html", "__POLICY_VERSION__", POLICY_VERSION);
      }
      if (path.startsWith("/track/") && request.method === "GET") {
        const result = await track(db, path.slice("/track/".length));
        if (!result.ok) return result;
        const order = await result.json();
        const fields = [order.id, order.status, order.courier, order.tracking_number, order.tentative_delivery_date]
          .filter(Boolean).map(value => `<li>${escapeHtml(value)}</li>`).join("");
        return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Order tracking · Mehrab</title><h1>Order tracking</h1><ul>${fields}</ul></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
      }
      if (path.startsWith("/products/") && request.method === "GET" && env.ASSETS) {
        const row = await db.prepare("SELECT name FROM products WHERE slug=? AND available=1").bind(path.slice("/products/".length)).first();
        if (row) return await template(env, request, "/product.html", "__PRODUCT_NAME__", row.name);
        return json({ error: "Product not found." }, 404);
      }
      if (path === "/admin" && request.method === "GET" && env.ASSETS) {
        return await template(env, request, "/cloud-admin.html", "__UNUSED__", "");
      }
      if (path.startsWith("/admin/")) return await admin(request, env, path);
      if (request.method === "GET" && env.ASSETS) {
        return env.ASSETS.fetch(path === "/" ? new URL("/index.html", request.url) : request);
      }
      return json({ error: "Not found." }, 404);
    } catch (error) {
      if (error instanceof InputError) return json({ error: error.message }, 400);
      return json({ error: "Store service unavailable." }, 503);
    }
  },
};
