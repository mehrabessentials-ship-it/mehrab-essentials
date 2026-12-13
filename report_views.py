"""Normalize authenticated order and expense records for the report builder."""
import json
import re
from datetime import date, datetime, timedelta, timezone

PAKISTAN = timezone(timedelta(hours=5))
SHEET_EPOCH = date(1899, 12, 30)


def report_date(value):
    if isinstance(value, (int, float)) and 1 <= value <= 100000:
        return (SHEET_EPOCH + timedelta(days=int(value))).isoformat()
    try:
        return date.fromisoformat(str(value)[:10]).isoformat()
    except ValueError:
        return ""


def number(value):
    if isinstance(value, (int, float)):
        return value
    cleaned = re.sub(r"\b(?:PKR|Rs\.?)\s*", "", str(value), flags=re.I).replace(",", "").strip()
    return float(cleaned) if re.fullmatch(r"-?\d+(?:\.\d+)?", cleaned) else 0


def label(value):
    return " ".join(str(value or "").split())


def data_for(snapshot, local_orders, aliases=None, names=None):
    aliases = aliases or {}
    names = names or {}
    local_ids = {r["id"].casefold() for r in local_orders}
    sales = []
    for row in snapshot["sales"]:
        order_id = label(row["Order ID"])
        if order_id.casefold() in local_ids:
            continue
        qty = number(row["Qty"])
        suit = label(row["Product / Color"])
        sku = aliases.get(suit.casefold(),"")
        sales.append({
            "source": "Control Center", "date": report_date(row["Date"]), "order": order_id,
            "customer": label(row["Customer Name"]), "suit": names.get(sku,suit), "sku": sku,
            "variant": label(row["Variant"]), "status": label(row["Order Status"]),
            "payment": label(row["Payment Status"]), "units": qty,
            "sales": qty * number(row["Selling Price / Suit"]),
            "delivery": number(row["Delivery Fee Charged"]), "discount": number(row["Discount"]),
            "received": number(row["Amount Received"]),
        })
    for order in local_orders:
        day = datetime.fromisoformat(order["created"]).astimezone(PAKISTAN).date().isoformat()
        for i, line in enumerate(json.loads(order["lines"])):
            sales.append({
                "source": "Local storefront", "date": day, "order": order["id"],
                "customer": label(order["customer"]), "suit": names.get(line["slug"], label(line["name"])), "sku": line["slug"],
                "variant": label(line["size"]), "status": order["status"],
                "payment": order["payment"], "units": line["qty"],
                "sales": line["qty"] * line["price"], "delivery": order["delivery_fee"] if i == 0 else 0,
                "discount": 0, "received": order["paid"] if i == 0 else 0,
            })
    expenses = [{"date": report_date(x["Date"]), "vendor": label(x["Expense / Vendor"]),
                 "category": label(x["Category"]), "type": label(x["Expense Type"]),
                 "amount": number(x["Amount (PKR)"])} for x in snapshot["expenses"]]
    return {"sales": sales, "expenses": expenses, "snapshotDate": snapshot["sourceModified"][:10]}


def content():
    return """<h1>Reports</h1>
      <p class="muted" id="report-source" role="status">Loading report data…</p>
      <section class="workspace">
        <form id="report-form" class="report-filters">
          <label>Data<select id="report-data"><option value="sales">Sales and orders</option><option value="expenses">Expenses</option></select></label>
          <label>Group by<select id="report-group"></select></label>
          <label>Measure<select id="report-metric"></select></label>
          <label>Chart<select id="report-chart"><option value="bar">Column</option><option value="horizontal">Horizontal bar</option><option value="line">Line</option><option value="doughnut">Doughnut</option><option value="table">Table only</option></select></label>
          <label>From<input id="report-from" type="date"></label>
          <label>To<input id="report-to" type="date"></label>
          <label class="sales-filter">Customer<select id="report-customer"></select></label>
          <label class="sales-filter">Suit<select id="report-suit"></select></label>
          <label class="sales-filter">Order status<select id="report-status"></select></label>
          <label class="sales-filter">Payment status<select id="report-payment"></select></label>
          <label class="sales-filter">Order source<select id="report-origin"></select></label>
          <label class="expense-filter" hidden>Expense category<select id="report-category"></select></label>
        </form>
      </section>
      <section class="workspace">
        <div class="section-title">
          <div><h2 id="report-title">Monthly sales</h2><p class="muted" id="report-summary" role="status"></p></div>
          <div class="export-actions"><button id="report-csv" disabled>Export CSV</button><button id="report-png" disabled>Save chart PNG</button></div>
        </div>
        <div id="report-canvas"><canvas id="chart" width="1100" height="490" role="img" aria-labelledby="report-title report-summary"></canvas></div>
        <div class="table-scroll"><table id="report-table"><thead><tr><th scope="col">Group</th><th scope="col">Value</th></tr></thead><tbody></tbody></table></div>
        <p class="muted" id="report-note"></p>
      </section>
      <script defer src="/reports.js"></script>"""
