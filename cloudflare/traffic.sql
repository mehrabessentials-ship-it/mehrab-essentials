CREATE TABLE IF NOT EXISTS shop_visits(
 day TEXT NOT NULL, visit TEXT NOT NULL, source TEXT NOT NULL,
 views INTEGER NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY(day,visit)
);
CREATE TABLE IF NOT EXISTS shop_bags(
 bag TEXT PRIMARY KEY, visit TEXT NOT NULL, stage TEXT NOT NULL,
 seen INTEGER NOT NULL, version INTEGER NOT NULL, items TEXT NOT NULL, subtotal INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS shop_bags_seen ON shop_bags(seen);
CREATE INDEX IF NOT EXISTS shop_visits_seen ON shop_visits(seen);
