import { InputError, json, readJson } from "./checkout.mjs";

const statuses = ["Pending", "In Progress", "New", "Confirmed", "Packed", "Dispatched", "Delivered", "Cancelled"];
const payments = ["Pending", "Paid", "Refunded"];
const templateKey = "whatsapp_draft_template";
const placeholders = ["customer", "order_number", "status", "subtotal", "delivery_fee", "total",
  "order_datetime", "delivery_address", "delivery_date", "delivery_time", "tracking", "tracking_link"];
const oldTemplate = `Hi {customer},

Here's an update on your Mehrab order.

Order: {order_number}
Status: {status}
Order total: {total}
Order date and time: {order_datetime}
Delivery address: {delivery_address}
Tentative delivery date: {delivery_date}
{tracking}

Mehrab Essentials`;

const defaultTemplate = `Hey {customer} 👋

A little update on your *Mehrab* order ✨
*{order_number}*

📦 Status: *{status}*
💳 Total: *{total}*
📅 Estimated delivery: *{delivery_date}*
🕒 Time: *{delivery_time}*

{tracking}
{tracking_link}

Thanks for choosing *Mehrab Essentials* 🤍`;

async function setting(db, key, fallback) {
  const row = await db.prepare("SELECT value FROM config WHERE key=?").bind(key).first();
  return row?.value ?? fallback;
}

async function saveSetting(db, key, value) {
  await db.prepare("INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .bind(key, String(value)).run();
}

function validAmount(value) {
  return Number.isInteger(value) && value >= 0 && value <= 1000000;
}

export async function orderAdmin(request, db, path) {
  if (path === "/admin/settings" && request.method === "GET") {
    const [template, fee, rate, cities, threshold] = await Promise.all([
      setting(db, templateKey, defaultTemplate), setting(db, "delivery_fee", "0"),
      setting(db, "store_discount", "0"), setting(db, "city_fees", "{}"),
      setting(db, "free_threshold", "0"),
    ]);
    return json({ template: template.trim()===oldTemplate.trim()?defaultTemplate:template, fee: Number(fee), rate: Number(rate) / 100, cities: JSON.parse(cities), threshold: Number(threshold), placeholders });
  }

  if (path === "/admin/settings" && request.method === "POST") {
    const { key, value } = await readJson(request);
    if (key === "delivery_rules") {
      if (!value || !validAmount(value.fee) || !validAmount(value.threshold) ||
          typeof value.cities !== "string" || value.cities.length > 4000) {
        throw new InputError("Check the delivery fee, cities and free-delivery subtotal.");
      }
      const cities = new Map();
      for (const line of value.cities.split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
        const match = /^([^=]{1,100})=(\d{1,7})$/.exec(line);
        const city = match?.[1].trim().toLowerCase();
        if (!city || !validAmount(Number(match[2])) || cities.has(city)) {
          throw new InputError("Enter each city once, using the format Karachi=250.");
        }
        cities.set(city, Number(match[2]));
      }
      await db.batch(Object.entries({
        delivery_fee: value.fee, city_fees: JSON.stringify(Object.fromEntries(cities)),
        free_threshold: value.threshold,
      }).map(([name, entry]) => db.prepare(
        "INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ).bind(name, String(entry))));
      return json({ saved: true });
    }
    if (key === templateKey && typeof value === "string" && value.trim() && value.length <= 2000) {
      const remaining = value.replace(/\{([a-z_]+)\}/g, (match, field) =>
        placeholders.includes(field) ? "" : match);
      if (/[{}]/.test(remaining)) throw new InputError("Use only the listed WhatsApp placeholders.");
    } else if (!(key === "delivery_fee" && validAmount(value)) &&
        !(key === "store_discount" && Number.isInteger(value) && value >= 0 && value <= 10000)) {
      throw new InputError("Check the setting and value.");
    }
    await saveSetting(db, key, value);
    return json({ saved: true });
  }

  if (path === "/admin/orders" && request.method === "GET") {
    const { results } = await db.prepare(`SELECT id, created, status, subtotal, delivery_fee, revision,
      customer, phone, address, city, email, tracking_number, tentative_delivery_date, courier, payment,
      paid, lines, tracking_token, COALESCE((SELECT json_extract(changes,'$.after.delivery_time') FROM order_changes
        WHERE order_id=orders.id ORDER BY id DESC LIMIT 1),'') AS delivery_time FROM orders ORDER BY created DESC LIMIT 100`).all();
    const counts = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(CASE WHEN status NOT IN ('Delivered', 'Cancelled') THEN 1 END) AS pending FROM orders`).first();
    return json({ orders: results, ...counts });
  }

  if (path === "/admin/orders" && request.method === "POST") {
    const order = await readJson(request);
    if (order.delivery_time !== undefined && (typeof order.delivery_time !== 'string' ||
        !/^(?:([01]\d|2[0-3]):[0-5]\d)?$/.test(order.delivery_time) ||
        (order.delivery_time && !order.tentative_delivery_date))) throw new InputError("Set a delivery date before adding a time.");
    if (typeof order.id !== "string" || !Number.isInteger(order.revision) ||
        !statuses.includes(order.status) || !payments.includes(order.payment) ||
        !validAmount(order.delivery_fee) || !validAmount(order.paid) ||
        typeof order.courier !== "string" || order.courier.length > 100 ||
        typeof order.tracking_number !== "string" || order.tracking_number.length > 100 ||
        typeof order.tentative_delivery_date !== "string" ||
        !/^(?:\d{4}-\d{2}-\d{2})?$/.test(order.tentative_delivery_date)) {
      throw new InputError("Check order status, payment and delivery details.");
    }
    const values = [order.status, order.payment, order.delivery_fee, order.paid, order.courier,
      order.tracking_number, order.tentative_delivery_date];
    try {
      const results = await db.batch([
        db.prepare(`INSERT INTO order_changes(order_id, changes)
          SELECT id, json_object('before',json_object('status',status,'delivery_fee',delivery_fee,
            'payment',payment,'paid',paid,'courier',courier,'tracking_number',tracking_number,
            'tentative_delivery_date',tentative_delivery_date),'after',json(?))
          FROM orders WHERE id=? AND revision=?`)
          .bind(JSON.stringify(order), order.id, order.revision),
        db.prepare(`UPDATE orders SET status=?,payment=?,delivery_fee=?,paid=?,courier=?,
          tracking_number=?,tentative_delivery_date=?,revision=revision+1 WHERE id=? AND revision=?`)
          .bind(...values, order.id, order.revision),
      ]);
      if (!results[1].meta.changes) return json({ error: "Order changed. Refresh before editing." }, 409);
    } catch (error) {
      if (String(error).includes("mehrab_insufficient_stock")) {
        return json({ error: "There is insufficient stock to reopen this order." }, 409);
      }
      throw error;
    }
    return json({ saved: true });
  }
  return null;
}
