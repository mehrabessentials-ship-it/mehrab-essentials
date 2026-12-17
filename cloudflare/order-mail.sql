CREATE TABLE IF NOT EXISTS order_mail(
 order_id TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL,
 created INTEGER NOT NULL DEFAULT(unixepoch()), due INTEGER NOT NULL DEFAULT(unixepoch()),
 attempts INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '',
 recipient TEXT NOT NULL, number TEXT NOT NULL, total INTEGER NOT NULL, tracking TEXT NOT NULL,
 PRIMARY KEY(order_id,kind)
);
CREATE INDEX IF NOT EXISTS order_mail_due ON order_mail(state,due);
DROP TRIGGER IF EXISTS order_mail_change;
CREATE TRIGGER order_mail_change AFTER UPDATE OF status,email ON orders
WHEN NEW.status<>OLD.status OR NEW.email<>OLD.email
BEGIN
 UPDATE order_mail SET state='Stopped',recipient='',tracking='',detail='Status or contact changed'
 WHERE order_id=NEW.id AND kind IN ('Confirmed','Delivered') AND state='Queued' AND
 (recipient<>trim(NEW.email) OR (kind='Confirmed' AND NEW.status NOT IN ('Confirmed','Packed','Dispatched'))
 OR (kind='Delivered' AND NEW.status<>'Delivered'));
 INSERT INTO order_mail(order_id,kind,state,recipient,number,total,tracking)
 SELECT NEW.id,NEW.status,CASE WHEN trim(NEW.email)='' THEN 'No email' ELSE 'Queued' END,
 trim(NEW.email),COALESCE((SELECT number FROM order_numbers WHERE order_id=NEW.id ORDER BY seq DESC LIMIT 1),NEW.id),
 NEW.subtotal+NEW.delivery_fee,NEW.tracking_token
 WHERE NEW.status IN ('Confirmed','Delivered') AND (NEW.status<>OLD.status OR EXISTS(
 SELECT 1 FROM order_mail WHERE order_id=NEW.id AND kind=NEW.status AND state='No email'))
 ON CONFLICT(order_id,kind) DO UPDATE SET state=excluded.state,recipient=excluded.recipient,
 number=excluded.number,total=excluded.total,tracking=excluded.tracking,created=unixepoch(),due=unixepoch(),detail=''
 WHERE order_mail.state IN ('No email','Stopped') AND order_mail.attempts=0;
END;

-- Only storefront checkout inserts this guard, never historical imports or status edits.
CREATE TABLE IF NOT EXISTS recent_checkouts (
 signature TEXT PRIMARY KEY, order_id TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS store_new_order_mail AFTER INSERT ON recent_checkouts
BEGIN
 INSERT INTO order_mail(order_id,kind,state,recipient,number,total,tracking)
 SELECT id,'New order','Queued','mehrabessentials@gmail.com',id,subtotal+initial_fee,lines
 FROM orders WHERE id=NEW.order_id
 ON CONFLICT(order_id,kind) DO NOTHING;
END;
