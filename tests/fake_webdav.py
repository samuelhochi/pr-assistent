"""Kleiner WebDAV-Server für Tests – verhält sich für den Helfer wie kDrive (Basic-Auth, ETags, If-Match)."""
from __future__ import annotations

import base64
import hashlib
import os
import shutil
import sys
import threading
import urllib.parse
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.sax.saxutils import escape

USER, PASSWORD = "test@example.ch", "App-Passwort-Test-1"


def etag_of(p: Path) -> str:
    return '"' + hashlib.sha1(p.read_bytes()).hexdigest()[:16] + '"'


class Handler(BaseHTTPRequestHandler):
    root: Path = Path(".")
    lock = threading.Lock()

    def log_message(self, *a):
        pass

    def fs(self) -> Path:
        rel = urllib.parse.unquote(urllib.parse.urlparse(self.path).path).strip("/")
        p = (self.root / rel).resolve()
        if self.root.resolve() not in [p, *p.parents]:
            raise PermissionError
        return p

    def ok_auth(self) -> bool:
        want = "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()
        if self.headers.get("Authorization") != want:
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="kDrive"')
            self.send_header("Content-Length", "0")
            self.end_headers()
            return False
        return True

    def reply(self, code: int, body: bytes = b"", headers: dict | None = None):
        self.send_response(code)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def body(self) -> bytes:
        return self.rfile.read(int(self.headers.get("Content-Length") or 0))

    def entry(self, p: Path) -> str:
        rel = "/" + str(p.relative_to(self.root)).replace(os.sep, "/") if p != self.root else "/"
        href = urllib.parse.quote(rel + ("/" if p.is_dir() and rel != "/" else ""))
        st = p.stat()
        props = f"<d:getlastmodified>{formatdate(st.st_mtime, usegmt=True)}</d:getlastmodified>"
        if p.is_dir():
            props += "<d:resourcetype><d:collection/></d:resourcetype>"
        else:
            props += f"<d:resourcetype/><d:getcontentlength>{st.st_size}</d:getcontentlength><d:getetag>{escape(etag_of(p))}</d:getetag>"
        return f"<d:response><d:href>{href}</d:href><d:propstat><d:prop>{props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>"

    def do_PROPFIND(self):
        if not self.ok_auth():
            return
        self.body()
        p = self.fs()
        if not p.exists():
            return self.reply(404)
        items = [p] + (sorted(p.iterdir()) if p.is_dir() and self.headers.get("Depth", "1") != "0" else [])
        xml = '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">' + "".join(self.entry(x) for x in items) + "</d:multistatus>"
        self.reply(207, xml.encode(), {"Content-Type": "application/xml; charset=utf-8"})

    def do_GET(self):
        if not self.ok_auth():
            return
        p = self.fs()
        if not p.is_file():
            return self.reply(404)
        self.reply(200, p.read_bytes(), {"ETag": etag_of(p)})

    def do_PUT(self):
        if not self.ok_auth():
            return
        data = self.body()
        p = self.fs()
        with self.lock:
            if not p.parent.is_dir():
                return self.reply(409)
            im, inm = self.headers.get("If-Match"), self.headers.get("If-None-Match")
            if inm == "*" and p.exists():
                return self.reply(412)
            if im and (not p.exists() or etag_of(p) != im):
                return self.reply(412)
            existed = p.exists()
            p.write_bytes(data)
            self.reply(204 if existed else 201, b"", {"ETag": etag_of(p)})

    def do_MKCOL(self):
        if not self.ok_auth():
            return
        p = self.fs()
        if p.exists():
            return self.reply(405)
        if not p.parent.is_dir():
            return self.reply(409)
        p.mkdir()
        self.reply(201)

    def do_DELETE(self):
        if not self.ok_auth():
            return
        p = self.fs()
        if not p.exists():
            return self.reply(404)
        shutil.rmtree(p) if p.is_dir() else p.unlink()
        self.reply(204)

    def do_MOVE(self):
        if not self.ok_auth():
            return
        src = self.fs()
        dest = urllib.parse.unquote(urllib.parse.urlparse(self.headers.get("Destination", "")).path).strip("/")
        dst = (self.root / dest).resolve()
        if not src.exists():
            return self.reply(404)
        if dst.exists() and self.headers.get("Overwrite") == "F":
            return self.reply(412)
        src.replace(dst)
        self.reply(201)


def serve(root: Path, port: int = 0) -> ThreadingHTTPServer:
    h = type("Handler", (Handler,), {"root": root})  # eigener Wurzelordner je Server
    httpd = ThreadingHTTPServer(("127.0.0.1", port), h)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


if __name__ == "__main__":
    root = Path(sys.argv[1])
    (root / "Gemeinsame Dokumente" / "PR_Assistent" / "PR_Assistent_Datenbank").mkdir(parents=True, exist_ok=True)
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8790
    srv = serve(root, port)
    print(f"Test-WebDAV auf http://127.0.0.1:{port}", flush=True)
    threading.Event().wait()
