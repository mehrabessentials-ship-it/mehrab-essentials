import { createListings } from "./studio.mjs";
import originals from "../catalog-source.json";
const originalImages = new Map(originals.map(p => [p.slug, p.images?.[0]]));
import { InputError, json, readJson } from "./checkout.mjs";

export async function productAdmin(request, db, path) {
  if (path === "/admin/products/create" && request.method === "POST") return createListings(request,db);
  if (path !== "/admin/products") return null;
  if (request.method === "GET") {
    const [catalog, inventory] = await db.batch([
      db.prepare(`SELECT p.slug,p.name,p.price,p.available,d.rate,p.sizes,
        json_extract(details.data,'$.images[0]') AS image
      FROM products p LEFT JOIN product_discounts d ON d.slug=p.slug LEFT JOIN product_details details ON details.slug=p.slug
      ORDER BY p.available DESC,p.name,p.slug`),
      db.prepare(`SELECT s.slug,s.size,s.pool,p.quantity,
        COUNT(*) OVER (PARTITION BY s.pool)>1 AS shared FROM stock s
        JOIN stock_pools p ON p.name=s.pool ORDER BY s.slug,s.size`)
    ]);
    const stock = new Map();
    for (const {slug,...mapping} of inventory.results) {
      if (!stock.has(slug)) stock.set(slug, []);
      stock.get(slug).push(mapping);
    }
    return json({ products: catalog.results.map(row => ({
      ...row, image: row.image || originalImages.get(row.slug) || "",
      sizes: JSON.parse(row.sizes), stock: stock.get(row.slug) || []
    })) });
  }
  if (request.method !== "POST") return null;
  const { slug, price, available, rate, scope, name, visibilityOnly, quantities = [] } = await readJson(request);
  if (scope !== undefined) {
    if (!["new","previous","restore"].includes(scope) || typeof available !== "boolean")
      throw new InputError("Choose a collection and status.");
    const sql = scope === "restore"
      ? "UPDATE products SET available=COALESCE((SELECT previous FROM collection16_status c WHERE c.slug=products.slug),0) WHERE slug IN (SELECT slug FROM collection16_status)"
      : "UPDATE products SET available=? WHERE slug IN (SELECT slug FROM collection16_status WHERE previous IS " + (scope === "new" ? "NULL)" : "NOT NULL)");
    const statement = db.prepare(sql);
    const result = await (scope === "restore" ? statement : statement.bind(Number(available))).run();
    return json({ saved:true, count:result.meta.changes });
  }
  if (visibilityOnly === true) {
    if (typeof slug !== "string" || typeof available !== "boolean") throw new InputError("Invalid listing.");
    const result = await db.prepare("UPDATE products SET available=? WHERE slug=?").bind(Number(available),slug).run();
    return result.meta.changes ? json({saved:true}) : json({error:"Product not found."},404);
  }
  if (name !== undefined && (typeof name !== "string" || !name.trim() || name.length>150 || /[<>\x00-\x1f]/.test(name)))
    throw new InputError("Enter a product name of 1–150 characters without angle brackets.");
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,160}$/.test(slug) ||
      !Number.isInteger(price) || price < 1 || price > 1000000 || typeof available !== "boolean" ||
      (rate !== null && (!Number.isInteger(rate) || rate < 0 || rate > 10000))) {
    throw new InputError("Check the price, availability and discount.");
  }
  if (name !== undefined && !slug.includes("unstitched") && /unstitched/i.test(name))
    throw new InputError("A rename cannot convert a stitched listing into unstitched fabric.");
  const discount = rate === null
    ? db.prepare("DELETE FROM product_discounts WHERE slug=?").bind(slug)
    : db.prepare(`INSERT INTO product_discounts(slug,rate) SELECT slug,? FROM products WHERE slug=?
      ON CONFLICT(slug) DO UPDATE SET rate=excluded.rate`).bind(rate, slug);
  if (!Array.isArray(quantities) || quantities.length > 32) throw new InputError("Invalid stock adjustment.");
  const changed = new Set();
  const batch = [
    db.prepare("UPDATE products SET name=COALESCE(?,name),price=?,available=? WHERE slug=?").bind(name?.trim() ?? null,price, Number(available), slug),
    discount,
  ];
  for (const change of quantities) {
    const {pool,before,quantity} = change || {};
    if (typeof pool !== "string" || !pool || changed.has(pool) ||
        !Number.isSafeInteger(before) || before < 0 ||
        !Number.isInteger(quantity) || quantity < 0 || quantity > 100000)
      throw new InputError("Enter a whole quantity from 0 to 100,000 for each stock pool.");
    changed.add(pool);
    // A stale or unlinked pool yields NULL in the required before_qty column.
    // D1 then rolls back the entire batch, including price and discount edits.
    batch.push(
      db.prepare(`INSERT INTO stock_changes(pool,before_qty,after_qty,reason,actor)
        VALUES (?,(SELECT quantity FROM stock_pools WHERE name=? AND quantity=?
          AND EXISTS(SELECT 1 FROM stock WHERE slug=? AND pool=?)),?,?,'owner')`)
        .bind(pool,pool,before,slug,pool,quantity,"Product edit: "+slug),
      db.prepare("UPDATE stock_pools SET quantity=? WHERE name=? AND quantity=?").bind(quantity,pool,before)
    );
  }
  let product;
  try {
    [product] = await db.batch(batch);
  } catch (error) {
    if (/stock_changes\.before_qty/i.test(error.message))
      return json({error:"Stock changed. Cancel, refresh and reopen the product. Nothing was saved."},409);
    throw error;
  }
  if (!product.meta.changes) return json({ error: "Product not found." }, 404);
  return json({ saved: true });
}

