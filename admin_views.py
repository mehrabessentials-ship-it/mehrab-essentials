"""Read-only historical views for the private Control Center snapshot."""
import json
import re
from collections import defaultdict
from datetime import date, timedelta
from html import escape
from urllib.parse import quote


def load_snapshot(path):
    if not path.is_file():
        return {"sales": [], "expenses": [], "sourceModified": ""}
    return json.loads(path.read_text(encoding="utf-8"))


def safe(value):
    return escape(str(value), quote=True)


def sheet_date(value):
    if isinstance(value, (float, int)) and 1 <= value <= 100000:
        return (date(1899, 12, 30) + timedelta(days=int(value))).strftime("%d %b %Y")
    return str(value or "—")


def amount(value):
    if value == "":
        return "—"
    if isinstance(value, (int, float)):
        return f"Rs {value:,.2f}".removesuffix(".00")
    return str(value)


def grouped(snapshot):
    orders = defaultdict(list)
    for row in snapshot["sales"]:
        orders[str(row["Order ID"]).strip()].append(row)
    return orders


def table(headings, rows):
    labels = "".join(f"<th scope='col'>{safe(label)}</th>" for label in headings)
    contents = "".join("<tr>" + "".join(f"<td>{cell}</td>" for cell in row) + "</tr>" for row in rows)
    if not contents:
        contents = f"<tr><td colspan='{len(headings)}'>No records found</td></tr>"
    return f"<div class='table-scroll'><table><thead><tr>{labels}</tr></thead><tbody>{contents}</tbody></table></div>"


def filter_matches(value, query):
    return not query or query in str(value).casefold()


def history(snapshot, query):
    rows = []
    for order_id, lines in reversed(list(grouped(snapshot).items())):
        first = lines[0]
        states = ", ".join(dict.fromkeys(str(row["Order Status"]) for row in lines if row["Order Status"]))
        if not any(filter_matches(value, query) for value in (order_id, first["Customer Name"], states)):
            continue
        rows.append((
            f'<a href="/admin/history/{quote(order_id, safe="")}">{safe(order_id)}</a>',
            safe(sheet_date(first["Date"])), safe(first["Customer Name"]), str(len(lines)),
            f'<span class="pill">{safe(states or "—")}</span>'
        ))
    return table(("Order", "Date", "Customer", "Lines", "Status"), rows)


def historic_order(snapshot, order_id):
    lines = grouped(snapshot).get(order_id)
    if not lines:
        return None
    rows = [
        (safe(x["Product / Color"]), safe(x["Variant"] or "—"), safe(x["Qty"]),
         safe(amount(x["Selling Price / Suit"])), safe(amount(x["Delivery Fee Charged"])),
         safe(amount(x["Discount"])), safe(amount(x["Amount Received"])),
         safe(x["Payment Status"] or "—"), safe(x["Order Status"] or "—"))
        for x in lines
    ]
    return (f'<a href="/admin/history">Back to Sales Log</a><h1>{safe(order_id)}</h1>'
            f'<p class="muted">{safe(lines[0]["Customer Name"])} · {safe(sheet_date(lines[0]["Date"]))}</p>'
            '<p class="notice">Imported from Control Center. Edit the source sheet to correct a historical order.</p>'
            + table(("Product", "Variant", "Qty", "Unit price", "Delivery fee", "Discount",
                     "Received", "Payment", "Order status"), rows))


def expenses(snapshot, query):
    rows = [
        (safe(sheet_date(x["Date"])), safe(x["Expense / Vendor"]), safe(x["Category"]),
         safe(x["Expense Type"]), safe(amount(x["Amount (PKR)"])))
        for x in reversed(snapshot["expenses"])
        if any(filter_matches(x[k], query) for k in ("Expense / Vendor", "Category", "Expense Type"))
    ]
    return table(("Date", "Expense / Vendor", "Category", "Type", "Amount"), rows)


def search_box(query, placeholder):
    return (f'<form class="searchbar" method="get"><label for="search">Search</label>'
            f'<input id="search" type="search" name="q" value="{safe(query)}" placeholder="{safe(placeholder)}">'
            '<button>Search</button></form>')
