import {releases} from './releases.mjs';
import {reviewsAdmin} from "./reviews.mjs";
import {recoveryAdmin} from "./recovery.mjs";
import {insights} from "./traffic.mjs";
import {seoAdmin} from "./seo.mjs";
import {promotionsAdmin} from "./promotions.mjs";
import { verify } from "./security.mjs";
import { reportingAdmin } from "./admin-reports.mjs";
import { productAdmin } from "./admin-products.mjs";
import { orderAdmin } from "./admin-orders.mjs";
import { InputError, json, readJson, token } from "./checkout.mjs";

const encoder = new TextEncoder();
const cookie = "mehrab_cf_owner";

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, "0")).join("");
}

async function passwordMatches(provided, secret) {
  const key = await crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(secret));
  return crypto.subtle.verify("HMAC", key, signature, encoder.encode(provided));
}

export async function admin(request, env, path) {
  const db = env.DB;
  if (path === "/admin/login" && request.method === "POST") {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 16) {
      return json({ error: "Admin credentials are not configured." }, 503);
    }
    const body = await readJson(request);
    const denied = await verify(request,env,"admin_login",body?.verification);
    if (denied) return denied;
    const client = await digest(env.ADMIN_PASSWORD + "|" + (request.headers.get("CF-Connecting-IP") || "local"));
    const interval = Math.floor(Date.now() / 900000);
    const limit = await db.prepare(`INSERT INTO cloud_login_attempts(client,window,attempts)
      VALUES (?,?,1) ON CONFLICT(client) DO UPDATE SET
      attempts = CASE WHEN window=excluded.window THEN MIN(attempts+1,6) ELSE 1 END,
      window=excluded.window RETURNING attempts`).bind(client, interval).first();
    if (limit.attempts > 5) return json({ error: "Try again in 15 minutes." }, 429);
    if (body.username !== "owner" || typeof body.password !== "string" ||
        body.password.length > 256 || !await passwordMatches(body.password, env.ADMIN_PASSWORD)) {
      return json({ error: "Invalid credentials." }, 401);
    }

    const session = token();
    const csrf = token();
    const now = Math.floor(Date.now() / 1000);
    await db.batch([
      db.prepare("DELETE FROM cloud_login_attempts WHERE client = ? OR window < ?").bind(client, interval - 1),
      db.prepare("DELETE FROM sessions WHERE expires <= ?").bind(now),
      db.prepare("INSERT INTO sessions(digest,csrf,expires,actor) VALUES (?,?,?,'owner')")
        .bind(await digest(session), csrf, now + 28800),
    ]);
    return json({ csrf }, 200, { "Set-Cookie": `${cookie}=${session}; Path=/admin; Secure; HttpOnly; SameSite=Strict; Max-Age=28800` });
  }

  const raw = request.headers.get("Cookie")?.match(/(?:^|;\s*)mehrab_cf_owner=([0-9a-f]{48})(?:;|$)/)?.[1];
  const session = raw && await db.prepare("SELECT digest, csrf FROM sessions WHERE digest=? AND expires>? AND actor='owner'")
    .bind(await digest(raw), Math.floor(Date.now() / 1000)).first();
  if (!session) return json({ error: "Sign in first." }, 401);
  if (request.method !== "GET" && request.headers.get("X-CSRF-Token") !== session.csrf) {
    return json({ error: "Invalid session token." }, 403);
  }
  if (path === "/admin/logout" && request.method === "POST") {
    await db.prepare("DELETE FROM sessions WHERE digest=?").bind(session.digest).run();
    return json({ signedOut: true }, 200, { "Set-Cookie": `${cookie}=; Path=/admin; Secure; HttpOnly; SameSite=Strict; Max-Age=0` });
  }
  if (path === "/admin/session" && request.method === "GET") return json({ csrf: session.csrf });
  if (path === "/admin/catalog" && request.method === "GET") {
    const { results } = await db.prepare(`SELECT p.slug,p.name,p.sizes,d.data FROM products p
      LEFT JOIN product_details d ON d.slug=p.slug ORDER BY p.name`).all();
    return json({ products: results.map(row => ({ slug: row.slug, name: row.name,
      sizes: JSON.parse(row.sizes), collectionSlugs: row.data ? JSON.parse(row.data).collectionSlugs : [] })) });
  }
  if(path==="/admin/releases")return releases(request,env);
  if(path==="/admin/reminders")return recoveryAdmin(request,env);
  if(path==="/admin/traffic" && request.method==="GET")return insights(request,db);
  if(path==="/admin/seo") return seoAdmin(request,db);
  if(path==="/admin/reviews") return reviewsAdmin(request,db);
  if(path.startsWith("/admin/popups")) {
    const response=await promotionsAdmin(request,db,path);
    if(response)return response;
  }
  const reportResponse = await reportingAdmin(request, db, path);
  if (reportResponse) return reportResponse;
  const productResponse = await productAdmin(request, db, path);
  if (productResponse) return productResponse;
  const orderResponse = await orderAdmin(request, db, path);
  if (orderResponse) return orderResponse;
  if (path === "/admin/stock" && request.method === "GET") {
    const { results } = await db.prepare("SELECT name, quantity FROM stock_pools ORDER BY name").all();
    return json({ pools: results });
  }
  if (path === "/admin/stock/mapping" && request.method === "POST") {
    const { slug, size, pool } = await readJson(request);
    if (typeof slug !== "string" || !/^[a-z0-9-]{1,160}$/.test(slug) ||
        typeof size !== "string" || !size || size.length > 32 ||
        typeof pool !== "string" || !pool.trim() || pool.length > 100) {
      throw new InputError("Provide a product, size and pool name.");
    }
    const product = await db.prepare("SELECT name,sizes FROM products WHERE slug=?").bind(slug).first();
    if (!product) return json({ error: "Product not found." }, 404);
    const sizes = JSON.parse(product.sizes);
    const keys = product.name.toLowerCase().includes("unstitched") || !sizes.length ? ["-"] : sizes;
    if (!keys.includes(size)) throw new InputError("Choose a size on this product.");
    const results = await db.batch([
      db.prepare(`INSERT INTO stock_pools(name,quantity) SELECT ?,0
        WHERE NOT EXISTS (SELECT 1 FROM stock WHERE slug=? AND size=?)
        ON CONFLICT(name) DO NOTHING`).bind(pool,slug,size),
      db.prepare("INSERT INTO stock(slug,size,pool) VALUES (?,?,?) ON CONFLICT(slug,size) DO NOTHING").bind(slug,size,pool),
    ]);
    if (!results[1].meta.changes) {
      const current = await db.prepare("SELECT pool FROM stock WHERE slug=? AND size=?").bind(slug,size).first();
      if (current?.pool !== pool) return json({ error: "This size already belongs to a different pool." }, 409);
    }
    return json({ slug, size, pool });
  }
  if (path === "/admin/stock" && request.method === "POST") {
    const { pool, quantity, before, reason } = await readJson(request);
    if (typeof pool !== "string" || !pool.trim() || pool.length > 100 ||
        typeof quantity!=="number" || !Number.isInteger(quantity*8) || quantity < 0 || quantity > 100000 ||
        !Number.isInteger(before*8) || typeof before!=="number" || before < 0 ||
        typeof reason !== "string" || !reason.trim() || reason.length > 250) {
      throw new InputError("Provide the pool, previous quantity, new quantity and reason.");
    }
    const results = await db.batch([
      db.prepare(`INSERT INTO stock_changes(pool,before_qty,after_qty,reason,actor)
        SELECT name,quantity,?,?,'owner' FROM stock_pools WHERE name=? AND quantity=?`)
        .bind(quantity, reason, pool, before),
      db.prepare("UPDATE stock_pools SET quantity=? WHERE name=? AND quantity=?")
        .bind(quantity, pool, before),
    ]);
    if (!results[1].meta.changes) return json({ error: "Stock has changed or the pool does not exist." }, 409);
    return json({ pool, quantity });
  }
  return json({ error: "Not found." }, 404);
}
