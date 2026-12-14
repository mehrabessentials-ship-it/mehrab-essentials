CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE hero_slides (
        id INTEGER PRIMARY KEY, title TEXT, description TEXT, label TEXT, link TEXT,
        category TEXT, image TEXT, mobile TEXT, theme TEXT, position INTEGER, active INTEGER
    );

CREATE TABLE messages (
            request_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, channel TEXT NOT NULL,
            template TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL,
            provider_reference TEXT NOT NULL DEFAULT ''
        );

CREATE TABLE order_changes (
        id INTEGER PRIMARY KEY, order_id TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP,
        changes TEXT NOT NULL
    , actor TEXT NOT NULL DEFAULT 'owner');

CREATE TABLE orders (
            id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
            created TEXT NOT NULL, customer TEXT NOT NULL, phone TEXT NOT NULL,
            address TEXT NOT NULL, lines TEXT NOT NULL, subtotal INTEGER NOT NULL,
            initial_fee INTEGER NOT NULL, delivery_fee INTEGER NOT NULL,
            paid INTEGER NOT NULL DEFAULT 0, payment TEXT NOT NULL DEFAULT 'Pending',
            status TEXT NOT NULL DEFAULT 'New', revision INTEGER NOT NULL DEFAULT 1,
            synced_revision INTEGER NOT NULL DEFAULT 0
        , tentative_delivery_date TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', courier TEXT NOT NULL DEFAULT '', tracking_number TEXT NOT NULL DEFAULT '', tracking_token TEXT NOT NULL DEFAULT '', policy_version TEXT NOT NULL DEFAULT '', policy_accepted_at TEXT NOT NULL DEFAULT '');

CREATE TABLE product_aliases (label TEXT PRIMARY KEY, slug TEXT NOT NULL);

CREATE TABLE product_details (slug TEXT PRIMARY KEY, data TEXT NOT NULL);

CREATE TABLE product_discounts (
        slug TEXT PRIMARY KEY, rate INTEGER NOT NULL CHECK(rate BETWEEN 0 AND 10000)
    );

CREATE TABLE products (
            slug TEXT PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL,
            sizes TEXT NOT NULL, available INTEGER NOT NULL
        );

CREATE TABLE sessions (
            digest TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires BIGINT NOT NULL
        , actor TEXT NOT NULL DEFAULT 'owner');

CREATE TABLE shop_collections (slug TEXT PRIMARY KEY, name TEXT NOT NULL);

CREATE TABLE staff (username TEXT PRIMARY KEY, credential TEXT NOT NULL);

CREATE TABLE stock (
        slug TEXT NOT NULL, size TEXT NOT NULL, pool TEXT NOT NULL,
        PRIMARY KEY (slug, size)
    );

CREATE TABLE stock_changes (
            id INTEGER PRIMARY KEY, pool TEXT NOT NULL, before_qty INTEGER NOT NULL,
            after_qty INTEGER NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL,
            created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

CREATE TABLE stock_holds (
        order_id TEXT NOT NULL, pool TEXT NOT NULL, quantity INTEGER NOT NULL, sheet_counted INTEGER NOT NULL DEFAULT 0, manual_counted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (order_id, pool)
    );

CREATE TABLE stock_pools (name TEXT PRIMARY KEY, quantity INTEGER NOT NULL CHECK(quantity>=0), sheet_label TEXT NOT NULL DEFAULT '', sheet_quantity INTEGER, sheet_sync_at INTEGER NOT NULL DEFAULT 0, sheet_state TEXT NOT NULL DEFAULT '');

CREATE UNIQUE INDEX unique_tracking ON orders(tracking_token) WHERE tracking_token != '';
