"""Optional Cloudinary storage for admin-uploaded product and banner photos."""
import base64
import json
import os
import re
import secrets
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def upload(config_path, raw, extension):
    if not config_path.is_file() and not os.getenv("MEHRAB_CLOUDINARY_JSON"):
        if os.getenv("VERCEL") or os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL"):
            raise ValueError("Set MEHRAB_CLOUDINARY_JSON before uploading photos.")
        return None
    try:
        config = json.loads(os.getenv("MEHRAB_CLOUDINARY_JSON") or config_path.read_text(encoding="utf-8"))
        cloud, key, secret = (config[name].strip() for name in ("cloud_name", "api_key", "api_secret"))
        if not re.fullmatch(r"[A-Za-z0-9_-]+", cloud) or not key or not secret:
            raise ValueError
    except (OSError, ValueError, AttributeError, KeyError, TypeError):
        raise ValueError("Check private/cloudinary.json for Cloudinary setup.") from None
    boundary = secrets.token_hex(24)
    mime = {"jpg":"jpeg","png":"png","webp":"webp"}[extension]
    body = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="mehrab.{extension}"\r\n'
        f'Content-Type: image/{mime}\r\n\r\n'
    ).encode() + raw + f"\r\n--{boundary}--\r\n".encode()
    auth = base64.b64encode(f"{key}:{secret}".encode()).decode()
    request = Request(f"https://api.cloudinary.com/v1_1/{cloud}/image/upload", body,
                      {"Authorization":"Basic "+auth, "Content-Type":"multipart/form-data; boundary="+boundary})
    try:
        with urlopen(request, timeout=30) as response:
            url = json.load(response)["secure_url"]
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.netloc != "res.cloudinary.com" or not parts.path.startswith(f"/{cloud}/"):
            raise ValueError
        return url
    except (OSError, ValueError, KeyError, TypeError):
        raise ValueError("Cloudinary upload failed. Check credentials and connectivity, then retry.") from None
