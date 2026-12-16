CREATE TABLE IF NOT EXISTS email_signups(
 browser TEXT PRIMARY KEY, recipient TEXT NOT NULL, email TEXT NOT NULL,
 consent INTEGER NOT NULL DEFAULT(unixepoch()), version TEXT NOT NULL DEFAULT 'welcome-v1',
 journey TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS signup_recipient ON email_signups(recipient);
CREATE INDEX IF NOT EXISTS signup_expiry ON email_signups(consent);
CREATE TRIGGER IF NOT EXISTS signup_unsubscribe AFTER INSERT ON reminder_stop BEGIN
 DELETE FROM email_signups WHERE recipient=NEW.recipient;
END;
CREATE TRIGGER IF NOT EXISTS signup_order AFTER INSERT ON orders BEGIN
 UPDATE email_signups SET journey=lower(hex(randomblob(16))) WHERE journey IN
 (SELECT id FROM reminders WHERE checkout=NEW.request_id OR id IN (SELECT reminder FROM reminder_resumes WHERE checkout=NEW.request_id)) OR email=lower(trim(NEW.email));
END;
