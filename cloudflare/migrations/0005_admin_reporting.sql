CREATE TABLE admin_expenses (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    vendor TEXT NOT NULL,
    category TEXT NOT NULL,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0)
);

CREATE TABLE admin_sales_log (
    order_id TEXT NOT NULL COLLATE NOCASE,
    line_id TEXT NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    PRIMARY KEY (order_id, line_id)
);
