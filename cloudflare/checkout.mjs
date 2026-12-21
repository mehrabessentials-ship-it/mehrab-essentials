import {fitStock,fitOptions,selection,measuredFit} from './fit.mjs';
import { checkoutLimit, fingerprint, verify } from "./security.mjs";
export const POLICY_VERSION = "2026-08-31";

export class InputError extends Error {}

export function json(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function token() {
  return [...crypto.getRandomValues(new Uint8Array(24))]
    .map(value => value.toString(16).padStart(2, "0")).join("");
}

export function discount(price, rate) {
  return Math.floor((price * (10000 - rate) + 5000) / 10000);
}

export async function deliverySettings(db) {
  const { results } = await db.prepare(
    "SELECT key, value FROM config WHERE key IN ('delivery_fee','city_fees','free_threshold')",
  ).all();
  return Object.fromEntries(results.map(row => [row.key, row.value]));
}

export async function delivery(db, city, subtotal) {
  const config = await deliverySettings(db);
  const threshold = Number(config.free_threshold || 0);
  if (threshold && subtotal >= threshold) return 0;
  const cityFees = JSON.parse(config.city_fees || "{}");
  const key = city.toLowerCase();
  return Object.hasOwn(cityFees, key) ? cityFees[key] : Number(config.delivery_fee || 0);
}

function requiredText(value, min, max) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min || text.length > max) throw new InputError("Check your contact and delivery details.");
  return text;
}

export async function readJson(request) {
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) throw new InputError("Expected JSON.");
  const reader = request.body?.getReader();
  if (!reader) throw new InputError("Request body is missing.");
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32768) {
      await reader.cancel();
      throw new InputError("Request is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  let payload;
  try { payload = JSON.parse(text + decoder.decode()); } catch { throw new InputError("Invalid JSON."); }
  if (!payload || Array.isArray(payload) || typeof payload !== "object") throw new InputError("Invalid request.");
  return payload;
}

function receipt(row, status) {
  return json({ id: row.id, subtotal: row.subtotal, fee: row.initial_fee, tracking: row.tracking_token }, status);
}

export async function checkout(request, db, originals, env) {
  const limit = await checkoutLimit(request,env);
  if (limit) return limit;
  const payload = await readJson(request);
  const denied = await verify(request,env,"checkout",payload?.verification);
  if (denied) return denied;
  if (payload.policy_acceptance !== POLICY_VERSION) throw new InputError("Accept the Terms and Privacy Policy before ordering.");
  const idempotencyKey = requiredText(payload.requestId, 24, 64);
  if (!/^[a-zA-Z0-9-]+$/.test(idempotencyKey)) throw new InputError("Invalid checkout request.");
  const customer = requiredText(payload.customer, 1, 100);
  const phone = requiredText(payload.phone, 6, 30);
  if (!/^\+?[\d ()-]+$/.test(phone) || phone.replace(/\D/g, "").length < 6) throw new InputError("Enter a valid phone number.");
  const address = requiredText(payload.address, 1, 500);
  const city = requiredText(payload.city ?? "", 0, 60);
  const email = requiredText(payload.email ?? "", 0, 254);
  if (email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) throw new InputError("Enter a valid email.");
  if (!Array.isArray(payload.items) || !payload.items.length || payload.items.length > 30) throw new InputError("Check your bag.");
  async function confirmed(row,status){
    if(payload.metrics){
      try {
        const {complete}=await import('./traffic.mjs');
        await complete(db,payload.metrics);
      } catch { console.warn('Shop metrics unavailable'); }
    }
    return receipt(row,status);
  }
  const existingQuery = () => db.prepare(
    "SELECT COALESCE((SELECT number FROM order_numbers WHERE order_id=orders.id ORDER BY seq DESC LIMIT 1),orders.id) AS id, subtotal, initial_fee, tracking_token FROM orders WHERE request_id = ?",
  ).bind(idempotencyKey).first();
  const existing = await existingQuery();
  if (existing) return confirmed(existing, 200);
  const items = payload.items.map(item => {
    if (!item || typeof item.slug !== "string" || !/^[a-z0-9-]{1,160}$/.test(item.slug) ||
        !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 20 ||
        (item.size !== undefined && typeof item.size !== "string")) throw new InputError("Check your bag.");
    return item;
  });
  const slugs = [...new Set(items.map(item => item.slug))];
  const [{ results }, defaultRow] = await Promise.all([
    db.prepare(`SELECT p.*, ${fitStock}, d.data, pd.rate FROM products p
      LEFT JOIN product_details d ON d.slug=p.slug LEFT JOIN product_discounts pd ON pd.slug=p.slug
      WHERE p.slug IN (${slugs.map(() => "?").join(",")})`).bind(...slugs).all(),
    db.prepare("SELECT value FROM config WHERE key = 'store_discount'").first(),
  ]);

  const products = new Map(results.map(row => [row.slug, row]));
  const lines = items.map(item => {
    const product = products.get(item.slug);
    if (!product?.available) throw new InputError("An item in your bag is unavailable.");
    const detail = product.data ? JSON.parse(product.data) : originals.get(item.slug);
    const unstitched = detail?.collectionSlugs?.includes("unstitched") || product.name.toLowerCase().includes("unstitched");
    const sizes = unstitched ? [] : JSON.parse(product.sizes);
    const selected = selection({sizes,...fitOptions(product,sizes)},item.size ?? "");
    if (!selected) throw new InputError("Select an available size.");
    const fit=measuredFit(selected,item.measurements);
    if(!fit) throw new InputError("Complete all custom measurements in inches (1–120, up to two decimal places).");
    const rate = product.rate ?? Number(defaultRow?.value ?? 0);
    return { slug: item.slug, name: product.name, ...fit, qty: item.qty,
      price: discount(product.price, rate), original_price: product.price, discount_rate: rate };
  });

  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.price, 0);
  const fee = await delivery(db, city, subtotal);
  if (payload.expectedTotal !== subtotal + fee) throw new InputError("Pricing changed. Reload checkout and review your total.");
  const id = "MEH-" + token().slice(0, 12).toUpperCase();
  const tracking = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
    .replaceAll("+", "-").replaceAll("/", "_");
  const created = new Date().toISOString();
  // Normalize the cart so reordered and split lines have the same short-lived key.
  const counts = new Map();
  for (const line of lines) {
    const key = JSON.stringify([line.slug,line.display_size||line.size,...(line.measurements?[line.measurements]:[])]);
    counts.set(key,(counts.get(key)||0)+line.qty);
  }
  const number = phone.replace(/\D/g,"").replace(/^00/,"").replace(/^0(?=3\d{9}$)/,"92");
  const signature = await fingerprint(env.TURNSTILE_SECRET,[number,[...counts].sort()]);
  await db.prepare(`CREATE TABLE IF NOT EXISTS recent_checkouts (
    signature TEXT PRIMARY KEY, order_id TEXT NOT NULL, expires INTEGER NOT NULL)`).run();
  try {
    // D1 batches run transactionally. A stock trigger failure also rolls back the guard.
    const insert = db.prepare(`INSERT INTO orders
      (id, request_id, created, customer, phone, address, lines, subtotal, initial_fee, delivery_fee,
       email, city, tracking_token, policy_version, policy_accepted_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
      WHERE NOT EXISTS (SELECT 1 FROM recent_checkouts WHERE signature=?)
      ON CONFLICT(request_id) DO NOTHING`)
      .bind(id, idempotencyKey, created, customer, phone, address, JSON.stringify(lines), subtotal, fee, fee,
        email, city, tracking, POLICY_VERSION, created, signature);
    const [,result] = await db.batch([
      db.prepare(`DELETE FROM recent_checkouts WHERE expires<=unixepoch()
        OR order_id IN (SELECT id FROM orders WHERE status='Cancelled' AND id=recent_checkouts.order_id)`),
      insert,
      db.prepare(`INSERT INTO recent_checkouts(signature,order_id,expires)
        SELECT ?,id,unixepoch()+300 FROM orders WHERE id=? AND request_id=?`).bind(signature,id,idempotencyKey),
      // Freeze owner details alongside the original items for consistent retries.
      db.prepare(`UPDATE order_mail SET tracking=json_object(
        'items',json(tracking),'customer',?,'phone',?,'email',?,'address',?,'city',?,
        'created',?,'fee',?,'subtotal',?)
        WHERE order_id=? AND kind='New order' AND state='Queued'`)
        .bind(customer,phone,email,address,city,created,fee,subtotal,id),
      db.prepare(`INSERT INTO order_mail(order_id,kind,state,recipient,number,total,tracking)
        SELECT id,'Received','Queued',trim(email),id,subtotal+initial_fee,
          json_object('token',tracking_token,'fee',initial_fee,'items',json(lines))
        FROM orders WHERE id=? AND request_id=? AND trim(email)<>''
        ON CONFLICT(order_id,kind) DO NOTHING`).bind(id,idempotencyKey)
    ]);
    if (!result.meta.changes) {
      const prior = await existingQuery();
      if (prior) return confirmed(prior,200);
      return json({error:"A matching order was placed in the last 5 minutes. Check your confirmation before ordering again."},409);
    }
  } catch (error) {
    if (String(error).includes("number_taken")) return json({error:"Please retry to generate a fresh order number."},409);
    if (String(error).includes("mehrab_insufficient_stock")) return json({ error: "An item in your bag is out of stock." }, 409);
    throw error;
  }
  return confirmed({ id, subtotal, initial_fee: fee, tracking_token: tracking }, 201);
}

export async function track(db, tracking) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(tracking)) return json({ error: "Order not found." }, 404);
  const order = await db.prepare(
    `SELECT COALESCE((SELECT number FROM order_numbers WHERE order_id=orders.id ORDER BY seq DESC LIMIT 1),orders.id) AS id, status, courier, tracking_number, tentative_delivery_date, subtotal,delivery_fee,created,payment,
      COALESCE((SELECT json_extract(changes,'$.after.delivery_time') FROM order_changes
        WHERE order_id=orders.id ORDER BY id DESC LIMIT 1),'') AS delivery_time FROM orders WHERE tracking_token = ?`,
  ).bind(tracking).first();
  return order ? json(order) : json({ error: "Order not found." }, 404);
}
