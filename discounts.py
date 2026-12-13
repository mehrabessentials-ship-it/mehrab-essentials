"""Store-wide promotions and explicit SKU-level overrides."""
import re
from decimal import Decimal

COLLAR = re.compile(r"-(?:sherwani-collar|shirt-collar|round-neck)-shalwar-kameez$")


def group(slug):
    if COLLAR.search(slug):
        return re.sub(r"^mehrab-(?:formal|classic|essential)-", "mehrab-", COLLAR.sub("", slug))
    return slug


def initialize(con):
    con.execute("""CREATE TABLE IF NOT EXISTS product_discounts (
        slug TEXT PRIMARY KEY, rate INTEGER NOT NULL CHECK(rate BETWEEN 0 AND 10000)
    )""")
    con.execute("INSERT OR IGNORE INTO config VALUES ('store_discount','0')")


def parse(value, optional=False):
    value = value.strip()
    if not value and optional:
        return None
    if not re.fullmatch(r"[0-9]{1,3}(?:\.[0-9]{1,2})?", value) or Decimal(value) > 100:
        raise ValueError("Enter a discount from 0 to 100 with at most two decimal places.")
    return int(Decimal(value) * 100)


def format_rate(rate):
    return "" if rate is None else f"{rate / 100:.2f}".rstrip("0").rstrip(".")


def current(con):
    default = con.execute("SELECT value FROM config WHERE key='store_discount'").fetchone()[0]
    return int(default), dict(con.execute("SELECT slug,rate FROM product_discounts"))


def price(original, rate):
    return (original * (10000 - rate) + 5000) // 10000


def save_product(con, slug, rate, all_collars):
    targets = [slug]
    if all_collars:
        targets = [row[0] for row in con.execute("SELECT slug FROM products") if group(row[0]) == group(slug)]
    if rate is None:
        con.executemany("DELETE FROM product_discounts WHERE slug=?", ((target,) for target in targets))
    else:
        con.executemany("""INSERT INTO product_discounts VALUES (?,?)
            ON CONFLICT(slug) DO UPDATE SET rate=excluded.rate""", ((target,rate) for target in targets))
