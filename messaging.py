"""Order messages sent by an authenticated admin, with private provider settings."""
import base64
import json
import os
import re
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

EMAIL = re.compile(r"[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+")
TEMPLATES = {"confirmed": "Order confirmation", "status": "Order status", "dispatched": "Dispatch update"}


def address(channel, value):
    value = str(value).strip()
    if channel == "email":
        if len(value) <= 254 and EMAIL.fullmatch(value):
            return value
        raise ValueError("Enter a valid email address.")
    value = re.sub(r"[\s()-]", "", value)
    if re.fullmatch(r"03\d{9}", value):
        value = "+92" + value[1:]
    elif re.fullmatch(r"923\d{9}", value):
        value = "+" + value
    if re.fullmatch(r"\+[1-9]\d{7,14}", value):
        return value
    raise ValueError("Enter a valid phone number, such as +923001234567.")


def setup_present(folder):
    return bool(os.getenv("MEHRAB_MESSAGING_JSON")) or (folder / "messaging.json").is_file()


def configuration(folder, channel):
    path = folder / "messaging.json"
    if not setup_present(folder):
        raise ValueError("Set up private/messaging.json before sending. See README.txt.")
    try:
        settings = json.loads(os.getenv("MEHRAB_MESSAGING_JSON") or path.read_text(encoding="utf-8")).get(channel)
        if isinstance(settings, dict) and settings.get("enabled") is True:
            return settings
    except (ValueError, AttributeError, OSError):
        raise ValueError("Check the messaging configuration in README.txt.") from None
    raise ValueError(f"{channel.upper()} is disabled in private/messaging.json.")


def compose(order, template, note):
    heading = TEMPLATES[template]
    if template == "confirmed" and order["status"] != "Confirmed":
        raise ValueError("Set the order status to Confirmed before sending a confirmation.")
    if template == "dispatched" and order["status"] != "Dispatched":
        raise ValueError("Set the order status to Dispatched before sending a dispatch update.")
    subject = f"Mehrab · {heading} · {order['id']}"
    body = f"Mehrab order {order['id']}: {order['status']}."
    if template == "confirmed":
        body += f" Total PKR {order['subtotal'] + order['delivery_fee']:,}."
    if note:
        body += " " + note
    return subject, body


class ProviderRejected(Exception):
    pass


def send(channel, config, recipient, subject, body, request_id=None):
    if channel == "email":
        key = config["api_key"].strip()
        if not key.startswith("re_") or any(c.isspace() for c in key):
            raise ValueError("Check the Resend API key in private/messaging.json.")
        sender = address("email", config["from"])
        fields = {"from": sender, "to": [recipient], "subject": subject, "text": body}
        headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json",
                   "User-Agent": "Mehrab-Admin/1.0"}
        if request_id:
            headers["Idempotency-Key"] = "mehrab-" + request_id
        request = Request("https://api.resend.com/emails", json.dumps(fields).encode(), headers)
        try:
            with urlopen(request, timeout=12) as response:
                result = json.load(response)
        except HTTPError as error:
            if error.code in (400, 401, 403, 405, 422, 429):
                raise ProviderRejected from None
            raise
        return result["id"]
    sid = config["account_sid"]
    if not re.fullmatch(r"AC[0-9a-fA-F]{32}", sid):
        raise ValueError("Check your Twilio Account SID.")
    fields = {"To": recipient, "Body": body}
    if config.get("messaging_service_sid"):
        fields["MessagingServiceSid"] = config["messaging_service_sid"]
    else:
        fields["From"] = config["from"]
    auth = base64.b64encode(f'{sid}:{config["auth_token"]}'.encode()).decode()
    request = Request(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                      data=urlencode(fields).encode(), headers={"Authorization": "Basic " + auth})
    try:
        with urlopen(request, timeout=12) as response:
            result = json.load(response)
    except HTTPError as error:
        if 400 <= error.code < 500:
            raise ProviderRejected from None
        raise
    if result.get("status") in ("failed", "undelivered"):
        raise ProviderRejected
    return result["sid"]
