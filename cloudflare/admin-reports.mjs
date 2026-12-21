import { visibleOrder } from "./order-editor.mjs";
import { InputError, json, readJson } from "./checkout.mjs";

const pakistanDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Karachi",
});
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function text(value, max = 150) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validDate(date) {
  return datePattern.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date;
}

function amount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100000000;
}

async function historicalSales(db) {
  const { results } = await db.prepare(`SELECT h.data FROM admin_sales_log h
    WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.id COLLATE NOCASE=h.order_id) AND NOT EXISTS(SELECT 1 FROM order_numbers WHERE number=h.order_id)
    ORDER BY json_extract(h.data,'$.date') DESC`).all();
  return results.map(row => JSON.parse(row.data));
}

function historicalRow(row) {
  if (!row || typeof row !== "object") throw new InputError("Check the Sales Log rows.");
  const fields = Object.fromEntries(
    ["date", "order", "line", "customer", "suit", "sku", "variant", "status", "payment"]
      .map(key => [key, text(row[key])]),
  );
  const amounts = Object.fromEntries(
    ["units", "sales", "delivery", "discount", "received"].map(key => [key, row[key] ?? 0]),
  );
  if (!validDate(fields.date) || !fields.order || !fields.line || !fields.suit ||
      !Number.isInteger(amounts.units) || amounts.units < 1 ||
      !Object.values(amounts).every(amount) || amounts.discount > amounts.sales) {
    throw new InputError("Each sale needs a valid date, order, line, suit, quantity and amounts.");
  }
  return { ...fields, ...amounts, source: "Historical sales log" };
}

export async function reportingAdmin(request, db, path) {
  if (path === "/admin/sales-log" && request.method === "GET") {
    return json({ sales: await historicalSales(db) });
  }
  if (path === "/admin/sales-log" && request.method === "POST") {
    const { rows } = await readJson(request);
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
      throw new InputError("Import between 1 and 100 sales rows at a time.");
    }
    const records = rows.map(historicalRow);
    const results = await db.batch(records.map(row => db.prepare(
      `INSERT INTO admin_sales_log(order_id,line_id,data)
       SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM orders WHERE id COLLATE NOCASE=?) AND NOT EXISTS(SELECT 1 FROM order_numbers WHERE number=?)
       ON CONFLICT(order_id,line_id) DO NOTHING`,
    ).bind(row.order, row.line, JSON.stringify(row), row.order,row.order)));
    const imported = results.reduce((sum, result) => sum + result.meta.changes, 0);
    return json({ imported, skipped: rows.length - imported });
  }
  if (path === "/admin/expenses" && request.method === "GET") {
    const { results } = await db.prepare("SELECT * FROM admin_expenses ORDER BY date DESC,id DESC").all();
    return json({ expenses: results });
  }
  if (path === "/admin/expenses" && request.method === "POST") {
    const body = await readJson(request);
    const { amount: value } = body;
    const date = text(body.date);
    const vendor = text(body.vendor);
    const category = text(body.category);
    const type = text(body.type);
    if (!validDate(date) || !vendor || !category || !Number.isInteger(value) || value <= 0 || !amount(value)) {
      throw new InputError("Enter a valid expense date, vendor, category and whole PKR amount.");
    }
    await db.prepare("INSERT INTO admin_expenses(date,vendor,category,type,amount) VALUES (?,?,?,?,?)")
      .bind(date, vendor, category, type, value).run();
    return json({ saved: true });
  }
  if (path === "/admin/reports/data" && request.method === "GET") {
    const [orders, expenseRows, sales] = await Promise.all([
      db.prepare(`SELECT COALESCE((SELECT number FROM order_numbers WHERE order_id=orders.id ORDER BY seq DESC LIMIT 1),orders.id) AS id,created,customer,status,payment,delivery_fee,paid,lines FROM orders WHERE ${visibleOrder}`).all(),
      db.prepare("SELECT date,vendor,category,type,amount FROM admin_expenses").all(),
      historicalSales(db),
    ]);
    for (const order of orders.results) {
      const day = new Date(order.created);
      const date = Number.isFinite(day.getTime()) ? pakistanDay.format(day) : "";
      for (const [index, line] of JSON.parse(order.lines).entries()) {
        const original = line.original_price ?? line.price;
        sales.push({
          source: line.source_row ? "Mehrab Control Center" : "Cloudflare storefront", date, order: order.id, customer: order.customer,
          suit: line.name || line.slug, sku: line.slug, variant: line.source_row ? line.name.split(" · ").at(-1) : line.meters ? line.meters+' m' : line.display_size||line.size,
          status: order.status, payment: order.payment, units: line.meters ? line.meters/4 : line.qty,
          meters:line.meters??(/unstitched/i.test(line.name||line.slug)?4*line.qty:0),
          sales: original * line.qty, discount: (original - line.price) * line.qty,
          delivery: index === 0 ? order.delivery_fee : 0, received: index === 0 ? order.paid : 0,
        });
      }
    }
    return json({ sales, expenses: expenseRows.results, sourceLabel: "Cloudflare storefront and imported sales" });
  }
  return null;
}

