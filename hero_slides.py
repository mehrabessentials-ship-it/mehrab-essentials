"""Homepage banners persisted in the local admin database."""
import html
from urllib.parse import urlsplit

import commerce

ROUTE = "/admin/slides"
DEFAULTS = (
    ("Riwayat-e-Baaft", "Textured shalwar kameez in navy and off-white.", "Shop the collection",
     "#shop", "riwayat", "/media/campaign-stone.webp", "/media/campaign-stone-mobile.webp", "campaign"),
    ("Ready to wear", "Stitched shalwar kameez for everyday wear.", "Shop stitched suits",
     "#shop", "ready", "/media/24-0.jpg", "", "hero-ready"),
    ("Charcoal", "One color, three collar styles.", "Explore the collars",
     "/products/mehrab-formal-smoky-grey-sherwani-collar-shalwar-kameez", "", "/media/3-0.webp", "", "hero-charcoal"),
    ("Waistcoats", "A tailored layer for special occasions.", "Shop waistcoats",
     "#shop", "waistcoat", "/media/0-0.webp", "", "hero-waistcoat"),
)
FIELDS = ("title", "description", "label", "link", "category", "image", "mobile", "theme")

def esc(value):
    return html.escape(str(value), quote=True)

def image_url(value):
    return "/" + value.lstrip("/") if value and not value.startswith("https://") else value


def initialize(con):
    con.execute("""CREATE TABLE IF NOT EXISTS hero_slides (
        id INTEGER PRIMARY KEY, title TEXT, description TEXT, label TEXT, link TEXT,
        category TEXT, image TEXT, mobile TEXT, theme TEXT, position INTEGER, active INTEGER
    )""")
    if not con.execute("INSERT OR IGNORE INTO config VALUES ('hero_slides_seeded','1')").rowcount:
        return
    legacy = con.execute("SELECT value FROM config WHERE key='home_banner'").fetchone()
    for position, slide in enumerate(DEFAULTS, 1):
        if position == 1 and legacy:
            slide = (*slide[:5], legacy[0], "", slide[7])
        con.execute("""INSERT INTO hero_slides
            (title,description,label,link,category,image,mobile,theme,position,active)
            VALUES (?,?,?,?,?,?,?,?,?,1)""", (*slide, position * 10))

def slides(con, public=False):
    where = "WHERE active = 1" if public else ""
    return con.execute(f"SELECT * FROM hero_slides {where} ORDER BY position,id").fetchall()

def render(rows, controls):
    if not rows:
        return ""
    output = []
    for index, row in enumerate(rows):
        values = {key: esc(row[key]) for key in FIELDS}
        for key in ("image", "mobile"):
            values[key] = esc(image_url(row[key]))
        title, description = values["title"], values["description"]
        is_campaign = row["theme"] == "campaign"
        theme = "campaign" if is_campaign else f'hero-editorial {values["theme"]}'
        copy = "campaign-copy" if is_campaign else "hero-editorial-copy"
        hidden = " hidden" if index else ""
        category = f' data-category="{values["category"]}"' if row["category"] else ""
        cta = f'<a class="cta" href="{values["link"]}"{category}>{values["label"]}</a>' if row["link"] else ""
        source = f'<source media="(max-width: 680px)" srcset="{values["mobile"]}">' if row["mobile"] else ""
        priority = 'loading="lazy"' if index else 'fetchpriority="high"'
        photo = f'<picture>{source}<img src="{values["image"]}" alt="" {priority}></picture>'
        if not is_campaign:
            photo = f'<div class="hero-editorial-photo">{photo}</div>'
        tag = "h2" if index else "h1"
        output.append(f'''<div class="hero-slide {theme}" role="group" aria-roledescription="slide" aria-label="{title}"{hidden}>
            {photo}<div class="{copy}"><{tag}>{title}</{tag}>
            {f"<p>{description}</p>" if description else ""}{cta}</div></div>''')
    return ('<section class="hero-slider" aria-label="Homepage banners" aria-roledescription="carousel">'
            + "".join(output) + (controls if len(rows) > 1 else "") + "</section>")

def admin(con, csrf, field):
    def editor(row=None):
        data = dict(row) if row else dict.fromkeys(FIELDS, "")
        ident = data.get("id", "new")
        title = esc(data["title"]) if row else "Add a slide"
        status = (" · Active" if data["active"] else " · Hidden") if row else ""
        images = []
        for key, label in (("image", "Banner image"), ("mobile", "Mobile image (optional)")):
            preview = f'<img class="slide-preview" src="{esc(image_url(data[key]))}" alt="Current {label.lower()}">' if data[key] else ""
            required = "required" if key == "image" and not row else ""
            images.append(f'''<label>{label}{preview}
                <input type="file" accept="image/jpeg,image/png,image/webp" data-photo-input="{key}_data" {required}>
                </label><input type="hidden" name="{key}_data">''')
        remove_mobile = ('<label class="slide-check"><input type="checkbox" name="remove_mobile" value="1"> Use desktop image on mobile</label>'
                         if data["mobile"] else "")
        checked = "checked" if row and data["active"] else ""
        return f'''<details class="workspace card slide-editor" {"open" if not row else ""}>
            <summary>{title}{status}</summary>
            <form method="post" action="{ROUTE}?slide={ident}">{csrf}
            {field("title", "Heading", data["title"])}
            <label>Description<textarea name="description" maxlength="200">{esc(data["description"])}</textarea></label>
            {field("label", "Button text", data["label"], required=False)}
            {field("link", "Button link (e.g. #shop, /products/… or https://…)", data["link"], required=False)}
            {field("position", "Display order (lowest first)", data.get("position", 50), "number")}
            {"".join(images)}{remove_mobile}
            <details class="slide-mobile-preview"><summary>Preview on phone</summary>
              <div class="slide-preview-frame" data-mobile-preview>
                <img alt="" src="{esc(image_url(data["mobile"] or data["image"]))}" {"hidden" if not data["image"] else ""}>
                <strong>{esc(data["title"])}</strong><p>{esc(data["description"])}</p><span>{esc(data["label"])}</span>
              </div></details>
            <label class="slide-check"><input type="checkbox" name="active" value="1" {checked}> Active on storefront</label>
            <button>Save slide</button></form></details>'''

    return ('''<h1>Homepage slider</h1><p>Active slides appear on the homepage in display order.
         Use JPEG, PNG or WebP images up to 3 MB each. A separate mobile image lets you crop it for phones.</p>'''
            + "".join(editor(row) for row in slides(con)) + editor()
            + '<script defer src="/admin-photo.js"></script><script defer src="/admin-slide-preview.js"></script>')

def save(con, ident, form, site, cloud_config):
    row = None
    if ident != "new":
        if not ident.isascii() or not ident.isdecimal() or len(ident) > 10:
            raise ValueError("Choose a valid slide.")
        row = con.execute("SELECT * FROM hero_slides WHERE id=?", (ident,)).fetchone()
        if row is None:
            raise ValueError("Slide not found.")
    title, description, label, link = (form[key].strip() for key in ("title", "description", "label", "link"))
    if not title or len(title) > 80 or len(description) > 200 or len(label) > 50 or len(link) > 500:
        raise ValueError("Enter a heading up to 80 characters, a description up to 200, and button text up to 50.")
    if bool(link) != bool(label):
        raise ValueError("Enter both button text and link, or leave both blank.")
    if link:
        if any(char.isspace() or ord(char) < 32 for char in link) or "\\" in link or link.startswith("//"):
            raise ValueError("Enter a valid storefront path or HTTPS link.")
        parsed = urlsplit(link)
        if not (link.startswith(("/", "#")) or (parsed.scheme == "https" and parsed.hostname and not parsed.username)):
            raise ValueError("Enter a storefront path, page anchor, or HTTPS link.")
    position = int(form["position"])
    if not 0 <= position <= 9999:
        raise ValueError("Set display order between 0 and 9999.")
    image = row["image"] if row else ""
    mobile = row["mobile"] if row and form.get("remove_mobile") != "1" else ""
    if form.get("image_data"):
        image = commerce.photo(site, form["image_data"], cloud_config)
    if not image:
        raise ValueError("Upload a banner image.")
    if form.get("mobile_data"):
        mobile = commerce.photo(site, form["mobile_data"], cloud_config)
    category = row["category"] if row and link == row["link"] else ""
    theme = row["theme"] if row else "hero-ready"
    values = (title, description, label, link, category, image, mobile, theme, position, int(form.get("active") == "1"))
    if row:
        con.execute("""UPDATE hero_slides SET title=?,description=?,label=?,link=?,category=?,
                       image=?,mobile=?,theme=?,position=?,active=? WHERE id=?""", (*values, ident))
    else:
        con.execute("""INSERT INTO hero_slides
            (title,description,label,link,category,image,mobile,theme,position,active)
            VALUES (?,?,?,?,?,?,?,?,?,?)""", values)
