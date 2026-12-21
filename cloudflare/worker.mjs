import {fitStock,fitOptions} from './fit.mjs';
import {orderReviews} from "./reviews.mjs";
import {sendOrders} from "./order-mail.mjs";
import {recovery,tick} from "./recovery.mjs";
import {collect} from "./traffic.mjs";
import {merchantId} from "./feed.mjs";
import { settings, storefront, indexing, productPath } from "./seo.mjs";
import {popupImage} from "./promotions.mjs";
import { orderPage } from "./order-page.mjs";
import { studioImage } from "./studio.mjs";
import originalCatalog from "../catalog-source.json";
import { admin } from "./admin.mjs";
import { checkout, delivery, discount, InputError, json, POLICY_VERSION, track } from "./checkout.mjs";

const originals = new Map(originalCatalog.map(product => [product.slug, product]));

async function publicCatalog(db) {
  const [products, collections, settings, stock] = await db.batch([
    db.prepare(`SELECT p.*, ${fitStock}, d.data, pd.rate FROM products p
      LEFT JOIN product_details d ON d.slug = p.slug
      LEFT JOIN product_discounts pd ON pd.slug = p.slug WHERE p.available=1 ORDER BY p.slug`),
    db.prepare("SELECT slug, name FROM shop_collections ORDER BY name"),
    db.prepare("SELECT key,value FROM config WHERE key IN ('store_discount','ticker_enabled','ticker_message') OR key='popup:'||(SELECT value FROM config WHERE key='active_popup')"),
    db.prepare(`SELECT s.slug, s.size, p.quantity FROM stock s
      JOIN stock_pools p ON p.name = s.pool`),
  ]);

  const quantities = new Map();
  for (const row of stock.results) {
    if (!quantities.has(row.slug)) quantities.set(row.slug, new Map());
    quantities.get(row.slug).set(row.size, Math.floor(row.quantity));
  }

  const config = Object.fromEntries(settings.results.map(row=>[row.key,row.value]));
  const defaultRate = Number(config.store_discount || 0);
  const active = settings.results.find(row=>row.key.startsWith("popup:"));
  const promotion = {rate:defaultRate/100,message:config.ticker_message||'',ticker:config.ticker_enabled!=="0",popup:active?JSON.parse(active.value):null};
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
      ...fitOptions(row,unstitched?[]:sizes),
      slug: row.slug,
      productPath: productPath(row.slug),
      merchantIds: Object.fromEntries(['',...sizes].map(size=>[size,merchantId(row.slug,size)])),
      name: row.name,
      sizes,
      price: discount(row.price, rate),
      originalPrice: row.price,
      discountPercent: rate / 100,
      inStock: Boolean(row.available) && orderSizes.some(size => (sizeStock?.get(size) ?? 1) > 0),
      soldOutSizes: sizes.filter(size => sizeStock?.get(size) === 0),
    };
  });
  return { catalog, promotion, adminCollections: Object.fromEntries(collections.results.map(row => [row.slug, row.name])) };
}

function escapeHtml(text) {
  return String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

async function template(env, request, file, marker, value) {
  const asset = await env.ASSETS.fetch(new URL(file, request.url));
  if (!asset.ok) return asset;
  let body=(await asset.text()).replaceAll(marker, escapeHtml(value));
  if(file==='/checkout.html'){
    const ids=await settings(env.DB).then(cfg=>cfg.google||{}).catch(()=>({}));
    body=body.replace('__GA_ID__',escapeHtml(ids.ga||'')).replace('__PIXEL_ID__',escapeHtml(ids.pixel||''));
  }
  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export default {
  async scheduled(event,env){ await Promise.all([sendOrders(env),tick(env)]); if(event.cron && new Date(event.scheduledTime).getUTCMinutes()===0)await env.DB.prepare("DELETE FROM shop_locations WHERE recorded<unixepoch()-2592000").run(); },
  async fetch(request, env, ctx) {
    const head = request.method === "HEAD";
    const res = await route(head ? new Request(request.url,{headers:request.headers}) : request, env);
    if(ctx&&res.ok&&request.method==="POST"&&["/admin/orders","/checkout","/checkout/signup"].includes(new URL(request.url).pathname)){
      ctx.waitUntil(sendOrders(env).catch(()=>console.warn("Order email queue unavailable")));
    }
    return indexing(request,res,head);
  }
};
async function route(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const db = env.DB;
    if (request.method === "POST" && request.headers.get("Origin") !== url.origin) {
      return json({ error: "Open the store before submitting." }, 403);
    }

    try {
      if (path.startsWith("/review/")) return await orderReviews(request,db,path.slice("/review/".length));
      if (["/checkout/signup","/checkout/reminders","/checkout/restore"].includes(path)||path.startsWith("/checkout/unsubscribe/")) return await recovery(request,env,path,publicCatalog);
      if (path==='/shop-event' && request.method==='POST') return await collect(request,env);
      if(request.method==="GET" && path.startsWith("/media/uploads/studio/")) return await studioImage(db,path);
      if (request.method==="GET" && path.startsWith("/popup-image/")) return await popupImage(db,path.slice("/popup-image/".length));
      if (request.method==="GET" && env.ASSETS) {
        const page=await storefront(url,env,publicCatalog);
        if(page) return page;
      }
      if (path === "/catalog.js") {
        if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, { Allow: "GET" });
        const { catalog, promotion, adminCollections } = await publicCatalog(db);
        return new Response(
          `const storePromo = ${JSON.stringify(promotion)}; const catalog = ${JSON.stringify(catalog)}; const adminCollections = ${JSON.stringify(adminCollections)};`,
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
      if ((path.startsWith("/track/") || path.startsWith("/order-confirmed/")) && request.method === "GET") {
        const confirmed = path.startsWith("/order-confirmed/");
        const code = path.slice(confirmed ? "/order-confirmed/".length : "/track/".length);
        const result = await track(db,code);
        return orderPage(result.ok ? await result.json() : null,code,confirmed);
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
}
