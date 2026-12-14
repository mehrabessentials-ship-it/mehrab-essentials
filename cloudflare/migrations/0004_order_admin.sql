CREATE TRIGGER update_order_reservation AFTER UPDATE OF status ON orders
WHEN (OLD.status = 'Cancelled') != (NEW.status = 'Cancelled')
BEGIN
    SELECT RAISE(ABORT, 'mehrab_insufficient_stock')
    WHERE NEW.status != 'Cancelled' AND EXISTS (
        SELECT 1 FROM stock_holds h LEFT JOIN stock_pools p ON p.name = h.pool
        WHERE h.order_id = NEW.id AND (p.name IS NULL OR p.quantity < h.quantity)
    );

    UPDATE stock_pools SET quantity = quantity + (
        SELECT CASE WHEN NEW.status = 'Cancelled' THEN h.quantity ELSE -h.quantity END
        FROM stock_holds h WHERE h.order_id = NEW.id AND h.pool = stock_pools.name
    ) WHERE name IN (SELECT pool FROM stock_holds WHERE order_id = NEW.id);
END;
