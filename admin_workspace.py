"""Homepage publishing, stock adjustments and messaging status for the owner."""
from datetime import datetime, timedelta, timezone
from html import escape
import re

import messaging

PKT = timezone(timedelta(hours=5))
WEBSITE_FIELDS = ("announcement", "campaign_start", "campaign_end", "promo_popup")


def initialize(con):
    con.executescript("""
        CREATE TABLE IF NOT EXISTS stock_changes (
            id INTEGER PRIMARY KEY, pool TEXT NOT NULL, before_qty INTEGER NOT NULL,
            after_qty INTEGER NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL,
            created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    """)


def website_settings(con):
    values = dict.fromkeys(WEBSITE_FIELDS, "")
    values.update(dict(con.execute("""SELECT key,value FROM config
        WHERE key IN ('announcement','campaign_start','campaign_end','promo_popup')""")))
    return values


def campaign_visible(values):
    now = datetime.now(PKT).strftime("%Y-%m-%dT%H:%M")
    return ((not values["campaign_start"] or now >= values["campaign_start"]) and
            (not values["campaign_end"] or now < values["campaign_end"]))


def save_website(con, form):
    values = {key: form.get(key, "").strip() for key in WEBSITE_FIELDS}
    if len(values["announcement"]) > 160:
        raise ValueError("Use up to 160 characters for the announcement.")
    for key in ("campaign_start", "campaign_end"):
        if values[key]:
            values[key] = datetime.strptime(values[key], "%Y-%m-%dT%H:%M").strftime("%Y-%m-%dT%H:%M")
    start, end = values["campaign_start"], values["campaign_end"]
    if start and end and end <= start:
        raise ValueError("The end time must be after the start time.")
    values["promo_popup"] = "1" if values["promo_popup"] == "yes" else "0"
    con.executemany("""INSERT INTO config VALUES (?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value""", values.items())


def website(con, csrf, field):
    values = website_settings(con)
    checked = "checked" if values["promo_popup"] == "1" else ""
    return f'''<h1>Website</h1><p><a href="/admin/slides">Manage homepage slider</a> ·
      <a href="/" target="_blank" rel="noopener">View storefront</a> · <a href="/admin/products">Manage discount rates</a></p>
      <section class="workspace card"><h2>Announcement and promotion</h2>
      <form method="post">{csrf}
      {field("announcement", "Announcement bar text (optional)", values["announcement"], required=False)}
      <label class="slide-check"><input type="checkbox" name="promo_popup" value="yes" {checked}> Show sale popup</label>
      <p>This schedule applies to the announcement and promotional display. Store-wide pricing is managed under Products.</p>
      {field("campaign_start", "Show from (Pakistan time, optional)", values["campaign_start"], "datetime-local", False)}
      {field("campaign_end", "Hide from (Pakistan time, optional)", values["campaign_end"], "datetime-local", False)}
      <button>Publish settings</button></form></section>'''


def adjust_stock(con, form, actor, rupees):
    pool = form["name"].strip()
    reason = form.get("reason", "").strip()
    mode = form.get("mode", "set")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,49}", pool):
        raise ValueError("Enter a valid stock pool name.")
    if not reason or len(reason) > 160 or mode not in ("add", "set"):
        raise ValueError("Enter a reason up to 160 characters and select an adjustment type.")
    amount = rupees(form["quantity"])
    con.execute("BEGIN IMMEDIATE")
    row = con.execute("SELECT quantity FROM stock_pools WHERE name=?", (pool,)).fetchone()
    previous = row[0] if row else 0
    if form.get("previous") is not None and form["previous"] != str(previous):
        raise ValueError("Stock changed while you were editing. Reopen the stock screen to see the new quantity.")
    current = previous + amount if mode == "add" else amount
    if current > 1_000_000:
        raise ValueError("Stock cannot exceed 1,000,000.")
    con.execute("""INSERT INTO stock_pools(name,quantity) VALUES (?,?)
                  ON CONFLICT(name) DO UPDATE SET quantity=excluded.quantity""", (pool, current))
    if not row or current != previous:
        con.execute("""INSERT INTO stock_changes(pool,before_qty,after_qty,reason,actor)
                       VALUES (?,?,?,?,?)""", (pool, previous, current, reason, actor))


def stock_form(row, csrf, return_to="/admin/inventory"):
    name, qty = escape(row["name"], quote=True), row["quantity"]
    return f'''<details><summary>{name} · {qty} available</summary>
      <form method="post" action="/admin/inventory" data-stock-form>{csrf}
      <input type="hidden" name="name" value="{name}"><input type="hidden" name="previous" value="{qty}">
      <input type="hidden" name="return_to" value="{escape(return_to, quote=True)}">
      <label>Action<select name="mode"><option value="add">Add stock</option><option value="set">Set available stock</option></select></label>
      <label>Quantity<input name="quantity" type="number" min="0" max="1000000" step="1" required></label>
      <p data-stock-preview aria-live="polite">Current quantity: {qty}</p>
      <label>Reason<input name="reason" maxlength="160" required placeholder="e.g. Extra suit from remaining fabric"></label>
      <button>Save stock change</button></form></details>'''


def integrations(con, folder, table):
    try:
        email = messaging.configuration(folder, "email")
        email_ready = bool(email.get("api_key") and email.get("from"))
    except ValueError:
        email_ready = False
    latest = con.execute("""SELECT status FROM messages WHERE channel='email'
                          ORDER BY created DESC, rowid DESC LIMIT 1""").fetchone()
    rows = [
        ("Email", "Configured" if email_ready else "Setup needed", escape(latest[0]) if latest else "No sends yet"),
        ("WhatsApp", "Manual from Orders", "Check the conversation in WhatsApp"),
    ]
    return '<h1>Messaging settings</h1><p>Use Open WhatsApp on an order to open a prefilled chat.</p>' + table(
        ("Channel", "Setup", "Latest send result"), rows)
