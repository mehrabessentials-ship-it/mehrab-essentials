CREATE TRIGGER reserve_order_stock AFTER INSERT ON orders
BEGIN
    SELECT RAISE(ABORT, 'mehrab_insufficient_stock')
    WHERE EXISTS (
        SELECT 1 FROM json_each(NEW.lines) AS item
        LEFT JOIN products p ON p.slug = json_extract(item.value, '$.slug')
        WHERE p.slug IS NULL OR p.available != 1
    );

    INSERT INTO stock_holds (order_id, pool, quantity)
    SELECT NEW.id, stock.pool, SUM(json_extract(item.value, '$.qty'))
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

CREATE TABLE cloud_login_attempts (
    client TEXT PRIMARY KEY,
    window INTEGER NOT NULL,
    attempts INTEGER NOT NULL
);
