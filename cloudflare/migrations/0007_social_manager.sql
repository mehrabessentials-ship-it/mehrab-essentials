CREATE TABLE IF NOT EXISTS social_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL DEFAULT 'paused' CHECK(mode IN ('paused','approval','automatic')),
 channels TEXT NOT NULL DEFAULT 'instagram', hour_pkt INTEGER NOT NULL DEFAULT 19 CHECK(hour_pkt BETWEEN 0 AND 23),
 days_per_week INTEGER NOT NULL DEFAULT 4 CHECK(days_per_week BETWEEN 1 AND 7),
 ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK(ai_enabled IN (0,1)),
 budget_microusd INTEGER NOT NULL DEFAULT 0 CHECK(budget_microusd>=0)
);
INSERT OR IGNORE INTO social_settings(id) VALUES(1);
CREATE TABLE IF NOT EXISTS social_posts (
 id TEXT PRIMARY KEY, slot TEXT NOT NULL UNIQUE, slug TEXT NOT NULL, product_name TEXT NOT NULL, image_path TEXT NOT NULL,
 caption TEXT NOT NULL, scheduled_at INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('draft','approved','cancelled')),
 created_at INTEGER NOT NULL DEFAULT (unixepoch()), ai_used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS social_jobs (
 post_id TEXT NOT NULL REFERENCES social_posts(id), channel TEXT NOT NULL CHECK(channel IN ('instagram','facebook')),
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','publishing','published','review','cancelled')),
 provider_id TEXT, container_id TEXT, attempted_at INTEGER, published_at INTEGER, issue TEXT,
 PRIMARY KEY(post_id,channel)
);
CREATE INDEX IF NOT EXISTS social_jobs_queue ON social_jobs(status,post_id);
CREATE TABLE IF NOT EXISTS social_creatives (
 post_id TEXT PRIMARY KEY REFERENCES social_posts(id), jpeg BLOB NOT NULL CHECK(length(jpeg)<=1000000)
);
CREATE TABLE IF NOT EXISTS social_budget (
 month TEXT PRIMARY KEY, reserved_microusd INTEGER NOT NULL DEFAULT 0, calls INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS social_metrics (
 subject TEXT NOT NULL, channel TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL,
 PRIMARY KEY(subject,channel,day)
);
