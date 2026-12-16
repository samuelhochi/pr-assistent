#!/usr/bin/env python3
"""
Lokaler Helfer für den Medien- und PR-Assistenten der Grundrechtsinitiative.

- Anmeldung (Name + E-Mail + Passwort), Benutzerverwaltung, Sitzungen  → auth.py
- stellt die App offline unter http://127.0.0.1:8765 bereit (Ordner ../dist)
- E-Mail über Gmail (SMTP versenden, IMAP Medienanfragen abrufen) mit App-Passwort
- LinkedIn-Beiträge (REST-API), Facebook-Verbindungstest (Graph-API)
- Nachrichten-Feeds (Bing, Google), Text von grundrechtsinitiative.ch

Nur Python-Standardbibliothek. Lauscht ausschliesslich auf 127.0.0.1.
Zugangsdaten stehen nur in helper/config.json, Konten in helper/users.json – beide nie einchecken.
"""
from __future__ import annotations

import base64
import email
import email.utils
import html
import imaplib
import json
import mimetypes
import os
import re
import secrets
import smtplib
import ssl
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.header import decode_header, make_header
from email.message import EmailMessage
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import auth  # noqa: E402

VERSION = "2.2.0"
CONFIG_PATH = Path(os.environ.get("HWA_CONFIG") or HERE / "config.json")
SENT_LOG = Path(os.environ.get("HWA_SENT_LOG") or HERE / "sent_log.json")
STATIC_DIR = (HERE.parent / "dist").resolve()
LOCK = threading.Lock()
SITE_HOST = "grundrechtsinitiative.ch"

PAGES_ORIGIN = "https://samuelhochi.github.io"

DEFAULT_CONFIG = {
    "port": 8765,
    "helper_key": "",
    "allowed_origins": ["http://127.0.0.1:8765", "http://localhost:8765", "https://samuelhochi.github.io"],
    "gmail": {"address": "", "app_password": "", "sender_name": ""},
    "linkedin": {"access_token": "", "author_urn": "", "api_version": "202510"},
    "facebook": {"page_id": "", "page_access_token": ""},
    "source_dir": "",
    "media_keywords": ["Medienanfrage", "Interview", "Anfrage", "Journalist", "Redaktion", "Presse", "Stellungnahme", "Recherche"],
}
# Felder, die Administratoren in der App ändern dürfen; geheime Felder werden nie zurückgegeben.
EDITABLE = {
    "gmail.address": False, "gmail.app_password": True, "gmail.sender_name": False,
    "linkedin.access_token": True, "linkedin.author_urn": False, "linkedin.api_version": False,
    "facebook.page_id": False, "facebook.page_access_token": True,
    "allowed_origins": False, "media_keywords": False, "source_dir": False,
}


def save_config(cfg: dict) -> None:
    tmp = CONFIG_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(CONFIG_PATH)
    try:
        os.chmod(CONFIG_PATH, 0o600)
    except OSError:
        pass


def load_config() -> dict:
    if not CONFIG_PATH.exists():
        cfg = json.loads(json.dumps(DEFAULT_CONFIG))
        cfg["helper_key"] = secrets.token_urlsafe(24)
        save_config(cfg)
        print(f"Neue Konfiguration angelegt: {CONFIG_PATH}")
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    for k, v in DEFAULT_CONFIG.items():
        if isinstance(v, dict):
            cfg.setdefault(k, {})
            for kk, vv in v.items():
                cfg[k].setdefault(kk, vv)
        else:
            cfg.setdefault(k, v)
    changed = False
    if not cfg.get("helper_key"):
        cfg["helper_key"] = secrets.token_urlsafe(24)
        changed = True
    # Fassung auf GitHub Pages (Helfer-Schlüssel bleibt trotzdem nötig)
    if PAGES_ORIGIN not in cfg.get("allowed_origins", []):
        cfg["allowed_origins"] = [*cfg.get("allowed_origins", []), PAGES_ORIGIN]
        changed = True
    if changed:
        save_config(cfg)
    return cfg


CFG = load_config()


def sent_log() -> dict:
    try:
        return json.loads(SENT_LOG.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_sent_log(data: dict) -> None:
    tmp = SENT_LOG.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
    tmp.replace(SENT_LOG)


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------- Netz
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) HeimatWerteAssistent/2.1"


def fetch(url: str, timeout: int = 15) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de-CH,de;q=0.9"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(5_000_000)


def parse_date(s: str | None) -> str | None:
    if not s:
        return None
    try:
        return email.utils.parsedate_to_datetime(s).isoformat()
    except Exception:
        return None


def strip_tags(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


# ---------------------------------------------------------------- Feeds
def feed_bing(q: str) -> list[dict]:
    url = "https://www.bing.com/news/search?" + urllib.parse.urlencode({"q": q, "format": "rss", "setlang": "de-CH", "cc": "CH"})
    root = ET.fromstring(fetch(url))
    out = []
    for it in root.iter("item"):
        link = it.findtext("link") or ""
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(link).query)
        if "url" in qs:
            link = qs["url"][0]
        source = ""
        for el in it:
            if el.tag.endswith("Source"):
                source = el.text or ""
        out.append({
            "title": strip_tags(it.findtext("title") or ""), "url": link,
            "source": source or urllib.parse.urlparse(link).hostname or "",
            "publishedAt": parse_date(it.findtext("pubDate")),
            "snippet": strip_tags(it.findtext("description") or "")[:400], "origin": "bing",
        })
    return out


def feed_google(q: str) -> list[dict]:
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q, "hl": "de-CH", "gl": "CH", "ceid": "CH:de"})
    root = ET.fromstring(fetch(url))
    out = []
    for it in root.iter("item"):
        title = strip_tags(it.findtext("title") or "")
        src_el = it.find("source")
        source = src_el.text if src_el is not None and src_el.text else ""
        source_url = src_el.get("url") if src_el is not None else None
        if source and title.endswith(" - " + source):
            title = title[: -len(source) - 3]
        out.append({"title": title, "url": it.findtext("link") or "", "source": source, "publishedAt": parse_date(it.findtext("pubDate")), "snippet": "", "origin": "google", "sourceUrl": source_url})
    return out


def feeds(q: str) -> dict:
    items, errors = [], []
    for name, fn in (("Bing", feed_bing), ("Google", feed_google)):
        try:
            items += fn(q)
        except Exception as e:  # noqa: BLE001
            errors.append(f"{name}-Feed für «{q}» nicht erreichbar ({type(e).__name__})")
    items = [i for i in items if i["url"].startswith("http") and i["title"]]
    return {"items": items[:150], "errors": errors}


# ---------------------------------------------------------------- Webseite grundrechtsinitiative.ch
class _TextExtractor(HTMLParser):
    """Wandelt den Hauptinhalt einer Seite in einfaches Markdown um (Titel, Absätze, Listen, Links)."""
    SKIP = {"script", "style", "noscript", "nav", "header", "footer", "form", "svg", "button", "iframe"}
    BLOCK = {"p": "", "h1": "# ", "h2": "## ", "h3": "### ", "h4": "### ", "li": "- ", "blockquote": "> "}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.buf: list[str] = []
        self.prefix = ""
        self.skip = 0
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag == "title":
            self._in_title = True
        elif tag in self.BLOCK and not self.skip:
            self.flush()
            self.prefix = self.BLOCK[tag]
        elif tag == "br" and not self.skip:
            self.buf.append(" ")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        elif tag == "title":
            self._in_title = False
        elif tag in self.BLOCK and not self.skip:
            self.flush()

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self.skip:
            self.buf.append(data)

    def flush(self):
        text = " ".join("".join(self.buf).split())
        if text and len(text) > 1:
            self.out.append(self.prefix + text)
        self.buf = []
        self.prefix = ""


def site_text(path: str) -> dict:
    path = "/" + (path or "").lstrip("/")
    if ".." in path or "//" in path or not re.match(r"^/[\w\-/äöüéè]*$", path):
        raise ApiError("Ungültiger Seitenpfad.")
    url = f"https://{SITE_HOST}{path}"
    try:
        raw = fetch(url, timeout=20).decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        raise ApiError(f"Die Webseite {url} ist nicht erreichbar ({type(e).__name__}).", 502) from None
    p = _TextExtractor()
    p.feed(raw)
    p.flush()
    lines, seen = [], set()
    for line in p.out:  # Wiederholungen (Menüs, Cookie-Hinweise) entfernen
        if line in seen or re.search(r"cookie|datenschutzerkl|alle rechte vorbehalten", line, re.I):
            continue
        seen.add(line)
        lines.append(line)
    return {"url": url, "title": " ".join(p.title.split()), "markdown": "\n\n".join(lines), "fetchedAt": datetime.now(timezone.utc).isoformat()}


# ---------------------------------------------------------------- Gmail: Versand
def mail_ready() -> bool:
    g = CFG.get("gmail", {})
    return bool(g.get("address") and g.get("app_password"))


DATA_IMG = re.compile(r'src="data:(image/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=]+)"')


def build_message(p: dict, rcpt: str) -> EmailMessage:
    g = CFG["gmail"]
    msg = EmailMessage()
    msg["Subject"] = str(p.get("subject", ""))[:250]
    msg["From"] = email.utils.formataddr((g.get("sender_name") or "", g["address"]))
    msg["To"] = rcpt
    msg["Date"] = email.utils.formatdate(localtime=True)
    msg["Message-ID"] = email.utils.make_msgid(domain=g["address"].split("@")[-1])
    msg.set_content(str(p.get("text", "")))
    # Bilder der Signatur (Data-URLs) als eingebettete Anhänge (CID): Gmail & Co. blockieren Data-URLs.
    images: list[tuple[str, str, bytes]] = []

    def repl(m):
        cid = f"img{len(images) + 1}.{secrets.token_hex(4)}@hwa"
        images.append((cid, m.group(1), base64.b64decode(m.group(2))))
        return f'src="cid:{cid}"'

    body_html = DATA_IMG.sub(repl, str(p.get("html", "")))
    msg.add_alternative(body_html, subtype="html")
    if images:
        html_part = msg.get_payload()[1]
        for cid, mime, data in images:
            html_part.add_related(data, maintype="image", subtype=mime.split("/")[1].replace("jpg", "jpeg"), cid=f"<{cid}>")
    for a in p.get("attachments") or []:
        data = base64.b64decode(a["b64"])
        maintype, _, subtype = (a.get("type") or "application/octet-stream").partition("/")
        msg.add_attachment(data, maintype=maintype, subtype=subtype or "octet-stream", filename=a.get("name", "anhang"))
    return msg


def send_mail(p: dict) -> dict:
    if not mail_ready():
        raise ApiError("Gmail ist nicht eingerichtet (Admin › Kontoverknüpfungen).")
    g = CFG["gmail"]
    to = [t.strip().lower() for t in p.get("to", []) if isinstance(t, str) and re.match(r"^[^@\s]+@[^@\s]+\.[a-z]{2,}$", t.strip(), re.I)]
    if not to:
        raise ApiError("Keine gültigen Empfänger.")
    draft_id = str(p.get("draftId", ""))
    test = bool(p.get("test"))
    with LOCK:
        already = set(sent_log().get(draft_id, [])) if not test else set()
    targets = [t for t in to if t not in already]
    skipped = [t for t in to if t in already]
    sent: list[str] = []
    ctx = ssl.create_default_context()
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ctx, timeout=30) as s:
        s.login(g["address"], g["app_password"])
        for rcpt in targets:  # einzeln senden: Empfänger sehen einander nicht
            s.send_message(build_message(p, rcpt))
            sent.append(rcpt)
            if not test:
                with LOCK:
                    log = sent_log()
                    log.setdefault(draft_id, [])
                    if rcpt not in log[draft_id]:
                        log[draft_id].append(rcpt)
                    save_sent_log(log)
    return {"sent": sent, "skipped": skipped}


# ---------------------------------------------------------------- Gmail: Medienanfragen abrufen (IMAP)
def _dec(s: str | None) -> str:
    try:
        return str(make_header(decode_header(s or "")))
    except Exception:
        return s or ""


def _body_text(msg: email.message.Message) -> str:
    parts = msg.walk() if msg.is_multipart() else [msg]
    plain, htm = "", ""
    for part in parts:
        if part.get_content_maintype() == "multipart" or part.get("Content-Disposition", "").startswith("attachment"):
            continue
        try:
            payload = part.get_payload(decode=True) or b""
            text = payload.decode(part.get_content_charset() or "utf-8", "replace")
        except Exception:
            continue
        if part.get_content_type() == "text/plain" and not plain:
            plain = text
        elif part.get_content_type() == "text/html" and not htm:
            htm = strip_tags(text)
    return (plain or htm).strip()


def match_keywords(subject: str, body: str, keywords: list[str]) -> list[str]:
    hay = f"{subject}\n{body[:3000]}".lower()
    return [k for k in keywords if k.strip() and k.lower() in hay]


def fetch_media_requests(days: int = 30) -> dict:
    if not mail_ready():
        raise ApiError("Das E-Mail-Konto ist nicht verbunden (Admin › Kontoverknüpfungen).")
    g = CFG["gmail"]
    keywords = CFG.get("media_keywords") or DEFAULT_CONFIG["media_keywords"]
    since = (datetime.now() - timedelta(days=max(1, min(days, 365)))).strftime("%d-%b-%Y")
    items = []
    try:
        imap = imaplib.IMAP4_SSL("imap.gmail.com", 993, ssl_context=ssl.create_default_context(), timeout=30)
    except TypeError:  # ältere Python-Versionen ohne timeout
        imap = imaplib.IMAP4_SSL("imap.gmail.com", 993, ssl_context=ssl.create_default_context())
    try:
        imap.login(g["address"], g["app_password"])
        imap.select("INBOX", readonly=True)
        typ, data = imap.search(None, "SINCE", since)
        ids = (data[0] or b"").split()[-300:]
        for i in reversed(ids):
            typ, msg_data = imap.fetch(i, "(BODY.PEEK[])")
            if typ != "OK" or not msg_data or not isinstance(msg_data[0], tuple):
                continue
            msg = email.message_from_bytes(msg_data[0][1])
            subject = _dec(msg.get("Subject"))
            body = _body_text(msg)
            hits = match_keywords(subject, body, keywords)
            if not hits:
                continue
            name, addr = email.utils.parseaddr(_dec(msg.get("From")))
            items.append({
                "messageId": (msg.get("Message-ID") or "").strip() or f"imap-{i.decode()}",
                "subject": subject, "fromName": name, "fromEmail": addr.lower(),
                "receivedAt": parse_date(msg.get("Date")), "snippet": body[:1500], "keywords": hits,
            })
            if len(items) >= 100:
                break
    except imaplib.IMAP4.error as e:
        raise ApiError(f"Anmeldung am E-Mail-Postfach fehlgeschlagen ({e}). IMAP in Gmail aktiviert und App-Passwort korrekt?", 502) from None
    finally:
        try:
            imap.logout()
        except Exception:
            pass
    return {"items": items, "keywords": keywords}


# ---------------------------------------------------------------- LinkedIn
def linkedin_ready() -> bool:
    li = CFG.get("linkedin", {})
    return bool(li.get("access_token") and li.get("author_urn"))


def li_escape(text: str) -> str:
    # «little text format» von LinkedIn: diese Zeichen müssen maskiert werden
    return re.sub(r"([\\|{}@\[\]()<>#*_~])", r"\\\1", text)


def li_request(method: str, url: str, body: dict | bytes | None = None, content_type: str = "application/json") -> tuple[int, dict, dict]:
    li = CFG["linkedin"]
    data = json.dumps(body).encode() if isinstance(body, dict) else body
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {li['access_token']}")
    req.add_header("LinkedIn-Version", str(li.get("api_version") or "202510"))
    req.add_header("X-Restli-Protocol-Version", "2.0.0")
    if data is not None:
        req.add_header("Content-Type", content_type)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return r.status, dict(r.headers), (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        raise ApiError(f"LinkedIn meldet Fehler {e.code}: {detail}", 502) from None


def post_linkedin(p: dict) -> dict:
    if not linkedin_ready():
        raise ApiError("LinkedIn ist nicht verbunden (Admin › Kontoverknüpfungen).")
    draft_id = str(p.get("draftId", ""))
    with LOCK:
        if sent_log().get(f"linkedin:{draft_id}"):
            raise ApiError("Dieser Entwurf wurde bereits auf LinkedIn veröffentlicht.")
    author = CFG["linkedin"]["author_urn"]
    content = None
    img = p.get("image")
    if img and img.get("b64"):
        _, _, init = li_request("POST", "https://api.linkedin.com/rest/images?action=initializeUpload", {"initializeUploadRequest": {"owner": author}})
        li_request("PUT", init["value"]["uploadUrl"], base64.b64decode(img["b64"]), img.get("type") or "image/jpeg")
        content = {"media": {"id": init["value"]["image"]}}
    body = {
        "author": author, "commentary": li_escape(str(p.get("text", ""))), "visibility": "PUBLIC",
        "distribution": {"feedDistribution": "MAIN_FEED", "targetEntities": [], "thirdPartyDistributionChannels": []},
        "lifecycleState": "PUBLISHED", "isReshareDisabledByAuthor": False,
    }
    if content:
        body["content"] = content
    _, headers, _ = li_request("POST", "https://api.linkedin.com/rest/posts", body)
    post_id = headers.get("x-restli-id") or headers.get("X-RestLi-Id") or ""
    with LOCK:
        log = sent_log()
        log[f"linkedin:{draft_id}"] = [post_id]
        save_sent_log(log)
    return {"id": post_id, "url": f"https://www.linkedin.com/feed/update/{post_id}/" if post_id else None}


# ---------------------------------------------------------------- Verbindungen
def facebook_ready() -> bool:
    fb = CFG.get("facebook", {})
    return bool(fb.get("page_id") and fb.get("page_access_token"))


def connections() -> dict:
    return {
        "email": {"configured": mail_ready(), "account": CFG["gmail"].get("address") or None},
        "linkedin": {"configured": linkedin_ready(), "account": CFG["linkedin"].get("author_urn") or None},
        "facebook": {"configured": facebook_ready(), "account": CFG["facebook"].get("page_id") or None},
        "openai": {"configured": False, "account": None, "mode": "manuell"},
    }


def test_connection(name: str) -> dict:
    """Prüft eine Verbindung tatsächlich (Anmeldung beim Dienst), ohne etwas zu senden."""
    try:
        if name == "email":
            if not mail_ready():
                raise ApiError("Nicht eingerichtet.")
            with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context(), timeout=20) as s:
                s.login(CFG["gmail"]["address"], CFG["gmail"]["app_password"])
            return {"ok": True, "message": f"Anmeldung bei Gmail als {CFG['gmail']['address']} erfolgreich."}
        if name == "linkedin":
            if not linkedin_ready():
                raise ApiError("Nicht eingerichtet.")
            req = urllib.request.Request("https://api.linkedin.com/v2/userinfo", headers={"Authorization": f"Bearer {CFG['linkedin']['access_token']}"})
            with urllib.request.urlopen(req, timeout=20) as r:
                info = json.loads(r.read() or b"{}")
            return {"ok": True, "message": f"Verbunden als {info.get('name') or 'LinkedIn-Konto'}."}
        if name == "facebook":
            if not facebook_ready():
                raise ApiError("Nicht eingerichtet.")
            fb = CFG["facebook"]
            url = f"https://graph.facebook.com/v21.0/{urllib.parse.quote(fb['page_id'])}?" + urllib.parse.urlencode({"fields": "name", "access_token": fb["page_access_token"]})
            info = json.loads(fetch(url, timeout=20) or b"{}")
            return {"ok": True, "message": f"Verbunden mit der Facebook-Seite «{info.get('name', fb['page_id'])}»."}
        if name == "openai":
            return {"ok": False, "message": "Keine API-Anbindung: Es wird der manuelle Weg über Ihr ChatGPT-Konto verwendet."}
        raise ApiError("Unbekannte Verbindung.", 404)
    except ApiError:
        raise
    except smtplib.SMTPAuthenticationError:
        return {"ok": False, "message": "Gmail-Anmeldung fehlgeschlagen. Adresse und App-Passwort prüfen."}
    except urllib.error.HTTPError as e:
        return {"ok": False, "message": f"Der Dienst meldet Fehler {e.code}. Zugangsdaten prüfen."}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "message": f"Keine Verbindung ({type(e).__name__})."}


def admin_config() -> dict:
    out = {}
    for key, secret in EDITABLE.items():
        a, _, b = key.partition(".")
        val = CFG.get(a, {}).get(b) if b else CFG.get(a)
        out[key] = {"secret": secret, "set": bool(val), "value": None if secret else val}
    return out


def update_admin_config(patch: dict) -> dict:
    for key, val in patch.items():
        if key not in EDITABLE:
            raise ApiError(f"Das Feld «{key}» darf nicht geändert werden.")
        a, _, b = key.partition(".")
        if key in ("allowed_origins", "media_keywords"):
            if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
                raise ApiError(f"«{key}» muss eine Liste sein.")
            if key == "allowed_origins" and any(not re.match(r"^https?://[^/\s]+$", x) for x in val):
                raise ApiError("Freigegebene Herkünfte müssen wie https://name.github.io aussehen (ohne Pfad).")
            CFG[key] = [x.strip() for x in val if x.strip()]
        else:
            if not isinstance(val, str):
                raise ApiError(f"«{key}» muss Text sein.")
            if b:
                CFG.setdefault(a, {})[b] = val.strip()
            else:
                CFG[key] = val.strip()
    save_config(CFG)
    return admin_config()


# ---------------------------------------------------------------- Quellenordner
SOURCE_FOLDERS = {"grundpositionen": "Grundpositionen", "kontakte": "EMail_Versand_Liste", "bilder": "Bilder"}
SOURCE_TYPES = {
    "grundpositionen": {".docx", ".pdf", ".txt", ".md"},
    "kontakte": {".xlsx", ".csv"},
    "bilder": {".jpg", ".jpeg", ".png", ".webp", ".gif"},
}
MIME = {".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
        ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".csv": "text/csv; charset=utf-8", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif"}


def source_root() -> Path:
    custom = (CFG.get("source_dir") or "").strip()
    return Path(custom).expanduser() if custom else (HERE.parent / "Quellenordner")


def _fold(name: str) -> str:
    """Vergleichsform eines Ordnernamens: ohne Gross-/Kleinschreibung, Bindestriche, Unterstriche, Leerzeichen."""
    return re.sub(r"[^0-9a-z]", "", name.casefold())


def source_dir(folder: str) -> Path:
    """Unterordner im Quellenordner. Die Schreibweise ist frei (z. B. «EMail_Versand_Liste» oder «E-Mail-Versand-Liste»)."""
    if folder not in SOURCE_FOLDERS:
        raise ApiError("Unbekannter Quellenordner.", 404)
    root, wanted = source_root(), SOURCE_FOLDERS[folder]
    if (root / wanted).is_dir():
        return root / wanted
    if root.is_dir():
        for d in sorted(root.iterdir(), key=lambda x: x.name):
            if d.is_dir() and _fold(d.name) == _fold(wanted):
                return d
    return root / wanted


def safe_name(name: str) -> str:
    n = (name or "").strip()
    if not n or n != Path(n).name or n.startswith(".") or any(c in n for c in '<>:"/\\|?*') or len(n) > 200:
        raise ApiError("Ungültiger Dateiname.")
    return n


def list_sources() -> dict:
    root = source_root()
    out = {}
    for key in SOURCE_FOLDERS:
        d = source_dir(key)
        files = []
        if d.is_dir():
            for f in sorted(d.iterdir(), key=lambda x: x.name.lower()):
                if f.is_file() and f.suffix.lower() in SOURCE_TYPES[key] and not f.name.startswith(("~$", ".")):
                    st = f.stat()
                    files.append({"name": f.name, "size": st.st_size, "mtime": int(st.st_mtime * 1000)})
        out[key] = {"path": str(d), "exists": d.is_dir(), "files": files}
    return {"root": str(root), "folders": out}


def read_source(folder: str, name: str) -> tuple[bytes, str]:
    n = safe_name(name)
    f = source_dir(folder) / n
    if f.suffix.lower() not in SOURCE_TYPES[folder] or not f.is_file():
        raise ApiError("Datei nicht gefunden.", 404)
    return f.read_bytes(), MIME.get(f.suffix.lower(), "application/octet-stream")


def save_image(name: str, b64: str) -> dict:
    n = safe_name(name)
    stem, ext = os.path.splitext(n)
    if ext.lower() not in SOURCE_TYPES["bilder"]:
        raise ApiError("Nur Bilder (JPG, PNG, WebP, GIF) erlaubt.")
    data = base64.b64decode(b64)
    if len(data) > 25 * 1024 * 1024:
        raise ApiError("Bild ist grösser als 25 MB.")
    d = source_dir("bilder")
    d.mkdir(parents=True, exist_ok=True)
    target, i = d / n, 1
    while target.exists():  # nie überschreiben
        target = d / f"{stem}-{i}{ext}"
        i += 1
    target.write_bytes(data)
    st = target.stat()
    return {"name": target.name, "size": st.st_size, "mtime": int(st.st_mtime * 1000)}


def remove_image(name: str) -> dict:
    """Bilder werden nicht gelöscht, sondern in den Unterordner «_Papierkorb» verschoben."""
    n = safe_name(name)
    src = source_dir("bilder") / n
    if not src.is_file():
        raise ApiError("Bild nicht gefunden.", 404)
    trash = source_dir("bilder") / "_Papierkorb"
    trash.mkdir(exist_ok=True)
    target, i = trash / n, 1
    while target.exists():
        target = trash / f"{Path(n).stem}-{i}{Path(n).suffix}"
        i += 1
    src.replace(target)
    return {"movedTo": str(target)}


# ---------------------------------------------------------------- HTTP
PUBLIC_API = {"/api/bootstrap", "/api/login", "/api/health"}


class Handler(BaseHTTPRequestHandler):
    server_version = f"HWA-Helfer/{VERSION}"

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or "") and "/api/login" not in (self.path or ""):
            sys.stderr.write("%s - %s\n" % (self.log_date_time_string(), fmt % args))

    # --- Hilfen
    def cors(self):
        origin = self.headers.get("Origin")
        if origin and origin in CFG.get("allowed_origins", []):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Helper-Key, X-Session")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def json(self, code: int, data: dict):
        raw = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def host_ok(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0].lower()
        return host in ("127.0.0.1", "localhost")

    def origin_ok(self) -> bool:
        origin = self.headers.get("Origin")
        return not origin or origin in CFG.get("allowed_origins", []) or origin == f"http://{self.headers.get('Host')}"

    def key_ok(self) -> bool:
        return secrets.compare_digest(self.headers.get("X-Helper-Key", ""), CFG["helper_key"])

    def body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if n > 25 * 1024 * 1024:
            raise ApiError("Anfrage zu gross.", 413)
        try:
            return json.loads(self.rfile.read(n) or b"{}")
        except json.JSONDecodeError:
            raise ApiError("Ungültige Anfrage.") from None

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def dispatch(self, method: str):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/"):
            if method == "GET":
                return self.static(path)
            return self.json(405, {"error": "Nicht erlaubt."})
        if not self.host_ok():
            return self.json(403, {"error": "Ungültiger Host."})
        if not self.origin_ok():
            return self.json(403, {"error": f"Herkunft {self.headers.get('Origin')} ist nicht freigegeben (Admin › Zugangsdaten › Freigegebene Herkünfte)."})
        try:
            if path == "/api/health":
                return self.json(200, {"ok": True, "version": VERSION, "ready": True, "setup": auth.needs_setup()})
            if path == "/api/bootstrap":
                same = self.headers.get("Origin") in (None, f"http://{self.headers.get('Host')}")
                if not same or self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none"):
                    return self.json(403, {"error": "Nur für die lokal ausgelieferte App."})
                return self.json(200, {"key": CFG["helper_key"]})
            if not self.key_ok():
                return self.json(401, {"error": "Helfer-Schlüssel fehlt oder ist falsch.", "code": "key"})
            if path == "/api/login" and method == "POST":
                p = self.body()
                return self.json(200, auth.login(str(p.get("name", "")), str(p.get("email", "")), str(p.get("password", "")), self.client_address[0]))
            if path == "/api/setup" and method == "POST":
                p = self.body()
                return self.json(200, auth.complete_setup(self.headers.get("X-Session", ""), str(p.get("name", "")), str(p.get("email", "")), str(p.get("password", ""))))
            user = auth.session_user(self.headers.get("X-Session"))
            if not user:
                return self.json(401, {"error": "Bitte anmelden.", "code": "session"})
            return self.route(method, path, parsed, user)
        except auth.AuthError as e:
            return self.json(e.status, {"error": str(e)})
        except ApiError as e:
            return self.json(e.status, {"error": str(e)})
        except smtplib.SMTPAuthenticationError:
            return self.json(502, {"error": "Gmail-Anmeldung fehlgeschlagen. Bitte Adresse und App-Passwort prüfen."})
        except Exception as e:  # noqa: BLE001
            return self.json(500, {"error": f"{type(e).__name__}: {e}"})

    def route(self, method: str, path: str, parsed, user: dict):
        q = urllib.parse.parse_qs(parsed.query)
        is_admin = can_send = True  # alle Benutzer haben dieselben Rechte

        def need(flag: bool):
            if not flag:
                raise ApiError("Für diese Aktion fehlt Ihnen die Berechtigung.", 403)

        if path == "/api/me":
            return self.json(200, {"user": auth.public(user)})
        if path == "/api/logout" and method == "POST":
            auth.logout(self.headers.get("X-Session", ""))
            return self.json(200, {"ok": True})
        if path == "/api/verify-password" and method == "POST":
            return self.json(200, {"ok": auth.verify(user, str(self.body().get("password", "")))})
        if path == "/api/password" and method == "POST":
            p = self.body()
            return self.json(200, {"user": auth.change_password(user, str(p.get("old", "")), str(p.get("new", "")))})
        if path == "/api/profile" and method == "POST":
            p = self.body()
            return self.json(200, {"user": auth.update_profile(user, str(p.get("name", "")), str(p.get("email", "")))})
        if path == "/api/status":
            c = connections()
            return self.json(200, {"ok": True, "version": VERSION, "mail": c["email"]["configured"], "mailFrom": c["email"]["account"], "linkedin": c["linkedin"]["configured"], "facebook": c["facebook"]["configured"]})
        if path == "/api/feeds":
            term = (q.get("q") or [""])[0].strip()
            if not term or len(term) > 200:
                raise ApiError("Suchbegriff fehlt.")
            return self.json(200, feeds(term))
        if path == "/api/site":
            return self.json(200, site_text((q.get("path") or ["/"])[0]))
        if path == "/api/sources":
            return self.json(200, list_sources())
        if path == "/api/sources/file":
            data, mime = read_source((q.get("folder") or [""])[0], (q.get("name") or [""])[0])
            self.send_response(200)
            self.cors()
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return self.wfile.write(data)
        if path == "/api/sources/bilder" and method == "POST":
            need(can_send)
            p = self.body()
            return self.json(200, save_image(str(p.get("name", "")), str(p.get("b64", ""))))
        if path == "/api/sources/bilder/remove" and method == "POST":
            return self.json(200, remove_image(str(self.body().get("name", ""))))
        if path == "/api/media-requests":
            return self.json(200, fetch_media_requests(int((q.get("days") or ["30"])[0] or 30)))
        if path == "/api/mail" and method == "POST":
            need(can_send)
            return self.json(200, send_mail(self.body()))
        if path == "/api/linkedin" and method == "POST":
            need(can_send)
            return self.json(200, post_linkedin(self.body()))
        # ---- Administration
        if path.startswith("/api/admin/"):
            need(is_admin)
            if path == "/api/admin/connections":
                return self.json(200, connections())
            if path == "/api/admin/test" and method == "POST":
                return self.json(200, test_connection(str(self.body().get("name", ""))))
            if path == "/api/admin/config" and method == "GET":
                return self.json(200, admin_config())
            if path == "/api/admin/config" and method == "POST":
                return self.json(200, update_admin_config(self.body()))
        raise ApiError("Unbekannter Pfad.", 404)

    def static(self, path: str):
        if not STATIC_DIR.exists():
            msg = "Der Ordner dist fehlt. Bitte die App bauen (npm run build) oder die veröffentlichte Fassung verwenden.".encode()
            self.send_response(503)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            return self.wfile.write(msg)
        rel = urllib.parse.unquote(path).lstrip("/") or "index.html"
        target = (STATIC_DIR / rel).resolve()
        if STATIC_DIR not in target.parents and target != STATIC_DIR:
            return self.send_error(403)
        if target.is_dir():
            target = target / "index.html"
        if not target.exists():
            target = STATIC_DIR / "index.html"
        data = target.read_bytes()
        self.send_response(200)
        ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if target.suffix == ".webmanifest":
            ctype = "application/manifest+json"
        if target.suffix == ".js":
            ctype = "text/javascript"
        self.send_header("Content-Type", ctype + ("; charset=utf-8" if ctype.startswith("text/") else ""))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(data)


def main():
    port = int(os.environ.get("HWA_PORT") or CFG.get("port") or 8765)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print("=" * 64)
    print(f" Grundrechtsinitiative · Medien- und PR-Assistent – lokaler Helfer {VERSION}")
    print(f" App:            http://127.0.0.1:{port}")
    print(" Helfer-Schlüssel (nur für die Fassung auf GitHub Pages nötig):")
    print(f"   {CFG['helper_key']}")
    c = connections()
    print(f" E-Mail:         {'verbunden (' + c['email']['account'] + ')' if c['email']['configured'] else 'nicht verbunden'}")
    print(f" LinkedIn:       {'verbunden' if c['linkedin']['configured'] else 'nicht verbunden'}")
    print(f" Facebook:       {'verbunden' if c['facebook']['configured'] else 'nicht verbunden'}")
    print(f" Quellenordner:  {source_root()}")
    acc = auth.account()
    print(f" Benutzer:       {acc['name'] + ' (' + acc['email'] + ')' if acc else 'noch nicht eingerichtet – beim ersten Öffnen mit dem Einrichtungszugang anmelden'}")
    print(" Beenden mit Strg+C")
    print("=" * 64)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
