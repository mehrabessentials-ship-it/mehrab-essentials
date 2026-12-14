import originalCatalog from "../catalog-source.json";

const originals = new Map(originalCatalog.map(product => [product.slug, product]));

async function publicCatalog(db) {
  const [products, collections, settings, stock] = await db.batch([
    db.prepare(`SELECT p.*, d.data, pd.rate FROM products p
      LEFT JOIN product_details d ON d.slug = p.slug
      LEFT JOIN product_discounts pd ON pd.slug = p.slug ORDER BY p.slug`),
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
      price: Math.floor((row.price * (10000 - rate) + 5000) / 10000),
      originalPrice: row.price,
      discountPercent: rate / 100,
      inStock: Boolean(row.available) && orderSizes.some(size => (sizeStock?.get(size) ?? 1) > 0),
      soldOutSizes: sizes.filter(size => sizeStock?.get(size) === 0),
    };
  });
  return { catalog, adminCollections: Object.fromEntries(collections.results.map(row => [row.slug, row.name])) };
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path !== "/catalog.js") return new Response("Not found", { status: 404 });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });

    try {
      const { catalog, adminCollections } = await publicCatalog(env.DB);
      return new Response(
        `const catalog = ${JSON.stringify(catalog)}; const adminCollections = ${JSON.stringify(adminCollections)};`,
        { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
      );
    } catch {
      return new Response("Catalog unavailable", { status: 503 });
    }
  },
};
