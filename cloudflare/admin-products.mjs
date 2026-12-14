import { InputError, json, readJson } from "./checkout.mjs";

export async function productAdmin(request, db, path) {
  if (path !== "/admin/products") return null;
  if (request.method === "GET") {
    const { results } = await db.prepare(`SELECT p.slug,p.name,p.price,p.available,d.rate
      FROM products p LEFT JOIN product_discounts d ON d.slug=p.slug ORDER BY p.name,p.slug`).all();
    return json({ products: results });
  }
  if (request.method !== "POST") return null;
  const { slug, price, available, rate } = await readJson(request);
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
