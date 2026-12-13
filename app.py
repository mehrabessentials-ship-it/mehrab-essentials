"""Mehrab's local storefront and admin. Run on localhost with Python 3.10+."""
import getpass
from io import BytesIO
import hashlib
import hmac
import html
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from mimetypes import guess_type
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import admin_views
import report_views
import messaging
import commerce
import discounts
import hero_slides
import admin_workspace
import bulk_products
import policies
import whatsapp_drafts

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "storefront"
DATA = ROOT / "private"
DB = DATA / "mehrab.sqlite3"
CLOUD = bool(os.getenv("VERCEL") or os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL"))
PORT = int(os.environ.get("MEHRAB_PORT", "8080"))
ORIGINS = {f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"}
PAYMENT = ("Pending", "Paid", "Refunded")
STATUSES = ("New", "Confirmed", "Packed", "Dispatched", "Delivered", "Cancelled")
CATALOG = json.loads((ROOT / "catalog-source.json").read_text(encoding="utf-8"))
PRODUCTS = {p["slug"]: p for p in CATALOG}
MAX_MONEY = 1_000_000


@contextmanager
def database():
    if CLOUD:
        from cloud_database import connect
        with connect() as connection:
            yield connection
        return
    con = sqlite3.connect(DB, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        with con:
            yield con
    finally:
        con.close()


def initialize():
    if CLOUD:
        from cloud_database import prepare
        prepare(password_hash)
        return
    DATA.mkdir(exist_ok=True)
    with database() as con:
        con.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS products (
            slug TEXT PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL,
            sizes TEXT NOT NULL, available INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
            created TEXT NOT NULL, customer TEXT NOT NULL, phone TEXT NOT NULL,
            address TEXT NOT NULL, lines TEXT NOT NULL, subtotal INTEGER NOT NULL,
            initial_fee INTEGER NOT NULL, delivery_fee INTEGER NOT NULL,
            paid INTEGER NOT NULL DEFAULT 0, payment TEXT NOT NULL DEFAULT 'Pending',
            status TEXT NOT NULL DEFAULT 'New', revision INTEGER NOT NULL DEFAULT 1,
            synced_revision INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS messages (
            request_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, channel TEXT NOT NULL,
            template TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL,
            provider_reference TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS sessions (
            digest TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL
        );
        """)
        columns = {row["name"] for row in con.execute("PRAGMA table_info(orders)")}
        if "tentative_delivery_date" not in columns:
            con.execute("ALTER TABLE orders ADD COLUMN tentative_delivery_date TEXT NOT NULL DEFAULT ''")
        if "email" not in columns:
            con.execute("ALTER TABLE orders ADD COLUMN email TEXT NOT NULL DEFAULT ''")
        con.execute("""UPDATE messages SET status='Unconfirmed — check provider'
                       WHERE status='Sending' AND channel='whatsapp'""")
        con.execute("""UPDATE messages SET status='Cancelled — manual WhatsApp'
                       WHERE status='Queued' AND channel='whatsapp'""")
        con.executemany(
            "INSERT OR IGNORE INTO products VALUES (?, ?, ?, ?, ?)",
            ((p["slug"], p["name"], p["price"], json.dumps(p["sizes"]), int(p["inStock"])) for p in CATALOG)
        )
        if not con.execute("SELECT 1 FROM config WHERE key='password'").fetchone():
            while True:
                password = getpass.getpass("Create an admin password (at least 12 characters): ")
                if len(password) >= 12 and password == getpass.getpass("Repeat password: "):
                    break
                print("Use at least 12 characters and enter the same password twice.")
            salt = secrets.token_hex(16)
            con.execute("INSERT INTO config VALUES ('password', ?)", (salt + ":" + password_hash(password, salt),))
        commerce.initialize(con)
        discounts.initialize(con)
        hero_slides.initialize(con)
        admin_workspace.initialize(con)
        if "policy_version" not in columns:
            con.execute("ALTER TABLE orders ADD COLUMN policy_version TEXT NOT NULL DEFAULT ''")
        if "policy_accepted_at" not in columns:
            con.execute("ALTER TABLE orders ADD COLUMN policy_accepted_at TEXT NOT NULL DEFAULT ''")
        con.execute("INSERT OR IGNORE INTO config VALUES ('promo_popup','0')")
        # Existing stored quantities become local quantities. Keep pool assignments and orders.
        con.execute("UPDATE stock_pools SET sheet_label='',sheet_state='' WHERE sheet_label!=''")
        con.execute("UPDATE stock_holds SET sheet_counted=0 WHERE sheet_counted!=0")
        initial_fee = int(os.environ.get("MEHRAB_DELIVERY_FEE", "0"))
        if not 0 <= initial_fee <= MAX_MONEY:
            raise ValueError("MEHRAB_DELIVERY_FEE must be a non-negative whole rupee amount.")
        con.execute("INSERT OR IGNORE INTO config VALUES ('delivery_fee',?)", (str(initial_fee),))


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600_000).hex()


def esc(value):
    return html.escape(str(value), quote=True)


def money(value):
    return f"Rs {value:,}"


def rupees(value):
    if not re.fullmatch(r"\d{1,7}", str(value)) or int(value) > MAX_MONEY:
        raise ValueError("Enter a valid whole-rupee amount.")
    return int(value)


def options(values, current):
    return "".join(f'<option{" selected" if value == current else ""}>{esc(value)}</option>' for value in values)


def page(title, content, script="", materialize=False):
    framework = '<link rel="stylesheet" href="/admin-material.css">' if materialize else ""
    return f"""<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>{esc(title)} · Mehrab</title>{framework}<link rel="stylesheet" href="/admin.css">
    <header><a href="/">MEHRAB</a></header><main>{content}</main>{script}</html>"""


def dashboard(title, content, session, active):
    nav = (("/admin", "Orders"), ("/admin/history", "Sales Log"),
           ("/admin/expenses", "Expenses"), ("/admin/reports", "Reports"), ("/admin/products", "Products"), ("/admin/inventory", "Inventory"))
    if session["actor"] == "owner":
        nav += (("/admin/website", "Website"), ("/admin/messaging", "Messaging"), ("/admin/team", "Team"))
    else:
        nav = (("/admin", "Orders"),)
    links = "".join(
        f'<a href="{href}"{" aria-current=page" if active == href else ""}>{label}</a>'
        for href, label in nav
    )
    return page(title, f"""<div class="admin-shell">
      <aside class="admin-side"><a class="admin-brand" href="/admin">MEHRAB</a>
      <p>Store admin</p><nav aria-label="Admin navigation">{links}</nav>
      <a class="leave" href="/">Open storefront</a>
      <form method="post" action="/admin/logout">{token_field(session)}<button>Sign out</button></form>
      </aside><section class="admin-content">{content}</section></div>""", materialize=True).replace(
          '<header><a href="/">MEHRAB</a></header><main>', '<main class="admin-main">')


def field(name, label, value="", kind="text", required=True):
    return (f'<label>{esc(label)}<input name="{name}" type="{kind}" value="{esc(value)}"'
            f'{" required" if required else ""}></label>')


def token_field(session):
    return f'<input type="hidden" name="csrf" value="{session["csrf"]}">'


def order_form(order, session, whatsapp_template):
    total = order["subtotal"] + order["delivery_fee"]
    balance = total - order["paid"]
    lines = "".join(
        f'<li>{line["qty"]} × {esc(line["name"])} · {esc(line["size"])} · {money(line["price"])}</li>'
        for line in json.loads(order["lines"])
    )
    due = (f"Balance due {money(balance)}" if balance > 0 else
           f"Potential refund {money(-balance)}" if balance < 0 else "Balance settled")
    policy = (f'<p class="muted">Policies accepted · version {esc(order["policy_version"])} · '
              f'{esc(order["policy_accepted_at"][:16].replace("T", " "))} UTC</p>' if order["policy_version"] else "")
    sync = "Saved in Mehrab"
    next_status = {"New": "Confirmed", "Confirmed": "Packed", "Packed": "Dispatched", "Dispatched": "Delivered"}.get(order["status"])
    actions = {"Confirmed": "Confirm order", "Packed": "Mark packed", "Dispatched": "Mark dispatched", "Delivered": "Mark delivered"}
    next_button = f'<button name="advance" value="{next_status}">{actions[next_status]}</button>' if next_status else ""
    return f"""<a href="/admin">All orders</a><h1>{esc(order['id'])}</h1>
      <p>{esc(order['customer'])} · {esc(order['phone'])}</p>{whatsapp_drafts.button(order, whatsapp_template)}<p>{esc(order['address'])}{', '+esc(order['city']) if order['city'] else ''}</p>
      {policy}<ul>{lines}</ul><p>Subtotal {money(order['subtotal'])} · Delivery {money(order['delivery_fee'])}</p>
      <p><strong>Total {money(total)}</strong> · {due} · {sync}</p>
      <form method="post" action="/admin/orders/{esc(order['id'])}">
      {token_field(session)}
      <input type="hidden" name="revision" value="{order['revision']}">
      <label>Delivery fee<select name="fee_mode"><option value="keep">Keep current fee</option>
      <option value="default">Apply current delivery rules</option><option value="free">Free delivery</option><option value="custom">Custom fee</option></select></label>
      {field('custom_fee', 'Custom delivery fee (PKR)', kind='number', required=False)}
      <label>Order status<select name="status">{options(STATUSES,order['status'])}</select></label>
      <label>Payment status<select name="payment">{options(PAYMENT,order['payment'])}</select></label>
      {field('paid','Amount actually received (PKR)',order['paid'],'number')}
      {field('courier','Courier',order['courier'],required=False)}
      {field('tracking_number','Courier tracking number',order['tracking_number'],required=False)}
      {field('tentative_delivery_date','Tentative delivery date',order['tentative_delivery_date'],'date',False)}
      <p><a href="/track/{esc(order['tracking_token'])}">Open customer tracking page</a></p>
      <button>Save order</button> {next_button}</form>"""


def message_feedback(con, order_id, receipt):
    if not re.fullmatch(r"[0-9a-f]{32}", receipt):
        return ""
    result = con.execute("SELECT channel, status FROM messages WHERE order_id=? AND request_id=?",
                         (order_id, receipt)).fetchone()
    if not result:
        return ""
    labels = {
        "Accepted by provider": ("success", "Email accepted by Resend." if result["channel"] == "email"
                                 else "SMS accepted by the messaging provider."),
        "Rejected by provider": ("error", "The provider rejected the message. Check your provider dashboard."),
        "Configuration error": ("error", "Sending settings are incomplete or invalid."),
        "Unconfirmed — check provider": ("warning", "Send result is unconfirmed. Check the provider before retrying."),
        "Sending": ("warning", "Sending is in progress. Refresh to check the result."),
    }
    tone, detail = labels.get(result["status"], ("warning", "Check message history for the current status."))
    role = "status" if tone == "success" else "alert"
    return (f'<div class="message-toast {tone} z-depth-2"><span role="{role}">{esc(detail)}</span>'
            '<button type="button" aria-label="Dismiss notification" data-dismiss-message>×</button></div>'
            '<script defer src="/admin-messages.js"></script>')


def message_panel(con, order, session, receipt=""):
    feedback = message_feedback(con, order["id"], receipt)
    rows = con.execute("SELECT channel, template, status, created FROM messages WHERE order_id=? ORDER BY created DESC",
                       (order["id"],)).fetchall()
    history = admin_views.table(("Channel", "Message", "Result", "Time (UTC)"),
                                [(esc(row["channel"].upper()), esc(messaging.TEMPLATES.get(row["template"], row["template"])),
                                  esc(row["status"]), esc(row["created"][:16].replace("T", " "))) for row in rows])
    templates = "".join(f'<option value="{key}">{esc(label)}</option>' for key, label in messaging.TEMPLATES.items())
    setup = "" if messaging.setup_present(DATA) else '<p class="notice">Messaging providers are not configured. Setup instructions are in README.txt.</p>'
    return f"""<section class="workspace card" id="messages"><h2>Message customer</h2>{feedback}{setup}
      <p class="muted">Saved phone: {esc(order["phone"] or "—")} · Email: {esc(order["email"] or "—")}</p>
      <form method="post" action="/admin/orders/{esc(order["id"])}/messages">
      {token_field(session)}<input type="hidden" name="request_id" value="{secrets.token_hex(16)}">
      <label>Channel<select name="channel"><option value="email">Email</option><option value="sms">Text message (SMS)</option></select></label>
      <label>Message<select name="template"><option value="status">Order status</option>{templates.replace('<option value="status">Order status</option>', '')}</select></label>
      <label>Recipient override (optional)<input name="recipient" maxlength="254" placeholder="Leave blank to use the saved contact"></label>
      <label>Optional note<textarea name="note" maxlength="180"></textarea></label>
      <button class="btn">Send message</button></form><h3>Message history</h3>{history}</section>"""


class App(BaseHTTPRequestHandler):
    def send(self, status, body, content_type="text/html; charset=utf-8", headers=()):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data: https://res.cloudinary.com; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def redirect(self, location, cookie=None):
        headers = [("Location", location)]
        if cookie:
            headers.append(("Set-Cookie", cookie + ("; Secure" if CLOUD else "")))
        self.send(303, "", headers=headers)

    def error(self, message, status=400):
        self.send(status, page("Mehrab", f"<h1>{esc(message)}</h1><p><a href='/'>Storefront</a> · <a href='/admin'>Admin</a></p>"))

    def send_json(self, status, value):
        self.send(status, json.dumps(value), "application/json; charset=utf-8")

    def auth(self, con):
        try:
            jar = cookies.SimpleCookie(self.headers.get("Cookie", ""))
            value = jar["mehrab_session"].value
        except (KeyError, cookies.CookieError):
            return None
        digest = hashlib.sha256(value.encode()).hexdigest()
        return con.execute("SELECT * FROM sessions WHERE digest=? AND expires>?", (digest, int(time.time()))).fetchone()

    def do_GET(self):
        route = urlsplit(self.path).path
        if route == "/catalog.js":
            with database() as con:
                details = commerce.metadata(con, PRODUCTS)
                collections = dict(con.execute("SELECT slug,name FROM shop_collections ORDER BY name"))
                default_rate, product_rates = discounts.current(con)
                rows = con.execute("SELECT * FROM products").fetchall()
                stock = con.execute("""SELECT stock.slug,size,stock_pools.* FROM stock
                                     JOIN stock_pools ON stock.pool=stock_pools.name""").fetchall()
            known = {}
            for row in stock:
                known.setdefault(row["slug"], {})[row["size"]] = row["quantity"] if commerce.pool_ready(row,int(time.time())) else 0
            catalog = []
            for row in rows:
                sizes = json.loads(row["sizes"])
                quantities = known.get(row["slug"], {})
                keys = ["-"] if "unstitched" in details[row["slug"]].get("collectionSlugs",[]) or "unstitched" in details[row["slug"]]["name"].lower() else (sizes or ["-"])
                available = bool(row["available"]) and any(quantities.get(size,1) > 0 for size in keys)
                rate = product_rates.get(row["slug"],default_rate)
                catalog.append(dict(details[row["slug"]], name=row["name"], price=discounts.price(row["price"],rate),
                                    originalPrice=row["price"], discountPercent=rate/100, sizes=sizes,
                                    inStock=available, soldOutSizes=[size for size in sizes if quantities.get(size,1)==0]))
            self.send(200, "const catalog = " + json.dumps(catalog) + "; const adminCollections = " + json.dumps(collections) + ";", "text/javascript; charset=utf-8")
        elif route == "/":
            with database() as con:
                banners = hero_slides.slides(con, public=True)
                website = admin_workspace.website_settings(con)
                campaign_visible = admin_workspace.campaign_visible(website)
                popup_enabled = website["promo_popup"] == "1"
                rate, overrides = discounts.current(con)
                eligible = any(overrides.get(row["slug"], rate) == rate and discounts.price(row["price"],rate) < row["price"]
                               for row in con.execute("SELECT slug,price FROM products WHERE available=1"))
            markup = (SITE / "index.html").read_text(encoding="utf-8")
            start = markup.index("<!-- HERO_START -->")
            end = markup.index("<!-- HERO_END -->")
            controls = markup.split("<!-- HERO_CONTROLS_START -->")[1].split("<!-- HERO_CONTROLS_END -->")[0]
            markup = markup[:start] + hero_slides.render(banners, controls) + markup[end + len("<!-- HERO_END -->"):]
            if campaign_visible and website["announcement"]:
                markup = markup.replace("<!-- ANNOUNCEMENT -->",
                    f'<aside class="offer-strip">{esc(website["announcement"])}</aside>')
            if campaign_visible and rate and eligible:
                percent = discounts.format_rate(rate)
                campaign_title = "13 Rajab offer" if rate == 1300 else "Mehrab offer"
                markup = markup.replace("<!-- PROMO_BANNER -->", f"""
                    <aside class="offer-strip" data-rate="{rate}" aria-label="Current promotion">
                        <strong>{campaign_title}</strong><span>{percent}% off eligible pieces</span>
                        <a href="#shop" data-category="sale">Shop the offer</a>
                    </aside>""")
                if popup_enabled:
                    art = ('<img class="offer-art" src="/media/rajab-promotion.jpg" alt="13 Rajab campaign artwork">'
                           if rate == 1300 else "")
                    markup = markup.replace("<!-- PROMO_DIALOG -->", f"""
                        <dialog id="promo-modal" class="offer-dialog" aria-labelledby="offer-heading" data-rate="{rate}">
                            <button type="button" class="offer-close" aria-label="Close offer" autofocus>×</button>
                            {art}
                            <div class="offer-copy">
                                <img class="offer-brand" src="/media/mehrab-logo.png" alt="Mehrab Essentials">
                                <p>{campaign_title}</p><h2 id="offer-heading">{percent}% off</h2>
                                <p>On eligible Mehrab pieces. Sale prices are shown in the shop.</p>
                                <a href="#shop" class="cta" data-category="sale">Shop the offer</a>
                            </div>
                        </dialog>""")
            self.send(200, markup)
        elif re.fullmatch(r"/products/[a-z0-9-]+", route):
            slug = route.rsplit("/",1)[-1]
            with database() as con:
                product = con.execute("SELECT * FROM products WHERE slug=?", (slug,)).fetchone()
                detail = commerce.metadata(con, PRODUCTS).get(slug)
            if not product or not detail:
                return self.error("Product not found", 404)
            name = esc(product["name"])
            markup = (SITE / "product.html").read_text(encoding="utf-8").replace("__PRODUCT_NAME__", name)
            self.send(200, markup)
        elif route == "/stylist" or route.startswith(("/stylist/","/stylist.")):
            return self.error("Page not found", 404)
        elif route in policies.POLICIES:
            title = "Privacy Policy" if route == "/privacy" else "Terms and Conditions"
            self.send(200, page(title, policies.content(route)))
        elif route in ("/checkout", "/checkout.html"):
            checkout = (SITE / "checkout.html").read_text(encoding="utf-8")
            self.send(200, checkout.replace("__POLICY_VERSION__", policies.VERSION))
        elif route == "/checkout/fee":
            query = parse_qs(urlsplit(self.path).query)
            city = query.get("city", [""])[0].strip()
            try:
                subtotal = int(query.get("subtotal", ["0"])[0])
            except ValueError:
                return self.send_json(400, {"error": "Invalid subtotal."})
            with database() as con:
                fee = commerce.delivery(con, city, subtotal)
            self.send_json(200, {"fee": fee})
        elif re.fullmatch(r"/track/[A-Za-z0-9_-]{32}", route):
            with database() as con:
                order = con.execute("SELECT id,status,courier,tracking_number FROM orders WHERE tracking_token=?",
                                    (route.rsplit("/",1)[-1],)).fetchone()
            if not order:
                return self.error("Tracking link not found", 404)
            self.send(200, page("Track order", f"""<h1>Track your order</h1>
                <p>{esc(order['id'])}</p><p>Status <strong>{esc(order['status'])}</strong></p>
                <p>Courier {esc(order['courier'] or 'Not assigned')}</p>
                <p>Tracking number {esc(order['tracking_number'] or 'Not available yet')}</p>
                <p><a href="/#shop">Continue shopping</a></p>"""))
        elif route == "/admin/login":
            self.send(200, page("Admin login", "<h1>Admin login</h1><form method='post'>"
                                + field("username", "Username", "owner") + field("password", "Admin password", kind="password")
                                + "<button>Sign in</button></form>"))
        elif route == "/admin" or route.startswith("/admin/"):
            with database() as con:
                session = self.auth(con)
                if not session:
                    return self.redirect("/admin/login")
                if session["actor"] != "owner" and route not in ("/admin",) and not re.fullmatch(r"/admin/orders/MEH-[A-F0-9]+",route):
                    return self.error("Owner access is required.", 403)
                self.admin_page(con, route, session)
        else:
            asset = (SITE / route.lstrip("/")).resolve() if route != "/" else SITE / "index.html"
            if not asset.is_relative_to(SITE) or not asset.is_file() or asset.suffix.lower() not in {
                ".html", ".js", ".css", ".jpg", ".jpeg", ".png", ".webp", ".woff2"
            }:
                return self.error("Page not found", 404)
            self.send(200, asset.read_bytes(), guess_type(asset)[0] or "application/octet-stream")

    def admin_page(self, con, route, session):
        csrf = token_field(session)
        snapshot_path = DATA / "control-center.json"
        snapshot = admin_views.load_snapshot(snapshot_path)
        local_ids = {row[0].casefold() for row in con.execute("SELECT id FROM orders")}
        snapshot["sales"] = [row for row in snapshot["sales"]
                             if str(row["Order ID"]).strip().casefold() not in local_ids]
        snapshot_notice = ("" if snapshot_path.is_file() else
                           '<p class="notice">Control Center history is missing. Copy private/control-center.json from the Admin update into this installation.</p>')
        query = parse_qs(urlsplit(self.path).query).get("q", [""])[0].strip()[:100]
        if route == "/admin":
            orders = con.execute("SELECT * FROM orders ORDER BY created DESC").fetchall()
            fee = con.execute("SELECT value FROM config WHERE key='delivery_fee'").fetchone()[0]
            city_fees = json.loads(con.execute("SELECT value FROM config WHERE key='city_fees'").fetchone()[0])
            rules = "\n".join(f"{city}={rate}" for city, rate in city_fees.items())
            threshold = con.execute("SELECT value FROM config WHERE key='free_threshold'").fetchone()[0]
            rows = [
                (f'<a href="/admin/orders/{r["id"]}">{r["id"]}</a>', esc(r["customer"]),
                 f'<span class="pill">{esc(r["status"])}</span>', esc(r["payment"]),
                 money(r["subtotal"] + r["delivery_fee"]))
                for r in orders
                if not query or any(query.casefold() in str(r[key]).casefold()
                                    for key in ("id", "customer", "status", "payment"))
            ]
            pending = sum(r["status"] not in ("Delivered", "Cancelled") for r in orders)
            summary = f"""<div class="summary">
              <div class="z-depth-1"><span>Storefront orders</span><strong>{len(orders)}</strong></div>
              <div class="z-depth-1"><span>To fulfil</span><strong>{pending}</strong></div>
              <a class="z-depth-1" href="/admin/history"><span>Historical Sales Log orders</span><strong>{len(admin_views.grouped(snapshot))}</strong></a>
              </div>"""
            listing = admin_views.table(("Order", "Customer", "Status", "Payment", "Total"), rows)
            content = f"""<h1>Orders</h1>{snapshot_notice}{summary}
              <section class="workspace card"><div class="section-title"><h2>Storefront orders</h2>
              {admin_views.search_box(query, 'Order ID, customer or status')}</div>{listing}</section>
              <section class="workspace card"><h2>Checkout settings</h2><form method="post" action="/admin/settings">{csrf}
              {field('fee','Default delivery fee for new orders (PKR)',fee,'number')}<label>City fees (one per line, e.g. Karachi=250)<textarea name="city_fees" rows="5">{esc(rules)}</textarea></label>
              {field('free_threshold','Free delivery above this subtotal (PKR, 0 disables)',threshold,'number')}<button>Save delivery rules</button></form></section>"""
            self.send(200, dashboard("Orders", content, session, "/admin"))
        elif route == "/admin/team":
            names = con.execute("SELECT username FROM staff ORDER BY username").fetchall()
            rows = [(esc(r["username"]),) for r in names]
            content = f"""<h1>Team</h1>{admin_views.table(("Username",),rows)}
              <form method="post">{csrf}{field('username','Staff username')}
              {field('password','Password (12 characters minimum)',kind='password',required=False)}
              <label>Action<select name="action"><option value="save">Create or reset login</option><option value="remove">Remove login</option></select></label>
              <button>Save team member</button></form>"""
            self.send(200, dashboard("Team",content,session,route))
        elif route == "/admin/aliases":
            aliases = con.execute("SELECT label,slug FROM product_aliases ORDER BY label").fetchall()
            catalog = commerce.metadata(con,PRODUCTS)
            rules = "\n".join(f'{r["label"]}={r["slug"]}' for r in aliases)
            content = f"""<h1>Sales Log product mapping</h1><p>One historical label=product SKU per line.</p>
              <form method="post">{csrf}<label>Mappings<textarea rows="12" name="aliases">{esc(rules)}</textarea></label>
              <button>Save mappings</button></form>""" + admin_views.table(("Product SKU","Product"),[(esc(slug),esc(v["name"])) for slug,v in catalog.items()])
            self.send(200,dashboard("Product mapping", content, session, "/admin/reports"))
        elif route == "/admin/reports":
            self.send(200, dashboard("Reports", snapshot_notice + '<p><a href="/admin/aliases">Map historical product labels to SKUs</a></p>' + report_views.content(), session, "/admin/reports"))
        elif route == "/admin/reports/data":
            orders = con.execute("SELECT * FROM orders ORDER BY created").fetchall()
            aliases = dict(con.execute("SELECT label,slug FROM product_aliases"))
            names = dict(con.execute("SELECT slug,name FROM products"))
            self.send_json(200, report_views.data_for(snapshot, orders, aliases, names))
        elif route == "/admin/history" or route == "/admin/expenses":
            history = route == "/admin/history"
            title = "Sales Log" if history else "Expenses"
            updated = esc(snapshot["sourceModified"][:10] or "—")
            results = (admin_views.history(snapshot, query.casefold()) if history
                       else admin_views.expenses(snapshot, query.casefold()))
            content = f"""<h1>{title}</h1>{snapshot_notice}<p class="muted">Control Center snapshot · {updated}</p>
              <section class="workspace card">{admin_views.search_box(query, 'Search '+title.lower())}{results}</section>"""
            self.send(200, dashboard(title, content, session, route))
        elif route.startswith("/admin/history/"):
            content = admin_views.historic_order(snapshot, unquote(route.removeprefix("/admin/history/")))
            if not content:
                return self.error("Historical order not found", 404)
            self.send(200, dashboard("Sales Log order", content, session, "/admin/history"))
        elif route == "/admin/inventory":
            pools = con.execute("SELECT name,quantity FROM stock_pools ORDER BY name").fetchall()
            listing = "".join(admin_workspace.stock_form(pool, csrf) for pool in pools
                              if query.casefold() in pool["name"].casefold())
            changes = con.execute("SELECT * FROM stock_changes ORDER BY id DESC LIMIT 30")
            history = admin_views.table(("Pool", "Before", "After", "Reason", "By", "Time (UTC)"),
                [(esc(row["pool"]), row["before_qty"], row["after_qty"], esc(row["reason"]), esc(row["actor"]),
                  esc(row["created"])) for row in changes])
            content = f"""<h1>Inventory</h1><p>Products sharing fabric can use one pool.</p>
                <section class="workspace card">{admin_views.search_box(query, 'Search stock pool')}{listing}</section>
                <section class="workspace card"><h2>Create or set stock pool</h2>
                <form method="post">{csrf}{field('name','Stock pool name')}
                {field('quantity','Available quantity',kind='number')}{field('reason','Reason')}
                <button>Save stock pool</button></form></section>
                <section class="workspace card"><h2>Recent adjustments</h2>{history}</section>
                <script defer src="/admin-stock.js"></script>"""
            self.send(200, dashboard("Inventory", content, session, route))
        elif route == "/admin/website":
            self.send(200, dashboard("Website", admin_workspace.website(con, csrf, field), session, route))
        elif route == "/admin/messaging":
            self.send(200, dashboard("Messaging", admin_workspace.integrations(con, DATA, admin_views.table) + whatsapp_drafts.editor(con, csrf), session, route))
        elif route == "/admin/products-template.csv":
            self.send(200, bulk_products.TEMPLATE, "text/csv; charset=utf-8")
        elif route == "/admin/bulk-products":
            saved = parse_qs(urlsplit(self.path).query).get("saved", [""])[0][:3]
            self.send(200, dashboard("Bulk product upload", bulk_products.page(csrf, saved=saved), session, "/admin/products"))
        elif route == hero_slides.ROUTE:
            self.send(200, dashboard("Homepage slider", hero_slides.admin(con, csrf, field), session, "/admin/website"))
        elif route == "/admin/catalog":
            collections = dict(con.execute("SELECT slug,name FROM shop_collections ORDER BY name"))
            rules = "\n".join(f"{key}={value}" for key,value in collections.items())
            page_content = f"""<h1>Catalog settings</h1>
              <form method="post">{csrf}<label>Custom collections (slug=Display name)
              <textarea name="collections" rows="6">{esc(rules)}</textarea></label><button>Save collections</button></form>"""
            self.send(200, dashboard("Catalog settings", page_content, session, "/admin/products"))
        elif route == "/admin/products":
            rows = con.execute("SELECT * FROM products ORDER BY name").fetchall()
            default_rate, product_rates = discounts.current(con)
            groups = {}
            for row in rows:
                if query and query.casefold() not in (row["name"] + (" Charcoal" if discounts.group(row["slug"]) == "mehrab-smoky-grey" else "")).casefold():
                    continue
                rate = product_rates.get(row["slug"],default_rate)
                price = discounts.price(row["price"],rate)
                promotion = f" · {discounts.format_rate(rate)}% off" if rate else ""
                key = discounts.group(row["slug"])
                groups.setdefault(key, []).append(f'<li><a href="/admin/products/{row["slug"]}">{esc(row["name"])}</a> · {money(price)}{promotion}</li>')
            links = [f'<details class="product-group"><summary>{esc("Charcoal" if key == "mehrab-smoky-grey" else key.removeprefix("mehrab-").replace("-", " ").title())}</summary>'
                     f'<p><a href="/admin/product-group/{key}">Manage variants and stock</a></p><ul>{"".join(items)}</ul></details>'
                     for key, items in groups.items()]
            bulk = f"""<section class="workspace card"><h2>Store-wide discount</h2>
                  <form method="post" action="/admin/discounts">{csrf}
                  <label>Discount percentage<input name="rate" type="number" min="0" max="100" step="0.01"
                      value="{discounts.format_rate(default_rate)}" required></label>
                  <p>Use 0 to turn off the store-wide discount. Product overrides take precedence.</p>
                  <label><span><input type="checkbox" name="clear_overrides" value="yes"> Replace all product overrides with this rate</span></label>
                  <p>Manage the popup under <a href="/admin/website">Website</a>.</p>
                  <button>Save store-wide discount</button></form></section>"""
            body = ('<h1>Products</h1><a href="/admin/products/new">Add product</a> · '
                    '<a href="/admin/bulk-products">Bulk upload</a> · <a href="/admin/catalog">Catalog settings</a>' + bulk
                    + admin_views.search_box(query, "Search color or product")
                    + '<section class="workspace card">' + ("".join(links) or "<p>No products found.</p>") + '</section>')
            self.send(200,dashboard("Products",body,session,"/admin/products"))
        elif route.startswith("/admin/product-group/"):
            key = route.rsplit("/", 1)[-1]
            variants = [row for row in con.execute("SELECT * FROM products ORDER BY name")
                        if discounts.group(row["slug"]) == key]
            if not variants:
                return self.error("Product group not found.", 404)
            details = commerce.metadata(con, PRODUCTS)
            panels = []
            for row in variants:
                slug = row["slug"]
                image = details[slug]["images"][0].removeprefix("/")
                image = image if image.startswith("https://") else "/" + image
                pools = con.execute("""SELECT p.name,p.quantity,GROUP_CONCAT(s.size, ', ') AS sizes
                    FROM stock s JOIN stock_pools p ON s.pool=p.name WHERE s.slug=?
                    GROUP BY p.name,p.quantity ORDER BY p.name""", (slug,)).fetchall()
                values = ", ".join(json.loads(row["sizes"]))
                stock = "".join(f'<p>Sizes: {esc(pool["sizes"])}</p>{admin_workspace.stock_form(pool, csrf, route)}' for pool in pools)
                if not stock:
                    stock = f"""<form method="post" action="/admin/product-stock">{csrf}
                      <input type="hidden" name="slug" value="{esc(slug)}">
                      {field("quantity", "Stock to start with (shared across this variant’s sizes)", kind="number")}
                      {field("reason", "Reason")}<button>Start tracking stock</button></form>"""
                panels.append(f"""<section class="workspace card"><h2>{esc(row['name'])}</h2>
                  <img class="slide-preview" src="{esc(image)}" alt="">
                  <form method="post" action="/admin/product-quick">{csrf}
                  <input type="hidden" name="slug" value="{esc(slug)}">
                  {field('price','Price (PKR)',row['price'],'number')}{field('sizes','Sizes, comma separated',values,required=False)}
                  <label>Availability<select name="available">{options(('Available','Unavailable'),'Available' if row['available'] else 'Unavailable')}</select></label>
                  <label>Replace photo<input type="file" accept="image/jpeg,image/png,image/webp" data-photo-input></label>
                  <input type="hidden" name="photo_data"><button>Save variant</button></form>
                  <p><a href="/admin/products/{slug}">Full product settings</a></p><h3>Stock</h3>{stock}</section>""")
            title = "Charcoal" if key == "mehrab-smoky-grey" else key.removeprefix("mehrab-").replace("-", " ").title()
            body = f'<a href="/admin/products">All products</a><h1>{esc(title)}</h1>' + "".join(panels)
            body += '<script defer src="/admin-photo.js"></script><script defer src="/admin-stock.js"></script>'
            self.send(200, dashboard(title, body, session, "/admin/products"))
        elif route.startswith("/admin/products/"):
            slug = route.rsplit("/",1)[-1]
            creating = slug == "new"
            row = con.execute("SELECT * FROM products WHERE slug=?", (slug,)).fetchone()
            if not row and not creating:
                return self.error("Product not found", 404)
            row = row or {"name":"","price":0,"sizes":"[]","available":1}
            detail = commerce.metadata(con, PRODUCTS).get(slug, {})
            assigned = con.execute("SELECT size,pool FROM stock WHERE slug=? ORDER BY size", (slug,)).fetchall()
            rules = "\n".join(f'{r["size"]}={r["pool"]}' for r in assigned)
            collection = "unstitched" if "unstitched" in detail.get("collectionSlugs",[]) else "ready"
            custom = {row[0] for row in con.execute("SELECT slug FROM shop_collections")}
            default_rate, product_rates = discounts.current(con)
            assigned_collections = ", ".join(x.removeprefix("custom-") for x in detail.get("collectionSlugs",[])
                                             if x.removeprefix("custom-") in custom and x.startswith("custom-"))
            self.send(200, dashboard("Edit product", f"""<a href="/admin/products">All products</a><h1>{"Add product" if creating else "Edit product"}</h1>
                <form method="post">{csrf}{field('name','Product name',row['name'])}
                {field('price','Original price (PKR)',row['price'],'number')}
                <label>Product discount percentage<input name="discount_rate" type="number" min="0" max="100" step="0.01"
                    value="{discounts.format_rate(product_rates.get(slug))}" placeholder="Use store-wide rate"></label>
                <p>Blank uses the store-wide rate ({discounts.format_rate(default_rate)}%). Enter 0 to exclude this product.</p>
                <label><span><input type="checkbox" name="all_collars" value="yes"> Apply this discount to all collars of this suit</span></label>
                {field('sizes','Sizes, comma separated',', '.join(json.loads(row['sizes'])),required=False)}
                {field('fabric','Fabric',detail.get('fabric',''),required=False)}
                <label>Collection<select name="collection">
                <option value="ready" {"selected" if collection == "ready" else ""}>Ready to wear</option>
                <option value="unstitched" {"selected" if collection == "unstitched" else ""}>Unstitched</option>
                </select></label>
                {field('custom_collections','Custom collections (comma-separated slugs)',assigned_collections,required=False)}
                <label>Description<textarea name="description" maxlength="2000">{esc(detail.get('description',''))}</textarea></label>
                <label>Primary photo<input type="file" accept="image/jpeg,image/png,image/webp" data-photo-input {"required" if creating else ""}></label>
                <input type="hidden" name="photo_data">
                <label>Availability<select name="available">{options(('Available','Unavailable'),'Available' if row['available'] else 'Unavailable')}</select></label>
                <label>Stock pool mapping (size=pool, use - for unstitched or one-size)<textarea name="stock_rules" rows="4">{esc(rules)}</textarea></label>
                <button>Save product</button></form><script defer src="/admin-photo.js"></script>""", session, "/admin/products"))
        elif route.startswith("/admin/orders/"):
            order = con.execute("SELECT * FROM orders WHERE id=?", (route.rsplit("/", 1)[-1],)).fetchone()
            if not order:
                return self.error("Order not found", 404)
            receipt = parse_qs(urlsplit(self.path).query).get("message", [""])[0]
            audit = con.execute("SELECT created,changes,actor FROM order_changes WHERE order_id=? ORDER BY id DESC", (order["id"],)).fetchall()
            change_log = '<section class="workspace card"><h2>Order change history</h2>' + admin_views.table(
                ("Time (UTC)", "Changed by", "Changes"), [(esc(r["created"]), esc(r["actor"]), esc(r["changes"])) for r in audit]) + "</section>"
            self.send(200, dashboard("Order", order_form(order, session, whatsapp_drafts.load(con)) + message_panel(con, order, session, receipt) + change_log, session, "/admin"))
        else:
            self.error("Page not found", 404)

    def do_POST(self):
        if self.headers.get("Origin") not in getattr(self, "allowed_origins", ORIGINS):
            return self.error("Open the storefront or admin at its configured address before submitting.", 403)
        route = urlsplit(self.path).path
        try:
            length = int(self.headers.get("Content-Length", "0"))
            max_length = 12_500_000 if route in (hero_slides.ROUTE, "/admin/bulk-products", "/admin/product-quick") or route.startswith("/admin/products/") else 32768
            if not 0 < length <= max_length:
                raise ValueError("Invalid form size.")
            raw = self.rfile.read(length).decode()
            if route == "/checkout":
                try:
                    return self.checkout(json.loads(raw))
                except (ValueError, TypeError, KeyError, AttributeError) as error:
                    return self.send_json(400, {"error": str(error) if isinstance(error, ValueError) else "Invalid order."})
            form = {k: v[0] for k, v in parse_qs(raw, keep_blank_values=True, max_num_fields=24).items()}
            with database() as con:
                if route == "/admin/login":
                    return self.login(con, form)
                session = self.auth(con)
                if not session or not hmac.compare_digest(form.get("csrf", ""), session["csrf"]):
                    return self.error("Sign in again before saving.", 403)
                if session["actor"] != "owner" and route != "/admin/logout" and not re.fullmatch(r"/admin/orders/MEH-[A-F0-9]+(?:/messages)?",route):
                    return self.error("Owner access is required.", 403)
                if re.fullmatch(r"/admin/orders/MEH-[A-F0-9]+/messages", route):
                    return self.send_order_message(con, route.split("/")[3], form)
                self.admin_post(con, route, form, session)
        except (ValueError, KeyError) as error:
            self.error(str(error) if isinstance(error, ValueError) else "Required field missing.")

    def send_order_message(self, con, order_id, form):
        route = f"/admin/orders/{order_id}"
        order = con.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone()
        if not order:
            return self.error("Order not found", 404)
        channel, template = form["channel"], form["template"]
        nonce = form["request_id"]
        note = form.get("note", "").strip()
        if channel not in ("email", "sms") or template not in messaging.TEMPLATES:
            raise ValueError("Select a valid channel and template.")
        if not re.fullmatch(r"[0-9a-f]{32}", nonce) or len(note) > 180:
            raise ValueError("Reopen the order and enter a note of at most 180 characters.")
        receipt_url = f"{route}?message={nonce}#messages"
        if con.execute("SELECT 1 FROM messages WHERE request_id=?", (nonce,)).fetchone():
            return self.redirect(receipt_url)
        config = messaging.configuration(DATA, channel)
        fallback = order["email"] if channel == "email" else order["phone"]
        recipient = messaging.address(channel, form.get("recipient", "").strip() or fallback)
        subject, body = messaging.compose(order, template, note)
        reserved = con.execute("""INSERT OR IGNORE INTO messages
            (request_id, order_id, channel, template, status, created) VALUES (?, ?, ?, ?, ?, ?)""",
            (nonce, order_id, channel, template, "Sending", datetime.now(timezone.utc).isoformat()))
        con.commit()
        if not reserved.rowcount:
            return self.redirect(receipt_url)
        reference = ""
        try:
            reference = messaging.send(channel, config, recipient, subject, body, nonce)
            status = "Accepted by provider"
        except messaging.ProviderRejected:
            status = "Rejected by provider"
        except (ValueError, KeyError):
            status = "Configuration error"
        except Exception as error:
            # A timeout may follow acceptance. Never auto-resend an uncertain message.
            status = "Unconfirmed — check provider"
            print("Messaging error:", type(error).__name__)
        con.execute("UPDATE messages SET status=?, provider_reference=? WHERE request_id=?",
                    (status, reference, nonce))
        con.commit()
        return self.redirect(receipt_url)

    def login(self, con, form):
        actor = form.get("username", "owner").strip().casefold()
        row = (con.execute("SELECT value FROM config WHERE key='password'").fetchone() if actor=="owner"
               else con.execute("SELECT credential FROM staff WHERE username=?", (actor,)).fetchone())
        salt, expected = row[0].split(":") if row else ("0"*32, "0"*64)
        if not hmac.compare_digest(password_hash(form.get("password",""), salt), expected) or not row:
            time.sleep(.7)
            return self.send(401, page("Admin login", '<p>Incorrect password.</p><a href="/admin/login">Try again</a>'))
        value = secrets.token_urlsafe(32)
        con.execute("DELETE FROM sessions WHERE expires<=?", (int(time.time()),))
        con.execute("INSERT INTO sessions(digest,csrf,expires,actor) VALUES (?, ?, ?, ?)", (hashlib.sha256(value.encode()).hexdigest(),
                    secrets.token_urlsafe(32), int(time.time() + 8 * 3600), actor))
        con.commit()
        self.redirect("/admin", f"mehrab_session={value}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=28800")

    def admin_post(self, con, route, form, session):
        if route == "/admin/logout":
            con.execute("DELETE FROM sessions WHERE digest=?", (session["digest"],))
            con.commit()
            return self.redirect("/admin/login", "mehrab_session=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0")
        if route == "/admin/team":
            actor = form["username"].strip().casefold()
            if actor == "owner" or not re.fullmatch(r"[a-z0-9._-]{3,40}",actor):
                raise ValueError("Choose a staff username of 3 to 40 letters, numbers, dots, underscores or dashes.")
            if form["action"] == "remove":
                con.execute("DELETE FROM staff WHERE username=?", (actor,))
            elif form["action"] == "save" and 12 <= len(form["password"]) <= 250:
                salt = secrets.token_hex(16)
                con.execute("INSERT INTO staff VALUES (?,?) ON CONFLICT(username) DO UPDATE SET credential=excluded.credential",
                            (actor, salt+":"+password_hash(form["password"],salt)))
            else:
                raise ValueError("Enter a password of at least 12 characters.")
            con.execute("DELETE FROM sessions WHERE actor=?", (actor,))
            con.commit()
            return self.redirect(route)
        if route == "/admin/aliases":
            rows = {}
            known = commerce.metadata(con, PRODUCTS)
            for line in filter(None, map(str.strip,form.get("aliases","").splitlines())):
                label, sep, slug = map(str.strip,line.partition("="))
                if not label or not sep or slug not in known:
                    raise ValueError("Use one valid historical label=SKU mapping per line.")
                rows[" ".join(label.casefold().split())]=slug
            con.execute("DELETE FROM product_aliases")
            con.executemany("INSERT INTO product_aliases VALUES (?,?)",rows.items())
            con.commit()
            return self.redirect(route)
        if route == "/admin/settings":
            city_fees = {}
            for line in filter(None, map(str.strip, form.get("city_fees","").splitlines())):
                city, sep, value = map(str.strip, line.partition("="))
                if not sep or not city or len(city) > 60:
                    raise ValueError("Use one City=fee rule per line.")
                city_fees[city.casefold()] = rupees(value)
            con.executemany("UPDATE config SET value=? WHERE key=?", ((str(rupees(form["fee"])), "delivery_fee"),
                (json.dumps(city_fees), "city_fees"), (str(rupees(form.get("free_threshold","0"))), "free_threshold")))
            con.commit()
            return self.redirect("/admin")
        if route == "/admin/discounts":
            rate = discounts.parse(form["rate"])
            con.execute("UPDATE config SET value=? WHERE key='store_discount'",(str(rate),))
            if form.get("clear_overrides") == "yes":
                con.execute("DELETE FROM product_discounts")
            con.commit()
            return self.redirect("/admin/products")
        if route == hero_slides.ROUTE:
            ident = parse_qs(urlsplit(self.path).query).get("slide", [""])[0]
            hero_slides.save(con, ident, form, SITE, DATA / "cloudinary.json")
            con.commit()
            return self.redirect(route)
        if route == "/admin/catalog":
            entries = {}
            for line in filter(None,map(str.strip,form["collections"].splitlines())):
                key, sep, name = map(str.strip,line.partition("="))
                if not sep or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,39}",key) or not 0 < len(name) <= 80:
                    raise ValueError("Use one lowercase collection-slug=Display name per line.")
                entries[key]=name
            con.execute("DELETE FROM shop_collections")
            con.executemany("INSERT INTO shop_collections VALUES (?,?)",entries.items())
            con.commit()
            return self.redirect(route)
        if route == "/admin/messaging":
            whatsapp_drafts.save(con, form)
            con.commit()
            return self.redirect(route)
        if route == "/admin/website":
            admin_workspace.save_website(con, form)
            con.commit()
            return self.redirect(route)
        if route == "/admin/bulk-products":
            if form.get("action") == "apply":
                con.execute("BEGIN IMMEDIATE")
            products, errors = bulk_products.validate(con, PRODUCTS, SITE, form["sheet"], form["extension"])
            if not errors and form.get("action") == "apply":
                bulk_products.apply(con, products)
                con.commit()
                return self.redirect(f"{route}?saved={len(products)}")
            body = bulk_products.page(token_field(session), products, errors, form["sheet"], form["extension"])
            return self.send(400 if errors else 200, dashboard("Bulk product upload", body, session, "/admin/products"))
        if route == "/admin/inventory":
            admin_workspace.adjust_stock(con, form, session["actor"], rupees)
            con.commit()
            destination = form.get("return_to", route)
            return self.redirect(destination if re.fullmatch(r"/admin/product-group/[a-z0-9-]+", destination) else route)
        if route in ("/admin/product-stock", "/admin/product-quick"):
            slug = form["slug"]
            if route == "/admin/product-quick":
                con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT * FROM products WHERE slug=?", (slug,)).fetchone()
            if not row:
                return self.error("Product not found", 404)
            detail = commerce.metadata(con, PRODUCTS)[slug]
            if route == "/admin/product-stock":
                pool = "Product " + hashlib.sha256(slug.encode()).hexdigest()[:16]
                admin_workspace.adjust_stock(con, dict(form, name=pool, previous="0"), session["actor"], rupees)
                if con.execute("SELECT 1 FROM stock WHERE slug=?", (slug,)).fetchone():
                    raise ValueError("This product already has stock mappings. Refresh the product group.")
                keys = ["-"] if "unstitched" in detail.get("collectionSlugs", []) else (json.loads(row["sizes"]) or ["-"])
                con.executemany("INSERT INTO stock VALUES (?,?,?)", ((slug, key, pool) for key in keys))
            else:
                sizes = list(dict.fromkeys(value.strip() for value in form["sizes"].split(",") if value.strip()))
                assigned = dict(con.execute("SELECT size,pool FROM stock WHERE slug=?", (slug,)))
                if form["available"] not in ("Available", "Unavailable") or len(sizes) > 20 or any(len(size) > 24 for size in sizes):
                    raise ValueError("Check sizes and availability.")
                if "unstitched" in detail.get("collectionSlugs", []):
                    sizes = []
                if assigned and sizes != json.loads(row["sizes"]):
                    pools = set(assigned.values())
                    if len(pools) != 1:
                        raise ValueError("Use full product settings to change sizes assigned to different stock pools.")
                    keys = sizes or ["-"]
                    commerce.stock_rules(con, slug, "\n".join(f"{key}={next(iter(pools))}" for key in keys), keys)
                photos = detail["images"]
                if form.get("photo_data"):
                    photos = [commerce.photo(SITE, form["photo_data"], DATA / "cloudinary.json"), *photos[1:]]
                available = form["available"] == "Available"
                price = rupees(form["price"])
                con.execute("UPDATE products SET price=?,sizes=?,available=? WHERE slug=?",
                            (price, json.dumps(sizes), available, slug))
                detail = dict(detail, price=price, sizes=sizes, inStock=available, images=photos)
                con.execute("""INSERT INTO product_details VALUES (?,?)
                    ON CONFLICT(slug) DO UPDATE SET data=excluded.data""", (slug,json.dumps(detail)))
            con.commit()
            return self.redirect("/admin/product-group/" + discounts.group(slug))
        target = route.rsplit("/", 1)[-1]
        if route.startswith("/admin/products/"):
            name = form["name"].strip()
            sizes = list(dict.fromkeys(s.strip() for s in form["sizes"].split(",") if s.strip()))
            if not name or len(name) > 160 or len(sizes) > 20 or any(len(s) > 35 for s in sizes):
                raise ValueError("Check the product name and sizes.")
            details = commerce.metadata(con, PRODUCTS)
            creating = target == "new"
            if creating:
                stem = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:110] or "product"
                target = stem if stem not in details and stem != "new" else stem+"-"+secrets.token_hex(3)
            elif target not in details:
                return self.error("Product not found", 404)
            rate = discounts.parse(form["discount_rate"], optional=True) if "discount_rate" in form else None
            prior = details.get(target, {})
            collection = form.get("collection", "unstitched" if "unstitched" in prior.get("collectionSlugs",[]) else "ready")
            if collection not in ("ready","unstitched"):
                raise ValueError("Select a valid collection.")
            collections = [x for x in prior.get("collectionSlugs",[]) if x != "unstitched"]
            if "custom_collections" in form:
                custom = {row[0] for row in con.execute("SELECT slug FROM shop_collections")}
                assigned = {x.strip() for x in form["custom_collections"].split(",") if x.strip()}
                if not assigned <= custom:
                    raise ValueError("Add custom collections in Catalog settings before assigning them.")
                collections = [x for x in collections if not x.startswith("custom-")] + ["custom-"+x for x in sorted(assigned)]
            if collection == "unstitched":
                collections.append("unstitched")
            uploaded = form.get("photo_data","")
            images = prior.get("images", [])
            if uploaded:
                images = [commerce.photo(SITE, uploaded, DATA / "cloudinary.json"), *images[1:]]
            if not images:
                raise ValueError("Upload a product photo.")
            detail = dict(prior, slug=target,name=name,price=rupees(form["price"]),sizes=sizes,images=images,
                          inStock=form["available"] == "Available",isNew=prior.get("isNew",True),collectionSlugs=collections,
                          colors=prior.get("colors",[]),fabric=form.get("fabric",prior.get("fabric",""))[:90],
                          description=form.get("description",prior.get("description",""))[:2000])
            con.execute("""INSERT INTO products VALUES (?,?,?,?,?)
                        ON CONFLICT(slug) DO UPDATE SET name=excluded.name,price=excluded.price,
                        sizes=excluded.sizes,available=excluded.available""",
                        (target, name, detail["price"], json.dumps(sizes), detail["inStock"]))
            con.execute("INSERT INTO product_details VALUES (?,?) ON CONFLICT(slug) DO UPDATE SET data=excluded.data",
                        (target,json.dumps(detail)))
            keys = ["-"] if collection=="unstitched" else (sizes or ["-"])
            commerce.stock_rules(con,target,form.get("stock_rules",""),keys)
            if "discount_rate" in form:
                discounts.save_product(con,target,rate,form.get("all_collars") == "yes")
            con.commit()
            return self.redirect("/admin/products/"+target)
        if route.startswith("/admin/orders/"):
            con.execute("BEGIN IMMEDIATE")
            order = con.execute("SELECT * FROM orders WHERE id=?", (target,)).fetchone()
            if not order:
                return self.error("Order not found", 404)
            if form["revision"] != str(order["revision"]):
                return self.error("Order changed. Reopen the order and try again.", 409)
            if form.get("advance"):
                transitions = {"New": "Confirmed", "Confirmed": "Packed", "Packed": "Dispatched", "Dispatched": "Delivered"}
                if form["advance"] != transitions.get(order["status"]):
                    raise ValueError("Refresh the order to see the next available step.")
                form["status"] = form["advance"]
            if form["status"] not in STATUSES or form["payment"] not in PAYMENT:
                raise ValueError("Invalid order or payment status.")
            mode = form["fee_mode"]
            if mode not in ("keep", "default", "free", "custom"):
                raise ValueError("Invalid fee option.")
            fee = {"keep": order["delivery_fee"], "free": 0}.get(mode)
            if mode == "default":
                fee = commerce.delivery(con, order["city"], order["subtotal"])
            if mode == "custom":
                fee = rupees(form["custom_fee"])
            con.execute("""UPDATE orders SET delivery_fee=?, status=?, payment=?, paid=?,
                        revision=revision+1 WHERE id=?""",
                        (fee, form["status"], form["payment"], rupees(form["paid"]), target))
            if (order["status"] == "Cancelled") != (form["status"] == "Cancelled"):
                commerce.restore(con, target, reopening=order["status"] == "Cancelled")
            courier = form.get("courier", order["courier"]).strip()[:80]
            tracking = form.get("tracking_number", order["tracking_number"]).strip()[:100]
            delivery_date = whatsapp_drafts.date_value(form.get("tentative_delivery_date", order["tentative_delivery_date"]))
            con.execute("UPDATE orders SET courier=?,tracking_number=?,tentative_delivery_date=? WHERE id=?",
                        (courier, tracking, delivery_date, target))
            changes = {"status": form["status"], "payment": form["payment"], "paid": rupees(form["paid"]),
                       "delivery_fee": fee, "courier": courier, "tracking_number": tracking,
                       "tentative_delivery_date": delivery_date}
            edits = [f"{key}: {order[key]} to {value}" for key,value in changes.items() if order[key] != value]
            if edits:
                con.execute("INSERT INTO order_changes(order_id,changes,actor) VALUES (?,?,?)", (target, "; ".join(edits),session["actor"]))
            con.commit()
            return self.redirect(route)
        self.error("Page not found", 404)

    def checkout(self, payload):
        if payload.get("policy_acceptance") != policies.VERSION:
            raise ValueError("Review and accept the Terms & Conditions and Privacy Policy before placing your order.")
        request_id = payload["requestId"]
        if not isinstance(request_id, str) or not re.fullmatch(r"[a-zA-Z0-9-]{24,64}", request_id):
            raise ValueError("Invalid checkout request.")
        customer, phone, address = (payload[k].strip() for k in ("customer", "phone", "address"))
        if not (0 < len(customer) <= 100 and 6 <= len(phone) <= 30 and 0 < len(address) <= 500):
            raise ValueError("Check the name, phone and address.")
        city = payload.get("city", "").strip()[:60]
        email = payload.get("email", "").strip()
        if email:
            email = messaging.address("email", email)
        items = payload["items"]
        if not isinstance(items, list) or not 1 <= len(items) <= 30:
            raise ValueError("Your bag must contain 1 to 30 lines.")
        with database() as con:
            con.execute("BEGIN IMMEDIATE")
            existing = con.execute("SELECT id, subtotal, initial_fee,tracking_token FROM orders WHERE request_id=?", (request_id,)).fetchone()
            if existing:
                return self.send_json(200, {"id": existing["id"], "subtotal": existing["subtotal"], "fee": existing["initial_fee"], "tracking": existing["tracking_token"]})
            details = commerce.metadata(con, PRODUCTS)
            default_rate, product_rates = discounts.current(con)
            lines = []
            for item in items:
                p = con.execute("SELECT * FROM products WHERE slug=?", (item["slug"],)).fetchone()
                qty = item["qty"]
                if not p or not p["available"] or type(qty) is not int or not 1 <= qty <= 20:
                    raise ValueError("An item is unavailable or has an invalid quantity.")
                sizes = [] if "unstitched" in details[p["slug"]].get("collectionSlugs",[]) or "unstitched" in details[p["slug"]]["name"].lower() else json.loads(p["sizes"])
                size = item.get("size", "")
                if size not in (sizes or [""]):
                    raise ValueError("Select an available size for each item.")
                rate = product_rates.get(p["slug"],default_rate)
                lines.append({"slug": p["slug"], "name": p["name"], "size": size, "qty": qty,
                              "price": discounts.price(p["price"],rate), "original_price":p["price"], "discount_rate":rate})
            subtotal = sum(line["qty"] * line["price"] for line in lines)
            fee = commerce.delivery(con, city, subtotal)
            if payload.get("expectedTotal") != subtotal + fee:
                raise ValueError("Pricing has changed. Reload checkout to review the current total.")
            order_id = "MEH-" + secrets.token_hex(6).upper()
            tracking_token = secrets.token_urlsafe(24)
            commerce.reserve(con, order_id, lines)
            con.execute("""INSERT INTO orders (id,request_id,created,customer,phone,address,lines,subtotal,initial_fee,delivery_fee,email,city,tracking_token,policy_version,policy_accepted_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (order_id, request_id, datetime.now(timezone.utc).isoformat(), customer, phone,
                         address, json.dumps(lines), subtotal, fee, fee, email, city,tracking_token, policies.VERSION, datetime.now(timezone.utc).isoformat()))
        self.send_json(201, {"id": order_id, "subtotal": subtotal, "fee": fee, "tracking": tracking_token})


# Flask transports the same storefront and admin handlers on Vercel.
from flask import Flask, Response, request

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 4_400_000


class FlaskHandler(App):
    def __init__(self):
        query = request.query_string.decode("latin-1")
        self.path = request.path + ("?" + query if query else "")
        self.headers = dict(request.headers)
        self.headers["Content-Length"] = str(request.content_length or 0)
        self.rfile = BytesIO(request.get_data()) if request.method == "POST" else BytesIO()
        configured = {item.strip().rstrip("/") for item in os.getenv("MEHRAB_ALLOWED_ORIGINS", "").split(",") if item.strip()}
        deployment = os.getenv("VERCEL_URL")
        if deployment:
            configured.add("https://" + deployment)
        self.allowed_origins = configured if CLOUD else ORIGINS

    def send(self, status, body, content_type="text/html; charset=utf-8", headers=()):
        self.result = Response(body, status=status, headers=list(headers), content_type=content_type)
        self.result.headers["Cache-Control"] = "no-store"
        self.result.headers["Referrer-Policy"] = "same-origin"
        self.result.headers["X-Content-Type-Options"] = "nosniff"
        self.result.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data: https://res.cloudinary.com; "
            "style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; "
            "base-uri 'self'; form-action 'self'"
        )


@app.route("/", defaults={"path": ""}, methods=["GET", "POST"])
@app.route("/<path:path>", methods=["GET", "POST"])
def dispatch(path):
    handler = FlaskHandler()
    try:
        if CLOUD and not (request.method == "GET" and
                          Path(path).suffix.lower() in {".jpg", ".jpeg", ".webp", ".png", ".woff2", ".css", ".js"}
                          and path != "catalog.js"):
            initialize()
        if request.method == "POST":
            handler.do_POST()
        else:
            handler.do_GET()
    except RuntimeError:
        if not CLOUD:
            raise
        handler.error("Store configuration is incomplete. Check Vercel database and environment settings.", 503)
    return handler.result


if __name__ == "__main__":
    initialize()
    print(f"Mehrab storefront: http://127.0.0.1:{PORT}")
    print(f"Mehrab admin:      http://127.0.0.1:{PORT}/admin")
    with ThreadingHTTPServer(("127.0.0.1", PORT), App) as server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
