CREATE TABLE IF NOT EXISTS shop_locations(
 visit TEXT PRIMARY KEY,country TEXT NOT NULL,region TEXT NOT NULL,city TEXT NOT NULL,
 recorded INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX IF NOT EXISTS shop_locations_age ON shop_locations(recorded);
CREATE INDEX IF NOT EXISTS shop_bags_visit ON shop_bags(visit);
