"""Validate spreadsheet imports and apply the entire catalog update in one transaction."""
import base64
import csv
import html
import io
import json
import re
import zipfile
from urllib.parse import urlsplit
from xml.etree import ElementTree

import commerce

COLUMNS = ("slug", "name", "price", "sizes", "collection", "image", "available", "fabric", "description")
TEMPLATE = "slug,name,price,sizes,collection,image,available,fabric,description\n"
MAX_BYTES = 500_000
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def spreadsheet(raw, extension):
    if extension == "csv":
        try:
            return list(csv.reader(io.StringIO(raw.decode("utf-8-sig")), strict=True))
        except (UnicodeError, csv.Error) as error:
            raise ValueError("Save your sheet as UTF-8 CSV or Excel XLSX.") from error
    if extension != "xlsx":
        raise ValueError("Choose a CSV or XLSX sheet.")
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as workbook:
            names = workbook.namelist()
            if sum(item.file_size for item in workbook.infolist()) > 5_000_000:
                raise ValueError("Excel sheet is too large.")
            shared = []
            if "xl/sharedStrings.xml" in names:
                strings = ElementTree.fromstring(workbook.read("xl/sharedStrings.xml"))
                shared = ["".join(t.text or "" for t in s.iter(NS + "t")) for s in strings]
            sheet = ElementTree.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
            rows = []
            previous = 0
            for row in sheet.iter(NS + "row"):
                row_number = int(row.get("r", str(previous + 1)))
                if row_number <= previous or row_number > 1000:
                    raise ValueError("Keep the product data within the first 1,000 rows.")
                rows.extend([] for _ in range(row_number - previous - 1))
                previous = row_number
                values = [""] * len(COLUMNS)
                for cell in row:
                    column = re.match(r"[A-Z]+", cell.get("r", ""))
                    if not column:
                        raise ValueError("Invalid cell reference.")
                    index = ord(column[0]) - ord("A")
                    value = cell.findtext(NS + "v", default="")
                    if cell.get("t") == "s":
                        value = shared[int(value)]
                    elif cell.get("t") == "inlineStr":
                        value = "".join(t.text or "" for t in cell.iter(NS + "t"))
                    if not value and cell.find(NS + "f") is None:
                        continue
                    if len(column[0]) != 1 or index >= len(COLUMNS):
                        raise ValueError(f"Row {row_number} has data beyond the template columns.")
                    if cell.find(NS + "f") is not None:
                        raise ValueError(f"Row {row_number} contains a formula. Paste values before uploading.")
                    values[index] = value
                rows.append(values)
            return rows
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError, IndexError, RuntimeError) as error:
        raise ValueError("The Excel workbook could not be read. Use the first worksheet or save as CSV.") from error


def validate(con, catalog, site, encoded, extension):
    try:
        raw = base64.b64decode(encoded, validate=True)
    except ValueError as error:
        raise ValueError("Choose a valid spreadsheet.") from error
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("Choose a spreadsheet up to 500 KB.")
    rows = spreadsheet(raw, extension)
    if not rows or tuple(value.strip().lower() for value in rows[0]) != COLUMNS:
        raise ValueError("Use the template headers in their original order.")
    known = commerce.metadata(con, catalog)
    seen, batch, errors = set(), [], []
    for number, values in enumerate(rows[1:], 2):
        if not any(values):
            continue
        try:
            if len(values) > len(COLUMNS):
                raise ValueError("Too many columns.")
            data = dict(zip(COLUMNS, (value.strip() for value in values + [""] * (len(COLUMNS) - len(values)))))
            slug, name = data["slug"], data["name"]
            if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,119}", slug) or slug == "new" or slug in seen:
                raise ValueError("Enter a unique product slug using lowercase letters, digits and hyphens.")
            seen.add(slug)
            price_text = data["price"]
            if not name or len(name) > 140 or not re.fullmatch(r"[0-9]{1,7}", price_text) or not 1 <= int(price_text) <= 1_000_000:
                raise ValueError("Enter a product name and a whole PKR price from 1 to 1,000,000.")
            previous = known.get(slug, {})
            previous_row = con.execute("SELECT sizes,available FROM products WHERE slug=?", (slug,)).fetchone()
            previous_collections = previous.get("collectionSlugs", [])
            previous_type = next((value for value in ("unstitched", "waistcoat") if value in previous_collections), "ready")
            collection = data["collection"] or previous_type
            if collection not in ("ready", "unstitched", "waistcoat"):
                raise ValueError("Collection must be ready, unstitched or waistcoat.")
            sizes_text = data["sizes"]
            sizes = (list(dict.fromkeys(s.strip() for s in sizes_text.split(",") if s.strip())) if sizes_text
                     else json.loads(previous_row["sizes"]) if previous_row else [])
            if len(sizes) > 20 or any(len(size) > 24 for size in sizes):
                raise ValueError("Enter up to 20 comma-separated sizes.")
            if collection == "unstitched":
                sizes = []
            stock_keys = {row[0] for row in con.execute("SELECT size FROM stock WHERE slug=?", (slug,))}
            previously_unstitched = "unstitched" in previous.get("collectionSlugs", []) or "unstitched" in previous.get("name", "").lower()
            if stock_keys and (set(sizes) != set(json.loads(previous_row["sizes"])) or
                               (collection == "unstitched") != previously_unstitched):
                raise ValueError("Change sizes and collection for stock-tracked items in Products.")
            available = data["available"].lower()
            if available not in ("", "yes", "no"):
                raise ValueError("Available must be yes or no.")
            available = available == "yes" if available else bool(previous_row["available"]) if previous_row else True
            image = data["image"]
            photos = previous.get("images", [])
            if image:
                image = image.removeprefix("/")
                if image.startswith("media/"):
                    target = (site / image).resolve()
                    if not target.is_relative_to((site / "media").resolve()) or not target.is_file():
                        raise ValueError("Media image file was not found.")
                    if target.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                        raise ValueError("Use a JPEG, PNG or WebP image.")
                else:
                    url = urlsplit(image)
                    if url.scheme != "https" or url.netloc != "res.cloudinary.com" or "/image/upload/" not in url.path:
                        raise ValueError("Use a Cloudinary image URL or a path to an existing media image.")
                photos = [image, *[photo for photo in photos if photo != image]]
            if not photos:
                raise ValueError("New products need an image.")
            if len(data["fabric"]) > 90 or len(data["description"]) > 2000:
                raise ValueError("Fabric or description is too long.")
            collections = [value for value in previous.get("collectionSlugs", []) if value not in {"unstitched", "waistcoat", "ready"}]
            if collection != "ready":
                collections.append(collection)
            product = dict(previous, slug=slug, name=name, price=int(price_text), sizes=sizes,
                           inStock=available, isNew=previous.get("isNew", True), images=photos, collectionSlugs=collections,
                           fabric=data["fabric"] or previous.get("fabric", ""),
                           description=data["description"] or previous.get("description", ""),
                           colors=previous.get("colors", []))
            batch.append((product, previous_row is not None))
        except ValueError as error:
            errors.append(f"Row {number}: {error}")
        if len(batch) > 500 or len(errors) >= 20:
            errors.append("Upload up to 500 product rows and correct the errors above.")
            break
    if not batch and not errors:
        errors.append("Add at least one product row.")
    return batch, errors


def apply(con, batch):
    for product, _ in batch:
        con.execute("""INSERT INTO products VALUES (?,?,?,?,?)
          ON CONFLICT(slug) DO UPDATE SET name=excluded.name,price=excluded.price,
          sizes=excluded.sizes,available=excluded.available""",
          (product["slug"], product["name"], product["price"], json.dumps(product["sizes"]), product["inStock"]))
        con.execute("""INSERT INTO product_details VALUES (?,?)
          ON CONFLICT(slug) DO UPDATE SET data=excluded.data""", (product["slug"], json.dumps(product)))


def page(csrf, preview=None, errors=(), encoded="", extension="", saved=""):
    esc = html.escape
    status = f'<p class="notice" role="status">{esc(saved)} products imported.</p>' if saved.isdecimal() else ""
    error_block = ('<ul class="notice" role="alert">' + "".join(f"<li>{esc(error)}</li>" for error in errors) + "</ul>") if errors else ""
    review = ""
    if preview and not errors:
        entries = "".join(f'<li>{esc(product["name"])} · Rs {product["price"]:,} · {"Update" if existing else "New"}</li>'
                          for product, existing in preview)
        review = f'''<section class="workspace card"><h2>Review {len(preview)} products</h2><ul>{entries}</ul>
          <form method="post">{csrf}<input type="hidden" name="sheet" value="{esc(encoded)}">
          <input type="hidden" name="extension" value="{esc(extension)}">
          <button name="action" value="apply">Import products</button></form></section>'''
    return f'''<h1>Bulk product upload</h1>{status}
      <p><a href="/admin/products-template.csv" download>Download spreadsheet template</a></p>
      <p>Open the template in Excel or Google Sheets. Add one row per collar or standalone product, then upload your CSV or XLSX.
      Keep the same slug to update an existing product. For collar groups use the same slug prefix followed by
      -sherwani-collar-shalwar-kameez, -shirt-collar-shalwar-kameez or -round-neck-shalwar-kameez.</p>
      <p>New products need a Cloudinary image link or an existing store image path such as media/24-0.jpg.
      Blank optional fields keep existing details on an update.</p>{error_block}{review}
      <form method="post" id="bulk-upload">{csrf}
        <label>Product spreadsheet<input type="file" accept=".csv,.xlsx" id="bulk-file" required></label>
        <input type="hidden" name="sheet"><input type="hidden" name="extension">
        <button>Preview import</button>
      </form><script defer src="/admin-bulk.js"></script>'''
