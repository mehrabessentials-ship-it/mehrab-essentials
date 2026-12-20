-- One pool unit is four metres. Half-metre cuts are exact eighths.
DROP TRIGGER IF EXISTS reserve_order_stock;
DROP TRIGGER IF EXISTS edit_order_holds;
CREATE TRIGGER reserve_order_stock AFTER INSERT ON orders
BEGIN
    SELECT RAISE(ABORT, 'mehrab_insufficient_stock')
    WHERE EXISTS (
        SELECT 1 FROM json_each(NEW.lines) AS item
        LEFT JOIN products p ON p.slug = json_extract(item.value, '$.slug')
        WHERE p.slug IS NULL OR p.available != 1
    );

    SELECT RAISE(ABORT,'missing_stock_mapping') WHERE EXISTS (
      SELECT 1 FROM json_each(NEW.lines) j LEFT JOIN stock s
      ON s.slug=json_extract(j.value,'$.slug') AND s.size='-'
      WHERE json_extract(j.value,'$.meters') IS NOT NULL AND s.pool IS NULL
    );
    INSERT INTO stock_holds (order_id, pool, quantity)
    SELECT NEW.id, stock.pool, SUM(coalesce(json_extract(item.value,'$.meters')/4.0,json_extract(item.value, '$.qty')))
    FROM json_each(NEW.lines) AS item
    JOIN stock ON stock.slug = json_extract(item.value, '$.slug')
      AND stock.size = COALESCE(NULLIF(json_extract(item.value, '$.size'), ''), '-')
    GROUP BY stock.pool;

    SELECT RAISE(ABORT, 'mehrab_insufficient_stock')
    WHERE EXISTS (
        SELECT 1 FROM stock_holds h
        LEFT JOIN stock_pools p ON p.name = h.pool
        WHERE h.order_id = NEW.id AND (p.name IS NULL OR p.quantity < h.quantity)
    );

    UPDATE stock_pools SET quantity = quantity - (
        SELECT h.quantity FROM stock_holds h WHERE h.order_id = NEW.id AND h.pool = stock_pools.name
    ) WHERE name IN (SELECT pool FROM stock_holds WHERE order_id = NEW.id);
END;
CREATE TRIGGER edit_order_holds AFTER UPDATE OF lines ON orders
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
 SELECT NEW.id,s.pool,sum(coalesce(json_extract(j.value,'$.meters')/4.0,json_extract(j.value,'$.qty'))) FROM json_each(NEW.lines) j
 JOIN stock s ON s.slug=json_extract(j.value,'$.slug') AND s.size=coalesce(nullif(json_extract(j.value,'$.size'),''),'-')
 GROUP BY s.pool;
 SELECT RAISE(ABORT,'mehrab_insufficient_stock') WHERE EXISTS(
   SELECT 1 FROM stock_holds h JOIN stock_pools sp ON sp.name=h.pool WHERE h.order_id=NEW.id AND h.quantity>sp.quantity
 );
 UPDATE stock_pools SET quantity=quantity-(SELECT quantity FROM stock_holds WHERE order_id=NEW.id AND pool=stock_pools.name)
 WHERE name IN (SELECT pool FROM stock_holds WHERE order_id=NEW.id);
END;
