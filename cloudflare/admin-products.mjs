import { InputError, json, readJson } from "./checkout.mjs";

export async function productAdmin(request, db, path) {
  if (path !== "/admin/products") return null;
  if (request.method === "GET") {
    const { results } = await db.prepare(`SELECT p.slug,p.name,p.price,p.available,d.rate
      FROM products p LEFT JOIN product_discounts d ON d.slug=p.slug ORDER BY p.name,p.slug`).all();
    return json({ products: results });
  }
  if (request.method !== "POST") return null;
  const { slug, price, available, rate, scope } = await readJson(request);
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
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,160}$/.test(slug) ||
      !Number.isInteger(price) || price < 1 || price > 1000000 || typeof available !== "boolean" ||
      (rate !== null && (!Number.isInteger(rate) || rate < 0 || rate > 10000))) {
    throw new InputError("Check the price, availability and discount.");
  }
  const discount = rate === null
    ? db.prepare("DELETE FROM product_discounts WHERE slug=?").bind(slug)
    : db.prepare(`INSERT INTO product_discounts(slug,rate) SELECT slug,? FROM products WHERE slug=?
      ON CONFLICT(slug) DO UPDATE SET rate=excluded.rate`).bind(rate, slug);
  const [product] = await db.batch([
    db.prepare("UPDATE products SET price=?,available=? WHERE slug=?").bind(price, Number(available), slug),
    discount,
  ]);
  if (!product.meta.changes) return json({ error: "Product not found." }, 404);
  return json({ saved: true });
}

