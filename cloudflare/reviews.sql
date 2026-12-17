CREATE TABLE IF NOT EXISTS product_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  product_key TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  product_name TEXT NOT NULL,
  author TEXT NOT NULL CHECK(length(author) BETWEEN 1 AND 60),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 5 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  moderated_at TEXT,
  UNIQUE(order_id,product_key)
);
CREATE INDEX IF NOT EXISTS product_reviews_public ON product_reviews(product_key,status,created_at DESC);
CREATE INDEX IF NOT EXISTS product_reviews_admin ON product_reviews(status,created_at DESC);
