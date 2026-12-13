"""Cloud PostgreSQL adapter for the existing Mehrab query layer."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import secrets

import psycopg

ROOT = Path(__file__).resolve().parent
LOCK = 71514032


class Row(tuple):
    def __new__(cls, fields, values):
        row = super().__new__(cls, values)
        row.fields = fields
        return row

    def keys(self):
        return self.fields

    def __getitem__(self, key):
        return super().__getitem__(self.fields.index(key) if isinstance(key, str) else key)


def row_factory(cursor):
    fields = tuple(col.name for col in cursor.description or ())
    return lambda values: Row(fields, values)


def statement(sql):
    sql = sql.strip()
    if sql == "BEGIN IMMEDIATE":
        return f"SELECT pg_advisory_xact_lock({LOCK})"
    sql = sql.replace("GROUP_CONCAT(", "STRING_AGG(").replace(", rowid DESC", ", request_id DESC")
    if re.match(r"INSERT OR IGNORE INTO ", sql):
        sql = sql.replace("INSERT OR IGNORE INTO ", "INSERT INTO ", 1) + " ON CONFLICT DO NOTHING"
    return sql.replace("?", "%s")


def args(values):
    return tuple(int(v) if isinstance(v, bool) else v for v in values)


class Connection:
    def __init__(self, conn):
        self.conn = conn

    def execute(self, sql, values=None):
        return self.conn.execute(statement(sql), args(values) if values is not None else None)

    def executemany(self, sql, rows):
        with self.conn.cursor() as cursor:
            cursor.executemany(statement(sql), [args(row) for row in rows])

    def commit(self):
        self.conn.commit()


@contextmanager
def connect():
    url = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")
    if not url:
        raise RuntimeError("Set DATABASE_URL to a dedicated PostgreSQL database.")
    with psycopg.connect(url, row_factory=row_factory, connect_timeout=8) as conn:
        yield Connection(conn)


def prepare(password_hash):
    with connect() as db:
        if db.execute("SELECT to_regclass('public.config')").fetchone()[0]:
            if db.execute("SELECT 1 FROM config WHERE key='cloud_schema_v1'").fetchone():
                return
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT to_regclass('public.config')").fetchone()[0]:
            if db.execute("SELECT 1 FROM config WHERE key='cloud_schema_v1'").fetchone():
                return
            raise RuntimeError("Use a new, empty PostgreSQL database for this package.")
        password = os.getenv("MEHRAB_ADMIN_PASSWORD", "")
        if len(password) < 12:
            raise RuntimeError("Set MEHRAB_ADMIN_PASSWORD to at least 12 characters before first use.")
        for sql in (ROOT / "cloud_schema.sql").read_text(encoding="utf-8").split(";"):
            if sql.strip():
                db.execute(sql)
        initial = json.loads((ROOT / "store_seed.json").read_text(encoding="utf-8"))
        for table, rows in initial.items():
            if rows:
                params = ",".join("?" for _ in rows[0])
                db.executemany(f"INSERT INTO {table} VALUES ({params})", rows)
        db.execute("SELECT setval(pg_get_serial_sequence('hero_slides','id'), GREATEST(COALESCE(MAX(id),0),1), COUNT(*) > 0) FROM hero_slides")
        salt = secrets.token_hex(16)
        db.executemany("INSERT INTO config VALUES (?,?)", [
            ("password", salt + ":" + password_hash(password, salt)),
            ("cloud_schema_v1", "1"),
        ])
