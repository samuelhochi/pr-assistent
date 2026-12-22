"""
kDrive (Infomaniak) als gemeinsamer Speicher des PR-Assistenten – Zugriff per WebDAV.

Aufbau auf dem kDrive (Ordner «PR_Assistent_Datenbank»):
    Daten/<bereich>/<id>.json      ein Eintrag pro Datei (z. B. Daten/contacts/…json)
    Daten/files/<id>.bin           Inhalt hochgeladener Dateien
    Quellen/Grundpositionen, Quellen/EMail_Versand_Liste, Quellen/Bilder

Gleichzeitige Änderungen: Jede Datei hat ein ETag. Gespeichert wird nur, wenn die Datei seit dem
letzten Lesen unverändert ist (If-Match / If-None-Match); sonst meldet der Helfer einen Konflikt.

Zugangsdaten: E-Mail des Infomaniak-Kontos und App-Passwort. Das App-Passwort wird nie an die App
zurückgegeben und unter Windows mit DPAPI an das Windows-Konto gebunden verschlüsselt gespeichert.
Nur Python-Standardbibliothek.
"""
from __future__ import annotations

import base64
import http.client
import json
import heapq
import os
import re
import sys
import threading
import time
import urllib.parse
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from pathlib import Path

DB_FOLDER = "PR_Assistent_Datenbank"
DATA = "Daten"
SOURCES = "Quellen"
# muss mit SYNC_STORES in src/lib/types.ts übereinstimmen
STORES = ["users", "articles", "contacts", "media", "drafts", "files", "documents", "faqs", "mediaRequests", "events", "partners", "ideas", "newsPlans", "socialAccounts", "vaultMembers", "gv", "signatures", "sigReports", "portalSettings"]
SAFE_ID = re.compile(r"^[A-Za-z0-9_.:-]{1,120}$")
DAV = "{DAV:}"


class KDriveError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


class Conflict(Exception):
    """Die Datei wurde inzwischen von jemand anderem geändert."""


# ---------------------------------------------------------------- Geheimnisse schützen
def protect(secret: str) -> str:
    raw = secret.encode()
    if sys.platform == "win32":
        try:
            return "dpapi:" + base64.b64encode(_dpapi(raw, True)).decode()
        except Exception:  # noqa: BLE001
            pass
    return "plain:" + base64.b64encode(raw).decode()


def unprotect(stored: str) -> str:
    if not stored:
        return ""
    kind, _, data = stored.partition(":")
    raw = base64.b64decode(data)
    if kind == "dpapi":
        return _dpapi(raw, False).decode()
    return raw.decode()


def _dpapi(data: bytes, encrypt: bool) -> bytes:
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    buf = ctypes.create_string_buffer(data, len(data))
    inp, out = BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), BLOB()
    fn = ctypes.windll.crypt32.CryptProtectData if encrypt else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(inp), None, None, None, None, 0x01, ctypes.byref(out)):  # CRYPTPROTECT_UI_FORBIDDEN
        raise OSError("Windows-Schutz (DPAPI) nicht verfügbar.")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out.pbData)


# ---------------------------------------------------------------- WebDAV
class Dav:
    """Schlanker WebDAV-Client mit dauerhaften Verbindungen (eine je Thread)."""

    def __init__(self, base_url: str, user: str, password: str, timeout: int = 30):
        u = urllib.parse.urlparse(base_url.rstrip("/"))
        if u.scheme not in ("https", "http") or not u.hostname:
            raise KDriveError("Ungültige kDrive-Adresse.", 400)
        self.scheme, self.host, self.port = u.scheme, u.hostname, u.port
        self.prefix = u.path.rstrip("/")
        self.auth = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
        self.timeout = timeout
        self.local = threading.local()

    def _conn(self, fresh: bool = False):
        c = getattr(self.local, "conn", None)
        if c is None or fresh:
            if c is not None:
                c.close()
            cls = http.client.HTTPSConnection if self.scheme == "https" else http.client.HTTPConnection
            c = cls(self.host, self.port, timeout=self.timeout)
            self.local.conn = c
        return c

    def url(self, path: str) -> str:
        parts = [p for p in path.split("/") if p]
        return self.prefix + "/" + "/".join(urllib.parse.quote(p, safe="") for p in parts) + ("/" if path.endswith("/") and parts else "")

    def request(self, method: str, path: str, body: bytes | None = None, headers: dict | None = None) -> tuple[int, dict, bytes]:
        h = {"Authorization": self.auth, "User-Agent": "PR-Assistent-Helfer", **(headers or {})}
        if body is not None:
            h["Content-Length"] = str(len(body))
        last: Exception | None = None
        for attempt in range(3):
            try:
                c = self._conn(fresh=attempt > 0)
                c.request(method, self.url(path), body=body, headers=h)
                r = c.getresponse()
                data = r.read()
                status, hdrs = r.status, {k.lower(): v for k, v in r.getheaders()}
                if status == 401:
                    raise KDriveError("kDrive-Anmeldung abgelehnt. Bitte E-Mail und App-Passwort prüfen.", 401)
                if status == 403:
                    raise KDriveError("Kein Zugriff auf diesen kDrive-Ordner (fehlende Berechtigung oder WebDAV im Abo nicht enthalten).", 403)
                if status in (429, 502, 503, 504) and attempt < 2:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                return status, hdrs, data
            except (http.client.HTTPException, OSError) as e:
                last = e
                time.sleep(0.5 * (attempt + 1))
        raise KDriveError(f"Keine Verbindung zum kDrive ({type(last).__name__}).", 503)

    def propfind(self, path: str, depth: int = 1) -> list[dict]:
        body = (b'<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop>'
                b"<d:resourcetype/><d:getetag/><d:getlastmodified/><d:getcontentlength/></d:prop></d:propfind>")
        status, _, data = self.request("PROPFIND", path.rstrip("/") + "/", body, {"Depth": str(depth), "Content-Type": "application/xml; charset=utf-8"})
        if status == 404:
            raise FileNotFoundError(path)
        if status not in (207, 200):
            raise KDriveError(f"kDrive meldet Fehler {status} beim Lesen von «{path}».")
        out = []
        base = self.url(path.rstrip("/") + "/")
        for resp in ET.fromstring(data).iter(DAV + "response"):
            href = urllib.parse.unquote(urllib.parse.urlparse(resp.findtext(DAV + "href") or "").path)
            prop = next((ps.find(DAV + "prop") for ps in resp.iter(DAV + "propstat") if "200" in (ps.findtext(DAV + "status") or "")), None)
            if prop is None:
                continue
            is_dir = prop.find(DAV + "resourcetype/" + DAV + "collection") is not None
            same = href.rstrip("/") == urllib.parse.unquote(base).rstrip("/")
            lm = prop.findtext(DAV + "getlastmodified")
            try:
                mtime = int(parsedate_to_datetime(lm).timestamp() * 1000) if lm else 0
            except (TypeError, ValueError):
                mtime = 0
            out.append({
                "name": href.rstrip("/").rsplit("/", 1)[-1],
                "self": same,
                "dir": is_dir,
                "etag": (prop.findtext(DAV + "getetag") or "").strip(),
                "size": int(prop.findtext(DAV + "getcontentlength") or 0),
                "mtime": mtime,
            })
        return out

    def listdir(self, path: str) -> list[dict]:
        return [e for e in self.propfind(path, 1) if not e["self"]]

    def stat(self, path: str) -> dict | None:
        try:
            e = self.propfind(path, 0)
        except FileNotFoundError:
            return None
        return e[0] if e else None

    def get(self, path: str) -> tuple[bytes, str]:
        status, h, data = self.request("GET", path)
        if status == 404:
            raise FileNotFoundError(path)
        if status != 200:
            raise KDriveError(f"kDrive meldet Fehler {status} beim Laden von «{path}».")
        return data, (h.get("etag") or "").strip()

    def put(self, path: str, data: bytes, *, if_match: str | None = None, create_only: bool = False, ctype: str = "application/octet-stream") -> str:
        h = {"Content-Type": ctype}
        if if_match:
            h["If-Match"] = if_match
        if create_only:
            h["If-None-Match"] = "*"
        status, hdrs, _ = self.request("PUT", path, data, h)
        if status == 412:
            raise Conflict(path)
        if status not in (200, 201, 204):
            raise KDriveError(f"kDrive meldet Fehler {status} beim Speichern von «{path}».")
        etag = (hdrs.get("etag") or "").strip()
        if not etag:
            st = self.stat(path)
            etag = st["etag"] if st else ""
        return etag

    def mkcol(self, path: str) -> None:
        status, _, _ = self.request("MKCOL", path.rstrip("/") + "/")
        if status not in (201, 405):  # 405 = existiert schon
            raise KDriveError(f"Ordner «{path}» konnte nicht angelegt werden (Fehler {status}).")

    def makedirs(self, path: str) -> None:
        cur = ""
        for part in [p for p in path.split("/") if p]:
            cur += "/" + part
            if self.stat(cur) is None:
                self.mkcol(cur)

    def delete(self, path: str) -> None:
        status, _, _ = self.request("DELETE", path)
        if status not in (200, 204, 404):
            raise KDriveError(f"kDrive meldet Fehler {status} beim Löschen von «{path}».")

    def move(self, src: str, dst: str) -> None:
        dest = f"{self.scheme}://{self.host}{':' + str(self.port) if self.port else ''}{self.url(dst)}"
        status, _, _ = self.request("MOVE", src, headers={"Destination": dest, "Overwrite": "F"})
        if status not in (201, 204):
            raise KDriveError(f"Verschieben nach «{dst}» fehlgeschlagen (Fehler {status}).")


# ---------------------------------------------------------------- Ordner der kDrive-App (ohne WebDAV)
class LocalDrive:
    """Gleiche Schnittstelle wie Dav, aber auf dem Ordner, den die kDrive-Desktop-App synchronisiert.
    Pfade beginnen mit «/» und sind relativ zum Ordner «PR_Assistent_Datenbank» auf diesem Computer."""

    scheme, host, prefix, port = "file", "lokal", "", None

    def __init__(self, base: str | Path):
        self.base = Path(base)
        self.lock = threading.RLock()

    def _p(self, path: str) -> Path:
        parts = [x for x in path.replace("\\", "/").split("/") if x]
        if any(x in (".", "..") for x in parts):
            raise KDriveError("Ungültiger Pfad.", 400)
        return self.base.joinpath(*parts)

    def _check(self):
        if not self.base.is_dir():
            raise KDriveError(f"Der kDrive-Ordner «{self.base}» ist auf diesem Computer nicht erreichbar. Läuft die kDrive-App?", 503)

    @staticmethod
    def _etag(st: os.stat_result) -> str:
        return f'"{st.st_mtime_ns:x}-{st.st_size:x}"'

    def _entry(self, f: Path, st: os.stat_result | None = None) -> dict:
        st = st or f.stat()
        d = f.is_dir()
        return {"name": f.name, "self": False, "dir": d, "etag": "" if d else self._etag(st), "size": 0 if d else st.st_size, "mtime": int(st.st_mtime * 1000)}

    def listdir(self, path: str) -> list[dict]:
        self._check()
        d = self._p(path)
        if not d.is_dir():
            raise FileNotFoundError(path)
        out = []
        for f in d.iterdir():
            # versteckte und temporäre Dateien (auch der kDrive-App) überspringen
            if f.name.startswith((".", "~$")) or f.name.endswith((".tmp", ".part")):
                continue
            try:
                out.append(self._entry(f))
            except OSError:
                continue
        return out

    def stat(self, path: str) -> dict | None:
        self._check()
        f = self._p(path)
        try:
            return self._entry(f)
        except (FileNotFoundError, NotADirectoryError):
            return None

    def get(self, path: str) -> tuple[bytes, str]:
        self._check()
        f = self._p(path)
        try:
            data = f.read_bytes()
            return data, self._etag(f.stat())
        except (FileNotFoundError, IsADirectoryError, NotADirectoryError):
            raise FileNotFoundError(path) from None
        except OSError as e:
            raise KDriveError(f"Datei «{f.name}» konnte nicht gelesen werden ({e.strerror or e}).", 503) from None

    def put(self, path: str, data: bytes, *, if_match: str | None = None, create_only: bool = False, ctype: str = "") -> str:
        self._check()
        f = self._p(path)
        with self.lock:
            cur = self.stat(path)
            if create_only and cur is not None:
                raise Conflict(path)
            if if_match and (cur is None or cur["etag"] != if_match):
                raise Conflict(path)
            f.parent.mkdir(parents=True, exist_ok=True)
            tmp = f.with_name(f".{f.name}.{os.urandom(4).hex()}.tmp")
            try:
                tmp.write_bytes(data)
                os.replace(tmp, f)
            except OSError as e:
                tmp.unlink(missing_ok=True)
                raise KDriveError(f"Datei «{f.name}» konnte nicht gespeichert werden ({e.strerror or e}).", 503) from None
            return self._etag(f.stat())

    def mkcol(self, path: str) -> None:
        self._check()
        self._p(path).mkdir(exist_ok=True)

    def makedirs(self, path: str) -> None:
        self._check()
        self._p(path).mkdir(parents=True, exist_ok=True)

    def delete(self, path: str) -> None:
        self._check()
        f = self._p(path)
        try:
            f.unlink()
        except FileNotFoundError:
            pass
        except OSError as e:
            raise KDriveError(f"«{f.name}» konnte nicht gelöscht werden ({e.strerror or e}).", 503) from None

    def move(self, src: str, dst: str) -> None:
        self._check()
        s, d = self._p(src), self._p(dst)
        if d.exists():
            raise KDriveError(f"«{d.name}» existiert bereits.", 409)
        d.parent.mkdir(parents=True, exist_ok=True)
        s.replace(d)


def kdrive_app_roots(home: Path | None = None) -> list[Path]:
    """Mögliche Ordner der kDrive-Desktop-App (Standard: <Benutzer>/kDrive…)."""
    home = home or Path.home()
    out: list[Path] = []
    try:
        for d in sorted(home.iterdir()):
            if d.is_dir() and d.name.lower().startswith("kdrive"):
                out.append(d)
    except OSError:
        pass
    for extra in (home / "OneDrive" / "kDrive", home / "Documents" / "kDrive", home / "Desktop" / "kDrive"):
        if extra.is_dir() and extra not in out:
            out.append(extra)
    return out


def find_local_folder(roots: list[Path], name: str = DB_FOLDER, max_depth: int = 7, limit: int = 4000) -> Path | None:
    """Sucht den synchronisierten Datenbank-Ordner unterhalb der kDrive-App-Ordner."""
    hints = ("common", "gemeinsam", "organisation", "teilprojekt", "pr", "marketing", "assistent")
    heap, count, seen = [(0, 0, 0, r) for r in roots], len(roots), 0
    heapq.heapify(heap)
    while heap and seen < limit:
        _, depth, _, d = heapq.heappop(heap)
        try:
            subs = [x for x in d.iterdir() if x.is_dir() and not x.name.startswith(".")]
        except OSError:
            continue
        for x in subs:
            if x.name == name:
                return x
            seen += 1
            if depth + 1 < max_depth:
                low = x.name.lower()
                heapq.heappush(heap, (0 if any(h in low for h in hints) else 1, depth + 1, count, x))
                count += 1
    return None


def find_folder(dav: Dav, name: str = DB_FOLDER, max_depth: int = 7, limit: int = 1500) -> str | None:
    """Sucht den Datenbank-Ordner: zuerst bekannte Orte, dann eine Suche ab dem Wurzelverzeichnis,
    die naheliegende Ordner (Common documents, Teilprojekte, PR…) zuerst öffnet."""
    for cand in (
        f"/Common documents/Teilprojekte/PR:Marketing/PR_Assistent/{name}",
        f"/Common documents/PR_Assistent/{name}",
        f"/Common documents/{name}",
        f"/PR_Assistent/{name}",
    ):
        try:
            e = dav.stat(cand)
            if e and e["dir"]:
                return cand
        except (FileNotFoundError, KDriveError) as e:
            if isinstance(e, KDriveError) and e.status in (401, 503):
                raise
    hints = ("common", "gemeinsam", "organisation", "teilprojekt", "pr", "marketing", "assistent")

    def prio(n: str) -> int:
        low = n.lower()
        return 0 if any(low.startswith(h) or h in low for h in hints) else 1

    heap, count, seen = [(0, 0, 0, "")], 1, 0
    while heap and seen < limit:
        _, depth, _, path = heapq.heappop(heap)
        try:
            entries = dav.listdir(path or "/")
        except (FileNotFoundError, KDriveError) as e:
            if isinstance(e, KDriveError) and e.status in (401, 503):
                raise
            continue
        for e in entries:
            if not e["dir"] or e["name"].startswith("."):
                continue
            sub = f"{path}/{e['name']}"
            if e["name"] == name:
                return sub
            seen += 1
            if depth + 1 < max_depth:
                heapq.heappush(heap, (prio(e["name"]), depth + 1, count, sub))
                count += 1
    return None


def diagnose(dav: Dav, name: str = DB_FOLDER) -> str:
    """Bericht über die Antworten des kDrive (ohne Zugangsdaten) – für die Fehlersuche."""
    lines = [f"Server: {dav.scheme}://{dav.host}{dav.prefix or ''}  Zeit: {time.strftime('%d.%m.%Y %H:%M:%S')}"]
    body = (b'<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop>'
            b"<d:resourcetype/><d:getetag/></d:prop></d:propfind>")
    for path in ("/", "/Common documents/", "/Common documents/Teilprojekte/", f"/Common documents/Teilprojekte/PR:Marketing/PR_Assistent/{name}/"):
        try:
            status, hdrs, data = dav.request("PROPFIND", path, body, {"Depth": "1", "Content-Type": "application/xml; charset=utf-8"})
            hrefs = []
            try:
                hrefs = [urllib.parse.unquote(h.text or "") for h in ET.fromstring(data).iter(DAV + "href")][:30]
            except ET.ParseError:
                pass
            lines.append(f"\nPROPFIND {path} -> {status} ({len(data)} Bytes), Einträge: {len(hrefs)}")
            lines += [f"  {h}" for h in hrefs]
            if not hrefs:
                lines.append("  Antwort: " + data[:600].decode("utf-8", "replace").replace("\n", " "))
        except Exception as e:  # noqa: BLE001
            lines.append(f"\nPROPFIND {path} -> {type(e).__name__}: {e}")
    return "\n".join(lines)


def top_folders(dav: Dav) -> list[str]:
    """Namen der Ordner, die dieses Konto im Wurzelverzeichnis sieht (für Fehlermeldungen)."""
    try:
        return sorted(e["name"] for e in dav.listdir("/") if e["dir"] and not e["name"].startswith("."))
    except Exception:
        return []


# ---------------------------------------------------------------- gemeinsame Datenbank
class SharedDB:
    """Spiegel der Daten auf dem kDrive im Helfer, mit Änderungsnummern für die App."""

    REFRESH_S = 15

    def __init__(self, dav: Dav, root: str, cache_file: Path | None = None):
        self.dav, self.root, self.cache_file = dav, root.rstrip("/"), cache_file
        self.lock = threading.RLock()
        self.items: dict[str, dict[str, dict]] = {s: {} for s in STORES}  # id -> {etag, rec}
        self.blob_etags: dict[str, str] = {}
        self.version = 0
        self.log: list[tuple[int, str, str]] = []  # (version, store, id)
        self.epoch = os.urandom(6).hex()  # neue Kennung bei jedem Start → App lädt vollständig
        self.last_refresh = 0.0
        self.ready = False
        self._load_cache()

    # Pfade
    def p(self, *parts: str) -> str:
        return "/".join([self.root, *parts])

    def _load_cache(self):
        if not self.cache_file or not self.cache_file.exists():
            return
        try:
            data = json.loads(self.cache_file.read_text(encoding="utf-8"))
            if data.get("root") == self.root:
                for s in STORES:
                    self.items[s] = data.get("items", {}).get(s, {})
        except Exception:  # noqa: BLE001
            pass

    def _save_cache(self):
        if not self.cache_file:
            return
        try:
            self.cache_file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.cache_file.with_suffix(".tmp")
            tmp.write_text(json.dumps({"root": self.root, "items": self.items}, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.cache_file)
        except OSError:
            pass

    def _bump(self, store: str, rid: str):
        self.version += 1
        self.log.append((self.version, store, rid))
        if len(self.log) > 20000:
            del self.log[:5000]

    def ensure_layout(self):
        self.dav.makedirs(self.p(DATA))
        existing = {e["name"] for e in self.dav.listdir(self.p(DATA)) if e["dir"]}
        for s in STORES:
            if s not in existing:
                self.dav.mkcol(self.p(DATA, s))
        self.dav.makedirs(self.p(SOURCES))
        def fold(n: str) -> str:  # «E-Mail-Versand-Liste» = «EMail_Versand_Liste»
            return re.sub(r"[^a-z0-9]", "", n.lower())

        have = {fold(e["name"]) for e in self.dav.listdir(self.p(SOURCES)) if e["dir"]}
        for sub in ("Grundpositionen", "EMail_Versand_Liste", "Bilder"):
            if fold(sub) not in have:
                self.dav.mkcol(self.p(SOURCES, sub))

    def refresh(self, force: bool = False) -> None:
        with self.lock:
            if not force and self.ready and time.time() - self.last_refresh < self.REFRESH_S:
                return
            todo: list[tuple[str, str, str]] = []
            listing: dict[str, dict[str, str]] = {}
            for s in STORES:
                try:
                    entries = self.dav.listdir(self.p(DATA, s))
                except FileNotFoundError:
                    self.dav.mkcol(self.p(DATA, s))
                    entries = []
                files = {e["name"][:-5]: e["etag"] for e in entries if not e["dir"] and e["name"].endswith(".json") and SAFE_ID.match(e["name"][:-5])}
                listing[s] = files
                for rid, etag in files.items():
                    cur = self.items[s].get(rid)
                    if not cur or cur.get("etag") != etag or not etag:
                        todo.append((s, rid, etag))
            # geänderte Einträge parallel laden
            def load(t):
                s, rid, _ = t
                try:
                    data, etag = self.dav.get(self.p(DATA, s, rid + ".json"))
                    return s, rid, etag or t[2], json.loads(data.decode("utf-8"))
                except (FileNotFoundError, ValueError):
                    return s, rid, None, None

            with ThreadPoolExecutor(max_workers=6) as ex:
                results = list(ex.map(load, todo))
            changed = False
            for s, rid, etag, rec in results:
                if rec is None:
                    continue
                self.items[s][rid] = {"etag": etag, "rec": rec}
                self._bump(s, rid)
                changed = True
            for s, files in listing.items():
                for rid in [r for r in self.items[s] if r not in files]:
                    del self.items[s][rid]
                    self._bump(s, rid)
                    changed = True
            self.last_refresh = time.time()
            if not self.ready:
                self.ready = True
                changed = True
            if changed:
                self._save_cache()

    def pull(self, since: int, epoch: str | None, force: bool = False) -> dict:
        full = epoch != self.epoch or since <= 0 or bool(self.log and since < self.log[0][0] - 1)
        # beim Start der App (vollständiger Stand) und auf Wunsch immer frisch vom kDrive lesen
        self.refresh(force=force or full)
        with self.lock:
            if full:
                recs = {s: [v["rec"] for v in self.items[s].values()] for s in STORES}
                return {"epoch": self.epoch, "version": self.version, "full": True, "records": recs}
            ids = {}
            for v, s, rid in self.log:
                if v > since:
                    ids[(s, rid)] = True
            changes = [{"store": s, "id": rid, "record": (self.items[s].get(rid) or {}).get("rec")} for (s, rid) in ids]
            return {"epoch": self.epoch, "version": self.version, "full": False, "changes": changes}

    def _fresh(self, store: str, rid: str) -> dict | None:
        """Aktueller Stand einer Datei direkt vom kDrive (nicht aus dem Spiegel)."""
        st = self.dav.stat(self.p(DATA, store, rid + ".json"))
        if st is None:
            if rid in self.items[store]:
                del self.items[store][rid]
                self._bump(store, rid)
            return None
        cur = self.items[store].get(rid)
        if not cur or cur.get("etag") != st["etag"]:
            data, etag = self.dav.get(self.p(DATA, store, rid + ".json"))
            cur = {"etag": etag or st["etag"], "rec": json.loads(data.decode("utf-8"))}
            self.items[store][rid] = cur
            self._bump(store, rid)
        return cur

    def put(self, store: str, items: list[dict], force: bool = False) -> dict:
        """items: [{record, base}] – base = updatedAt der Fassung, auf der die Änderung beruht (None = neu)."""
        if store not in STORES:
            raise KDriveError("Unbekannter Datenbereich.", 400)
        saved, conflicts = [], []
        with self.lock:
            for it in items:
                rec = it.get("record") or {}
                rid = str(rec.get("id") or "")
                if not SAFE_ID.match(rid):
                    raise KDriveError("Ungültige Kennung eines Eintrags.", 400)
                blob = rec.pop("_blob", None) if store == "files" else None
                cur = self._fresh(store, rid)
                base = it.get("base")
                if cur and not force and base != cur["rec"].get("updatedAt") and _differs(cur["rec"], rec):
                    conflicts.append({"id": rid, "current": cur["rec"]})
                    continue
                if cur and not _differs(cur["rec"], rec):
                    saved.append(cur["rec"])
                    continue
                if blob is not None:
                    self.dav.put(self.p(DATA, store, rid + ".bin"), base64.b64decode(blob))
                body = json.dumps(rec, ensure_ascii=False, indent=1).encode("utf-8")
                try:
                    etag = self.dav.put(self.p(DATA, store, rid + ".json"), body, if_match=None if force or not cur else cur["etag"], create_only=not cur and not force, ctype="application/json; charset=utf-8")
                except Conflict:
                    fresh = self._fresh(store, rid)
                    conflicts.append({"id": rid, "current": fresh["rec"] if fresh else None})
                    continue
                self.items[store][rid] = {"etag": etag, "rec": rec}
                self._bump(store, rid)
                saved.append(rec)
            self._save_cache()
        return {"saved": saved, "conflicts": conflicts, "version": self.version}

    def delete(self, store: str, rid: str) -> dict:
        if store not in STORES or not SAFE_ID.match(rid):
            raise KDriveError("Ungültige Anfrage.", 400)
        with self.lock:
            self.dav.delete(self.p(DATA, store, rid + ".json"))
            if store == "files":
                self.dav.delete(self.p(DATA, store, rid + ".bin"))
            if self.items[store].pop(rid, None) is not None:
                self._bump(store, rid)
            self._save_cache()
        return {"ok": True}

    def blob(self, rid: str) -> bytes:
        if not SAFE_ID.match(rid):
            raise KDriveError("Ungültige Kennung.", 400)
        data, _ = self.dav.get(self.p(DATA, "files", rid + ".bin"))
        return data

    def counts(self) -> dict:
        return {s: len(v) for s, v in self.items.items()}


def _differs(a: dict, b: dict) -> bool:
    ign = {"updatedAt", "updatedBy"}
    return {k: v for k, v in a.items() if k not in ign} != {k: v for k, v in b.items() if k not in ign}
