CREATE TABLE IF NOT EXISTS reminders(
 id TEXT PRIMARY KEY, checkout TEXT NOT NULL, secret TEXT UNIQUE NOT NULL,
 email TEXT NOT NULL, recipient TEXT NOT NULL, customer TEXT NOT NULL, city TEXT NOT NULL,
 items TEXT NOT NULL, consent INTEGER NOT NULL DEFAULT(unixepoch()), seen INTEGER NOT NULL DEFAULT(unixepoch()),
 state TEXT NOT NULL DEFAULT 'Pending', step INTEGER NOT NULL DEFAULT 0,
 sent INTEGER DEFAULT 0, retry INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS reminder_due ON reminders(state,seen);
CREATE INDEX IF NOT EXISTS reminder_email ON reminders(recipient,consent);
CREATE TABLE IF NOT EXISTS reminder_stop(recipient TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS reminder_cancel(id TEXT PRIMARY KEY, at INTEGER DEFAULT(unixepoch()));
CREATE TABLE IF NOT EXISTS reminder_budget(day TEXT PRIMARY KEY, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reminder_settings(id INTEGER PRIMARY KEY, enabled INTEGER DEFAULT 0);
INSERT OR IGNORE INTO reminder_settings(id) VALUES(1);
CREATE TABLE IF NOT EXISTS reminder_resumes(checkout TEXT PRIMARY KEY, reminder TEXT NOT NULL, at INTEGER DEFAULT(unixepoch()));
CREATE TRIGGER IF NOT EXISTS reminder_order AFTER INSERT ON orders BEGIN
 UPDATE reminders SET state=CASE WHEN step>0 THEN 'Ordered after email' ELSE 'Ordered' END
 WHERE state IN ('Pending','Finished','Failed') AND (checkout=NEW.request_id OR id IN (SELECT reminder FROM reminder_resumes WHERE checkout=NEW.request_id) OR email=lower(trim(NEW.email)));
END;
CREATE TABLE IF NOT EXISTS reminder_delivery(
 reminder TEXT PRIMARY KEY, detail TEXT NOT NULL, updated INTEGER NOT NULL DEFAULT(unixepoch())
);
