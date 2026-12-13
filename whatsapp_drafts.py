"""Owner-configurable text for manual order messages."""
from datetime import date, datetime, timedelta, timezone
from html import escape
import re
from urllib.parse import urlencode

import messaging

PKT = timezone(timedelta(hours=5))
KEY = "whatsapp_draft_template"
DEFAULT = """Hi {customer},

Here's an update on your Mehrab order.

Order: {order_number}
Status: {status}
Order total: {total}
Order date and time: {order_datetime}
Delivery address: {delivery_address}
Tentative delivery date: {delivery_date}
{tracking}

Mehrab Essentials"""
LABELS = {
    "customer": "Customer name",
    "order_number": "Order number",
    "status": "Current order status",
    "subtotal": "Merchandise subtotal",
    "delivery_fee": "Saved delivery fee",
    "total": "Order total including delivery",
    "order_datetime": "Order date and time in Pakistan time",
    "delivery_address": "Delivery address and city",
    "delivery_date": "Tentative delivery date",
    "tracking": "Courier and tracking number when dispatched or delivered",
}
TOKEN = re.compile(r"\{([^{}]+)\}")


def load(con):
    row = con.execute("SELECT value FROM config WHERE key=?", (KEY,)).fetchone()
    return row[0] if row else DEFAULT


def save(con, form):
    if form.get("action") == "reset":
        con.execute("DELETE FROM config WHERE key=?", (KEY,))
        return
    template = form["template"].strip()
    if not 0 < len(template) <= 2000:
        raise ValueError("Enter a WhatsApp template of up to 2,000 characters.")
    unknown = sorted(set(TOKEN.findall(template)) - LABELS.keys())
    if unknown:
        raise ValueError("Unknown placeholders: " + ", ".join(unknown))
    leftover = TOKEN.sub("", template)
    if "{" in leftover or "}" in leftover:
        raise ValueError("Check the braces around your placeholders.")
    con.execute("""INSERT INTO config VALUES (?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value""", (KEY, template))


def editor(con, csrf):
    fields = "".join(f"<li><code>{{{key}}}</code> · {label}</li>" for key, label in LABELS.items())
    return f'''<section class="workspace card"><h2>WhatsApp message template</h2>
      <p>Write the draft that opens from an order. Use the placeholders below to fill in order details automatically.</p>
      <form method="post" action="/admin/messaging">{csrf}
      <label>Message template<textarea name="template" rows="14" maxlength="2000" required>{escape(load(con))}</textarea></label>
      <button>Save WhatsApp template</button>
      <button name="action" value="reset" formnovalidate>Restore default</button></form>
      <details><summary>Available placeholders</summary><ul>{fields}</ul></details></section>'''


def date_value(value):
    if not value:
        return ""
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            return date.fromisoformat(value).isoformat()
    except ValueError:
        pass
    raise ValueError("Enter a valid tentative delivery date.")


def render(order, template):
    try:
        placed = datetime.fromisoformat(order["created"])
        if placed.tzinfo is None:
            placed = placed.replace(tzinfo=timezone.utc)
        placed_label = placed.astimezone(PKT).strftime("%d %b %Y, %I:%M %p PKT")
    except (TypeError, ValueError):
        placed_label = "Not recorded"
    estimated = order["tentative_delivery_date"]
    tracking = ""
    if order["status"] in ("Dispatched", "Delivered") and order["tracking_number"]:
        courier = f" ({order['courier']})" if order["courier"] else ""
        tracking = f"Courier tracking number{courier}: {order['tracking_number']}"
    values = {
        "customer": order["customer"].strip() or "there",
        "order_number": order["id"],
        "status": "Received" if order["status"] == "New" else order["status"],
        "subtotal": f"PKR {order['subtotal']:,}",
        "delivery_fee": f"PKR {order['delivery_fee']:,}",
        "total": f"PKR {order['subtotal'] + order['delivery_fee']:,}",
        "order_datetime": placed_label,
        "delivery_address": ", ".join(filter(None, (order["address"].strip(), order["city"].strip()))),
        "delivery_date": date.fromisoformat(estimated).strftime("%d %b %Y") if estimated else "To be confirmed",
        "tracking": tracking,
    }
    if not tracking:
        template = "\n".join(line for line in template.splitlines() if line.strip() != "{tracking}")
    return TOKEN.sub(lambda match: values[match[1]], template).strip()


def button(order, template):
    try:
        number = messaging.address("sms", order["phone"]).lstrip("+")
    except ValueError:
        return '<p class="muted">WhatsApp unavailable. This order needs a valid customer phone number.</p>'
    query = urlencode({"text": render(order, template)})
    url = f"https://wa.me/{number}?{query}"
    return (f'<p><a class="order-whatsapp" href="{escape(url)}" target="_blank" rel="noopener noreferrer">'
            'Open WhatsApp</a></p>')
