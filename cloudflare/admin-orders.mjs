import {visibleOrder,displayNumber,choices,saveOrder} from "./order-editor.mjs";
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

  if (path === "/admin/orders/delete" && request.method === "POST") {
    const {id,revision,number}=await readJson(request);
    if(typeof id!=="string" || typeof number!=="string" || !Number.isSafeInteger(revision))
      throw new InputError("Select an order and confirm its number.");
    // The existing cancellation trigger releases stock only on transition.
    const guard=`id=? AND revision=? AND ${displayNumber}=? AND ${visibleOrder}`;
    const token=crypto.randomUUID();
    const marked=`EXISTS(SELECT 1 FROM order_changes WHERE order_id=? AND json_extract(changes,'$.deletion_id')=?)`;
    const [result]=await db.batch([
      db.prepare(`INSERT INTO order_changes(order_id,changes)
        SELECT id,json_object('action','delete_order','number',?,'previous_status',status,'deletion_id',?)
        FROM orders WHERE ${guard}`).bind(number,token,id,revision,number),
      db.prepare(`UPDATE orders SET status='Cancelled',revision=revision+1
        WHERE id=? AND revision=? AND ${marked}`).bind(id,revision,id,token),
      db.prepare(`UPDATE order_mail SET state='Stopped',recipient='',tracking='',detail='Order deleted'
        WHERE order_id=? AND state='Queued' AND ${marked}`).bind(id,id,token)
    ]);
    return result.meta.changes ? json({deleted:true}) : json({error:"Order changed or already deleted. Refresh orders."},409);
  }

  if (path === "/admin/orders" && request.method === "GET") {
    const { results } = await db.prepare(`SELECT id, ${displayNumber} AS order_number, created, status, subtotal, delivery_fee, revision,
      customer, phone, address, city, email, tracking_number, tentative_delivery_date, courier, payment,
      paid, lines, tracking_token, COALESCE((SELECT json_extract(changes,'$.after.delivery_time') FROM order_changes
        WHERE order_id=orders.id ORDER BY id DESC LIMIT 1),'') AS delivery_time FROM orders WHERE ${visibleOrder} ORDER BY created DESC`).all();
    const counts = await db.prepare(`SELECT COUNT(*) AS total,
      COUNT(CASE WHEN status NOT IN ('Delivered', 'Cancelled') THEN 1 END) AS pending FROM orders WHERE ${visibleOrder}`).first();
    const mail=await db.prepare("SELECT order_id,kind,state,detail FROM order_mail ORDER BY created").all();
    const byOrder=new Map(results.map(o=>[o.id,o]));
    for(const m of mail.results){
      const order=byOrder.get(m.order_id);
      if(order)(order.mail??=[]).push([m.kind,m.state,m.detail].filter(Boolean).join(" · "));
    }
    return json({ orders: results, choices:await choices(db), ...counts });
  }

  if (path === "/admin/orders" && request.method === "POST") {
    const order = await readJson(request);
    if (order.delivery_time !== undefined && (typeof order.delivery_time !== 'string' ||
        !/^(?:([01]\d|2[0-3]):[0-5]\d)?$/.test(order.delivery_time) ||
        (order.delivery_time && !order.tentative_delivery_date))) throw new InputError("Set a delivery date before adding a time.");
    if (typeof order.id !== "string" || !Number.isInteger(order.revision) ||
        !statuses.includes(order.status) || !payments.includes(order.payment) ||
        !validAmount(order.delivery_fee) || !(Number.isFinite(order.paid)&&order.paid>=0&&order.paid<=1000000&&Math.round(order.paid*100)/100===order.paid) ||
        typeof order.courier !== "string" || order.courier.length > 100 ||
        typeof order.tracking_number !== "string" || order.tracking_number.length > 100 ||
        typeof order.tentative_delivery_date !== "string" ||
        !/^(?:\d{4}-\d{2}-\d{2})?$/.test(order.tentative_delivery_date)) {
      throw new InputError("Check order status, payment and delivery details.");
    }
    return saveOrder(db,order);
  }
  if(path==="/admin/order-history" && request.method==="POST"){
    const {id}=await readJson(request);
    if(typeof id!=="string") throw new InputError("Invalid order.");
    const {results}=await db.prepare("SELECT created,actor,changes FROM order_changes WHERE order_id=? ORDER BY id DESC").bind(id).all();
    return json({history:results});
  }
  return null;
}
