"""Local policy links and version recorded on checkout."""
VERSION = "2026-08-31"
POLICIES = {
    "/privacy": ("Privacy Policy", "https://mehrabessentials.com/privacy",
        "Mehrab describes the information it collects, how it handles orders and communications, "
        "when it shares data with providers, how long it keeps information, and how customers can request changes."),
    "/terms": ("Terms &amp; Conditions", "https://mehrabessentials.com/terms",
        "Mehrab sets out how orders are accepted, how prices and delivery work, and which rules apply "
        "to offers, cancellations, exchanges and refunds."),
}


def content(route):
    title, url, summary = POLICIES[route]
    return f'''<h1>{title}</h1><p>Effective 31 August 2026</p><p>{summary}</p>
        <p><a class="checkout-primary" href="{url}" target="_blank" rel="noopener noreferrer">Read the official {title}</a></p>'''
