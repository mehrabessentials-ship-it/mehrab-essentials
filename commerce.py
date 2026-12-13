"""Inventory, delivery rules and private tracking for the Mehrab app."""
import json
import re
import secrets
import time


def initialize(con):
    con.executescript("""
    CREATE TABLE IF NOT EXISTS shop_collections (slug TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS staff (username TEXT PRIMARY KEY, credential TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS product_aliases (label TEXT PRIMARY KEY, slug TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS product_details (slug TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS stock (
        slug TEXT NOT NULL, size TEXT NOT NULL, pool TEXT NOT NULL,
        PRIMARY KEY (slug, size)
    );
    CREATE TABLE IF NOT EXISTS stock_pools (name TEXT PRIMARY KEY, quantity INTEGER NOT NULL CHECK(quantity>=0));
    CREATE TABLE IF NOT EXISTS stock_holds (
        order_id TEXT NOT NULL, pool TEXT NOT NULL, quantity INTEGER NOT NULL,
        PRIMARY KEY (order_id, pool)
    );
    CREATE TABLE IF NOT EXISTS order_changes (
        id INTEGER PRIMARY KEY, order_id TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP,
        changes TEXT NOT NULL
    );
    """)
    for table, field in (("sessions", "actor"), ("order_changes", "actor")):
        if field not in {row["name"] for row in con.execute(f"PRAGMA table_info({table})")}:
            con.execute(f"ALTER TABLE {table} ADD COLUMN actor TEXT NOT NULL DEFAULT 'owner'")
    for table, fields in {
        "stock_pools": {"sheet_label":"TEXT NOT NULL DEFAULT ''","sheet_quantity":"INTEGER",
                        "sheet_sync_at":"INTEGER NOT NULL DEFAULT 0","sheet_state":"TEXT NOT NULL DEFAULT ''"},
        "stock_holds": {"sheet_counted":"INTEGER NOT NULL DEFAULT 0","manual_counted":"INTEGER NOT NULL DEFAULT 0"},
    }.items():
        existing_fields = {row["name"] for row in con.execute(f"PRAGMA table_info({table})")}
        for field, definition in fields.items():
            if field not in existing_fields:
                con.execute(f"ALTER TABLE {table} ADD COLUMN {field} {definition}")
    existing = {row["name"] for row in con.execute("PRAGMA table_info(orders)")}
    for field in ("city", "courier", "tracking_number", "tracking_token"):
        if field not in existing:
            con.execute(f"ALTER TABLE orders ADD COLUMN {field} TEXT NOT NULL DEFAULT ''")
    con.execute("CREATE UNIQUE INDEX IF NOT EXISTS unique_tracking ON orders(tracking_token) WHERE tracking_token != ''")
    for row in con.execute("SELECT id FROM orders WHERE tracking_token=''").fetchall():
        con.execute("UPDATE orders SET tracking_token=? WHERE id=?", (secrets.token_urlsafe(24), row["id"]))
    con.executemany("INSERT OR IGNORE INTO config VALUES (?,?)", (("city_fees", "{}"), ("free_threshold", "0")))


def delivery(con, city, subtotal):
    settings = dict(con.execute("SELECT key,value FROM config WHERE key IN ('delivery_fee','city_fees','free_threshold')"))
    fees = json.loads(settings["city_fees"])
    threshold = int(settings["free_threshold"])
    return 0 if threshold and subtotal >= threshold else fees.get(city.casefold(), int(settings["delivery_fee"]))


def pool_ready(row, now):
    return not row["sheet_label"] or (row["sheet_state"] in ("Formula reconciled","Manual reconciliation")
                                     and row["sheet_sync_at"] >= now - 180)


def reserve(con, order_id, lines):
    wanted = {}
    for line in lines:
        row = con.execute("""SELECT p.* FROM stock s JOIN stock_pools p ON s.pool=p.name
                             WHERE s.slug=? AND s.size=?""", (line["slug"], line["size"] or "-")).fetchone()
        if row:
            if not pool_ready(row,int(time.time())):
                raise ValueError("Stock is syncing from Control Center. Please check again shortly.")
            if row["sheet_label"]:
                line["inventory_label"] = row["sheet_label"]
            wanted[row["name"]] = wanted.get(row["name"], 0) + line["qty"]
    for pool, count in wanted.items():
        if not con.execute("UPDATE stock_pools SET quantity=quantity-? WHERE name=? AND quantity>=?",
                           (count, pool, count)).rowcount:
            raise ValueError("Some requested sizes or fabrics have sold out. Update your bag and try again.")
        con.execute("INSERT INTO stock_holds(order_id,pool,quantity) VALUES (?,?,?)", (order_id, pool, count))

def restore(con, order_id, reopening=False):
    for row in con.execute("SELECT pool,quantity,sheet_counted FROM stock_holds WHERE order_id=?", (order_id,)).fetchall():
        quantity = row["quantity"]
        pool = con.execute("SELECT * FROM stock_pools WHERE name=?", (row["pool"],)).fetchone()
        if pool["sheet_label"]:
            ready = pool_ready(pool,int(time.time()))
            if reopening and not ready:
                raise ValueError("Control Center stock must finish syncing before reopening this order.")
            if not ready:
                continue
            pending = con.execute("""SELECT COALESCE(SUM(h.quantity),0) FROM stock_holds h
                JOIN orders o ON h.order_id=o.id WHERE h.pool=? AND h.order_id!=?
                AND h.sheet_counted=0 AND o.status!='Cancelled'""",(row["pool"],order_id)).fetchone()[0]
            available = pool["sheet_quantity"] - pending
            if reopening and not row["sheet_counted"]:
                if available < quantity:
                    raise ValueError("Stock is no longer available to reopen this order.")
                available -= quantity
            con.execute("UPDATE stock_pools SET quantity=? WHERE name=?", (max(0,available),row["pool"]))
        elif reopening:
            if not con.execute("UPDATE stock_pools SET quantity=quantity-? WHERE name=? AND quantity>=?",
                               (quantity, row["pool"], quantity)).rowcount:
                raise ValueError("Stock is no longer available to reopen this order.")
        else:
            con.execute("UPDATE stock_pools SET quantity=quantity+? WHERE name=?", (quantity, row["pool"]))


def stock_rules(con, slug, text, sizes):
    entries = {}
    for line in filter(None, map(str.strip, text.splitlines())):
        size, separator, pool = map(str.strip, line.partition("="))
        if not separator or size not in sizes or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,49}", pool):
            raise ValueError("Stock rules must be SIZE=Pool name. Use - for a one-size or unstitched item.")
        if not con.execute("SELECT 1 FROM stock_pools WHERE name=?", (pool,)).fetchone():
            raise ValueError("Create the stock pool in Inventory before assigning it to a product.")
        entries[size] = pool
    con.execute("DELETE FROM stock WHERE slug=?", (slug,))
    con.executemany("INSERT INTO stock VALUES (?,?,?)", ((slug, size, pool) for size, pool in entries.items()))


def photo(site, encoded, config_path=None):
    import base64
    import binascii

    prefix, sep, data = encoded.partition(",")
    formats = {"data:image/jpeg;base64": ("jpg", b"\xff\xd8\xff"),
               "data:image/png;base64": ("png", b"\x89PNG\r\n\x1a\n"),
               "data:image/webp;base64": ("webp", b"RIFF")}
    if not sep or prefix not in formats:
        raise ValueError("Choose a JPEG, PNG, or WebP image.")
    extension, signature = formats[prefix]
    try:
        raw = base64.b64decode(data, validate=True)
    except binascii.Error:
        raise ValueError("The image could not be read.") from None
    if not signature or not raw.startswith(signature) or not 20 <= len(raw) <= 3_000_000:
        raise ValueError("Choose a valid image under 3 MB.")
    if extension == "webp" and raw[8:12] != b"WEBP":
        raise ValueError("Choose a valid WebP image.")
    if config_path is not None:
        from cloud_media import upload
        url = upload(config_path, raw, extension)
        if url:
            return url
    relative = f"media/uploads/{secrets.token_hex(16)}.{extension}"
    path = site / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    return relative


def metadata(con, products):
    details = dict(products)
    details.update((row["slug"], json.loads(row["data"])) for row in con.execute("SELECT * FROM product_details"))
    return details
