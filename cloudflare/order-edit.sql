-- Apply before deploying. Safe to run again. Never recycle previously issued numbers.
CREATE TABLE IF NOT EXISTS order_numbers (
 seq INTEGER PRIMARY KEY, number TEXT NOT NULL COLLATE NOCASE UNIQUE,
 order_id TEXT NOT NULL REFERENCES orders(id)
);
CREATE INDEX IF NOT EXISTS order_numbers_by_order ON order_numbers(order_id,seq);
CREATE TRIGGER IF NOT EXISTS protect_checkout_number BEFORE INSERT ON orders
WHEN EXISTS(SELECT 1 FROM order_numbers WHERE number=NEW.id)
 OR EXISTS(SELECT 1 FROM admin_sales_log WHERE order_id=NEW.id)
 OR EXISTS(SELECT 1 FROM orders WHERE id=NEW.id COLLATE NOCASE)
BEGIN SELECT RAISE(ABORT,'number_taken'); END;
CREATE TRIGGER IF NOT EXISTS protect_edit_number BEFORE INSERT ON order_numbers
WHEN EXISTS(SELECT 1 FROM orders WHERE trim(id)=NEW.number COLLATE NOCASE)
 OR EXISTS(SELECT 1 FROM admin_sales_log WHERE trim(order_id)=NEW.number COLLATE NOCASE)
BEGIN SELECT RAISE(ABORT,'number_taken'); END;

-- Run only for item changes, separately from the existing status trigger.
CREATE TRIGGER IF NOT EXISTS edit_order_holds AFTER UPDATE OF lines ON orders
WHEN OLD.lines<>NEW.lines
BEGIN
 SELECT RAISE(ABORT,'order_locked') WHERE OLD.status IN ('Dispatched','Delivered','Cancelled')
   OR EXISTS(SELECT 1 FROM json_each(OLD.lines) WHERE json_extract(value,'$.source_row') IS NOT NULL);
 SELECT RAISE(ABORT,'missing_stock_mapping') WHERE EXISTS(
   SELECT 1 FROM json_each(NEW.lines) j
   LEFT JOIN products p ON p.slug=json_extract(j.value,'$.slug')
   LEFT JOIN stock s ON s.slug=p.slug AND s.size=coalesce(nullif(json_extract(j.value,'$.size'),''),'-')
   LEFT JOIN stock_pools sp ON sp.name=s.pool WHERE sp.name IS NULL OR p.available IS NOT 1
 );
 UPDATE stock_pools SET quantity=quantity+(SELECT quantity FROM stock_holds WHERE order_id=OLD.id AND pool=stock_pools.name)
 WHERE name IN (SELECT pool FROM stock_holds WHERE order_id=OLD.id);
 DELETE FROM stock_holds WHERE order_id=OLD.id;
 INSERT INTO stock_holds(order_id,pool,quantity)
 SELECT NEW.id,s.pool,sum(json_extract(j.value,'$.qty')) FROM json_each(NEW.lines) j
 JOIN stock s ON s.slug=json_extract(j.value,'$.slug') AND s.size=coalesce(nullif(json_extract(j.value,'$.size'),''),'-')
 GROUP BY s.pool;
 SELECT RAISE(ABORT,'mehrab_insufficient_stock') WHERE EXISTS(
   SELECT 1 FROM stock_holds h JOIN stock_pools sp ON sp.name=h.pool WHERE h.order_id=NEW.id AND h.quantity>sp.quantity
 );
 UPDATE stock_pools SET quantity=quantity-(SELECT quantity FROM stock_holds WHERE order_id=NEW.id AND pool=stock_pools.name)
 WHERE name IN (SELECT pool FROM stock_holds WHERE order_id=NEW.id);
END;
