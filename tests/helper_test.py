"""Tests für den lokalen Helfer (ohne Netzwerk): Anmeldung, Benutzer, Feeds, Webseite, Mail, Zugangsdaten, HTTP-Schutz."""
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

tmp = Path(tempfile.mkdtemp())
os.environ["HWA_CONFIG"] = str(tmp / "config.json")
os.environ["HWA_SENT_LOG"] = str(tmp / "sent.json")
os.environ["HWA_USERS"] = str(tmp / "users.json")
SETUP = "Test-Einrichtung-77"  # Test-Einrichtungspasswort (nicht das produktive)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "helper"))
import auth  # noqa: E402

auth.SETUP_HASH = auth.hash_password(SETUP)
import server  # noqa: E402

OWN = "Eigenes-Kennwort-2026"


def fresh():
    """Computer ohne persönliches Konto (Einrichtungszustand)."""
    auth._save([])
    auth._fails.clear()
    auth._sessions.clear()
    auth._setup_tokens.clear()


def setup_eva() -> dict:
    fresh()
    tok = auth.login("Admin", auth.MASTER_EMAIL, SETUP, "x")["token"]
    return auth.complete_setup(tok, "Eva Muster", "eva@example.ch", OWN)

BING = b"""<?xml version="1.0"?><rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss"><channel>
<item><title>Bundesrat &lt;b&gt;EU&lt;/b&gt;</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fwww.nzz.ch%2fa&amp;c=1</link>
<description>Text &lt;b&gt;fett&lt;/b&gt;</description><pubDate>Mon, 30 Nov 2026 07:00:00 GMT</pubDate><News:Source>NZZ</News:Source></item></channel></rss>"""
GOOGLE = b"""<?xml version="1.0"?><rss><channel><item><title>Titel A - Tages-Anzeiger</title><link>https://news.google.com/rss/articles/abc</link>
<pubDate>Sun, 29 Nov 2026 10:00:00 GMT</pubDate><source url="https://www.tagesanzeiger.ch">Tages-Anzeiger</source></item></channel></rss>"""
SITE = """<html><head><title>Grundrechtsinitiative: Start</title><script>var x=1</script></head><body>
<header><nav><a>Unterschriften</a><a>Kontakt</a></nav></header>
<main><h2>Um was geht es?</h2><p>Unsere Grundrechte sollen <b>besser</b> geschützt werden.</p>
<ul><li>Punkt eins</li><li>Punkt zwei</li></ul><p>Unsere Grundrechte sollen <b>besser</b> geschützt werden.</p>
<p>Diese Seite verwendet Cookies.</p></main><footer>Alle Rechte vorbehalten</footer></body></html>"""


class AuthTest(unittest.TestCase):
    def test_hash_and_verify(self):
        h = auth.hash_password("Geheim-12345")
        self.assertTrue(h.startswith("pbkdf2_sha256$310000$"))
        self.assertTrue(auth.verify_password("Geheim-12345", h))
        self.assertFalse(auth.verify_password("geheim-12345", h))
        self.assertNotIn("Geheim", h)

    def test_pages_origin_allowed_by_default(self):
        self.assertIn("https://samuelhochi.github.io", server.CFG["allowed_origins"])

    def test_production_setup_hash_not_plaintext(self):
        src = (Path(__file__).resolve().parents[1] / "helper" / "auth.py").read_text()
        self.assertIn('SETUP_HASH = os.environ.get("HWA_SETUP_HASH") or "pbkdf2_sha256$310000$', src)

    def test_first_run_setup_then_admin_disabled(self):
        fresh()
        self.assertTrue(auth.needs_setup())
        with self.assertRaises(auth.AuthError):
            auth.login("Admin", auth.MASTER_EMAIL, "falsch", "s1")
        with self.assertRaises(auth.AuthError):
            auth.login("Jemand", auth.MASTER_EMAIL, SETUP, "s1")
        r = auth.login(" admin ", "INFO@grundrechtsinitiative.ch", SETUP, "s1")
        self.assertTrue(r["setup"])
        self.assertIsNone(auth.session_user(r["token"]), "Einrichtungstoken ist keine Sitzung")
        for name, email, pw in (("Admin", "eva@example.ch", OWN), ("Eva", "keine-mail", OWN), ("Eva Muster", "eva@example.ch", "kurz"), ("Eva Muster", "eva@example.ch", SETUP)):
            with self.assertRaises(auth.AuthError):
                auth.complete_setup(r["token"], name, email, pw)
        done = auth.complete_setup(r["token"], "Eva  Muster", "Eva@Example.ch", OWN)
        self.assertEqual((done["user"]["name"], done["user"]["email"], done["user"]["role"]), ("Eva Muster", "eva@example.ch", "admin"))
        self.assertEqual(auth.session_user(done["token"])["name"], "Eva Muster")
        self.assertFalse(auth.needs_setup())
        with self.assertRaises(auth.AuthError):
            auth.complete_setup(r["token"], "Zweit", "zweit@example.ch", OWN)
        with self.assertRaises(auth.AuthError) as cm:
            auth.login("Admin", auth.MASTER_EMAIL, SETUP, "s1")
        self.assertEqual(cm.exception.status, 403)
        self.assertIn("nicht mehr möglich", str(cm.exception))
        raw = (tmp / "users.json").read_text()
        self.assertNotIn(OWN, raw)
        self.assertEqual(len(json.loads(raw)), 1, "ein Computer, ein Benutzer")

    def test_login_requires_all_three(self):
        setup_eva()
        with self.assertRaises(auth.AuthError):
            auth.login("Falscher Name", "eva@example.ch", OWN, "t1")
        with self.assertRaises(auth.AuthError):
            auth.login("Eva Muster", "andere@x.ch", OWN, "t1")
        with self.assertRaises(auth.AuthError):
            auth.login("Eva Muster", "eva@example.ch", "falsch", "t1")
        res = auth.login(" eva muster ", "EVA@example.ch", OWN, "t1")
        self.assertEqual(auth.session_user(res["token"])["name"], "Eva Muster")

    def test_verify_password_for_vault(self):
        setup_eva()
        u = auth.session_user(auth.login("Eva Muster", "eva@example.ch", OWN, "v0")["token"])
        self.assertTrue(auth.verify(u, OWN))
        with self.assertRaises(auth.AuthError):
            auth.verify({"id": "fremd"}, OWN)
        for _ in range(auth.MAX_FAILS - 1):
            with self.assertRaises(auth.AuthError):
                auth.verify(u, "falsch")
        with self.assertRaises(auth.AuthError) as cm:
            auth.verify(u, OWN + "x")
        self.assertEqual(cm.exception.status, 401)
        with self.assertRaises(auth.AuthError) as cm:
            auth.verify(u, OWN)
        self.assertEqual(cm.exception.status, 429, "gesperrt nach Fehlversuchen")
        auth._fails.clear()

    def test_lockout_after_failures(self):
        setup_eva()
        for _ in range(auth.MAX_FAILS):
            with self.assertRaises(auth.AuthError):
                auth.login("Eva Muster", "eva@example.ch", "falsch", "t2")
        with self.assertRaises(auth.AuthError) as cm:
            auth.login("Eva Muster", "eva@example.ch", OWN, "t2")
        self.assertEqual(cm.exception.status, 429)

    def test_password_policy(self):
        for bad in ("kurz", "nurkleinbuchstaben1", "Grundrechtsinitiative.ch1"):
            with self.assertRaises(auth.AuthError):
                auth.check_policy(bad)
        auth.check_policy("Sicher-Genug-2026")

    def test_legacy_users_file_requires_setup(self):
        auth._save([{"id": "x", "name": "Admin", "email": auth.MASTER_EMAIL, "master": True, "hash": auth.hash_password("Alt-Kennwort-2025"), "role": "admin"}])
        self.assertTrue(auth.needs_setup())
        with self.assertRaises(auth.AuthError):
            auth.login("Admin", auth.MASTER_EMAIL, "Alt-Kennwort-2025", "l1")
        self.assertTrue(auth.login("Admin", auth.MASTER_EMAIL, SETUP, "l1")["setup"])

    def test_profile_and_password_change(self):
        u = setup_eva()["user"]
        acc = auth.session_user(auth.login("Eva Muster", "eva@example.ch", OWN, "p")["token"])
        self.assertEqual(auth.update_profile(acc, "Eva Beispiel", "eva.b@example.ch")["name"], "Eva Beispiel")
        with self.assertRaises(auth.AuthError):
            auth.update_profile(acc, "Admin", "eva.b@example.ch")
        with self.assertRaises(auth.AuthError):
            auth.change_password(acc, "falsch", "Neues-Kennwort-2027")
        auth.change_password(acc, OWN, "Neues-Kennwort-2027")
        self.assertTrue(auth.login("Eva Beispiel", "eva.b@example.ch", "Neues-Kennwort-2027", "p")["token"])
        self.assertEqual(u["id"], acc["id"])


class FeedSiteMailTest(unittest.TestCase):
    def setUp(self):
        self._fetch = server.fetch
        self._gmail = dict(server.CFG["gmail"])
        self._smtp = server.smtplib.SMTP_SSL

    def tearDown(self):
        server.fetch = self._fetch
        server.CFG["gmail"] = self._gmail
        server.smtplib.SMTP_SSL = self._smtp

    def test_bing_and_google(self):
        server.fetch = lambda url, timeout=15: BING if "bing" in url else GOOGLE
        b = server.feed_bing("EU")[0]
        self.assertEqual((b["url"], b["title"], b["source"]), ("https://www.nzz.ch/a", "Bundesrat EU", "NZZ"))
        g = server.feed_google("EU")[0]
        self.assertEqual((g["title"], g["source"]), ("Titel A", "Tages-Anzeiger"))
        self.assertEqual(g["sourceUrl"], "https://www.tagesanzeiger.ch")

    def test_feed_errors_reported(self):
        def boom(url, timeout=15):
            raise OSError("offline")
        server.fetch = boom
        self.assertEqual(len(server.feeds("EU")["errors"]), 2)

    def test_site_text(self):
        server.fetch = lambda url, timeout=15: SITE.encode()
        r = server.site_text("/")
        self.assertEqual(r["url"], "https://grundrechtsinitiative.ch/")
        self.assertEqual(r["title"], "Grundrechtsinitiative: Start")
        md = r["markdown"]
        self.assertIn("## Um was geht es?", md)
        self.assertIn("- Punkt eins", md)
        self.assertEqual(md.count("Unsere Grundrechte"), 1, "Wiederholung entfernt")
        self.assertNotIn("Unterschriften", md, "Navigation entfernt")
        self.assertNotIn("Cookies", md)
        with self.assertRaises(server.ApiError):
            server.site_text("/../etc")

    def test_keywords(self):
        self.assertEqual(server.match_keywords("Interview-Anfrage SRF", "", ["Interview", "Presse"]), ["Interview"])
        self.assertEqual(server.match_keywords("Hallo", "Rechnung", ["Interview"]), [])

    def test_linkedin_escape(self):
        self.assertEqual(server.li_escape("A (b) #c @d *e_"), "A \\(b\\) \\#c \\@d \\*e\\_")

    def test_mail_requires_config(self):
        server.CFG["gmail"] = {"address": "", "app_password": ""}
        with self.assertRaises(server.ApiError):
            server.send_mail({"to": ["a@b.ch"], "draftId": "x"})

    def test_signature_images_inline(self):
        server.CFG["gmail"] = {"address": "me@gmail.com", "app_password": "x", "sender_name": "Ich"}
        png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        msg = server.build_message({"subject": "S", "text": "T", "html": f'<p>Hallo</p><img src="data:image/png;base64,{png}">'}, "a@b.ch")
        raw = msg.as_string()
        self.assertNotIn("data:image", raw)
        self.assertIn("cid:img1", raw)
        self.assertIn("multipart/related", raw)

    def test_duplicate_send_skipped(self):
        server.CFG["gmail"] = {"address": "me@gmail.com", "app_password": "x"}
        server.save_sent_log({"d1": ["a@b.ch"]})
        sent_to = []

        class FakeSMTP:
            def __init__(self, *a, **k): pass
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def login(self, *a): pass
            def send_message(self, m): sent_to.append(m["To"])

        server.smtplib.SMTP_SSL = FakeSMTP
        res = server.send_mail({"to": ["a@b.ch", "c@d.ch"], "draftId": "d1", "subject": "S", "text": "T", "html": "<p>T</p>"})
        self.assertEqual((res["sent"], res["skipped"], sent_to), (["c@d.ch"], ["a@b.ch"], ["c@d.ch"]))

    def test_admin_config_masks_secrets(self):
        server.update_admin_config({"gmail.app_password": "geheim", "gmail.address": "me@gmail.com"})
        c = server.admin_config()
        self.assertEqual(c["gmail.app_password"], {"secret": True, "set": True, "value": None})
        self.assertEqual(c["gmail.address"]["value"], "me@gmail.com")
        with self.assertRaises(server.ApiError):
            server.update_admin_config({"helper_key": "x"})
        with self.assertRaises(server.ApiError):
            server.update_admin_config({"allowed_origins": ["https://x.github.io/pfad"]})


class SourceTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        for sub in ("Grundpositionen", "E-Mail-Versand-Liste", "Bilder"):
            (self.root / sub).mkdir()
        (self.root / "Grundpositionen" / "Positionen.docx").write_bytes(b"PK")
        (self.root / "Grundpositionen" / "~$Positionen.docx").write_bytes(b"x")  # Word-Sperrdatei
        (self.root / "Grundpositionen" / "notiz.exe").write_bytes(b"x")
        (self.root / "E-Mail-Versand-Liste" / "Liste.xlsx").write_bytes(b"PK")
        self.old = server.CFG.get("source_dir", "")
        server.CFG["source_dir"] = str(self.root)

    def tearDown(self):
        server.CFG["source_dir"] = self.old

    def test_list_filters_types_and_lock_files(self):
        l = server.list_sources()
        self.assertEqual([f["name"] for f in l["folders"]["grundpositionen"]["files"]], ["Positionen.docx"])
        self.assertEqual(len(l["folders"]["kontakte"]["files"]), 1)
        self.assertTrue(l["folders"]["bilder"]["exists"])

    def test_folder_name_variants_found(self):
        (self.root / "E-Mail-Versand-Liste").rename(self.root / "EMail_Versand_Liste")
        self.assertEqual(server.source_dir("kontakte").name, "EMail_Versand_Liste")
        self.assertEqual(len(server.list_sources()["folders"]["kontakte"]["files"]), 1)
        (self.root / "EMail_Versand_Liste").rename(self.root / "e-mail versand liste")
        self.assertEqual(server.source_dir("kontakte").name, "e-mail versand liste")
        self.assertEqual(server.read_source("kontakte", "Liste.xlsx")[0], b"PK")
        (self.root / "e-mail versand liste").rename(self.root / "E-Mail-Versand-Liste")

    def test_safe_name_blocks_traversal(self):
        for bad in ("../x.docx", "..", "a/b.png", "a\\b.png", "", ".hidden.png", "c:x.png"):
            with self.assertRaises(server.ApiError):
                server.safe_name(bad)
        with self.assertRaises(server.ApiError):
            server.read_source("grundpositionen", "notiz.exe")
        with self.assertRaises(server.ApiError):
            server.read_source("unbekannt", "Positionen.docx")
        data, mime = server.read_source("grundpositionen", "Positionen.docx")
        self.assertEqual(data, b"PK")

    def test_source_dir_editable_in_admin_config(self):
        server.update_admin_config({"source_dir": str(self.root) + "  "})
        self.assertEqual(server.CFG["source_dir"], str(self.root))
        self.assertEqual(server.admin_config()["source_dir"]["value"], str(self.root))

    def test_save_never_overwrites_and_remove_moves(self):
        import base64
        a = server.save_image("bild.png", base64.b64encode(b"1").decode())
        b = server.save_image("bild.png", base64.b64encode(b"2").decode())
        self.assertEqual((a["name"], b["name"]), ("bild.png", "bild-1.png"))
        self.assertEqual((self.root / "Bilder" / "bild.png").read_bytes(), b"1")
        with self.assertRaises(server.ApiError):
            server.save_image("x.svg", "")
        server.remove_image("bild.png")
        self.assertFalse((self.root / "Bilder" / "bild.png").exists())
        self.assertTrue((self.root / "Bilder" / "_Papierkorb" / "bild.png").exists())
        self.assertNotIn("_Papierkorb", [f["name"] for f in server.list_sources()["folders"]["bilder"]["files"]])


class HttpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def call(self, path, body=None, headers=None):
        h = {"X-Helper-Key": server.CFG["helper_key"], "Content-Type": "application/json", **(headers or {})}
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=json.dumps(body).encode() if body is not None else None, headers=h)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_setup_flow_over_http(self):
        fresh()
        code, h = self.call("/api/health")
        self.assertEqual((code, h["setup"]), (200, True))
        self.assertEqual(self.call("/api/status")[0], 401)
        self.assertEqual(self.call("/api/status", headers={"X-Helper-Key": "falsch"})[0], 401)
        code, res = self.call("/api/login", {"name": "Admin", "email": auth.MASTER_EMAIL, "password": SETUP})
        self.assertEqual((code, res.get("setup")), (200, True))
        st = {"X-Session": res["token"]}
        self.assertEqual(self.call("/api/status", headers=st)[0], 401, "Einrichtungstoken öffnet nichts anderes")
        code, done = self.call("/api/setup", {"name": "Eva Muster", "email": "eva@example.ch", "password": OWN}, st)
        self.assertEqual(code, 200)
        s = {"X-Session": done["token"]}
        self.assertEqual(self.call("/api/status", headers=s)[0], 200)
        self.assertEqual(self.call("/api/admin/config", headers=s)[0], 200, "alle sind Admin")
        self.assertEqual(self.call("/api/admin/users", headers=s)[0], 404, "keine Benutzerverwaltung mehr")
        self.assertFalse(self.call("/api/health")[1]["setup"])
        code, err = self.call("/api/login", {"name": "Admin", "email": auth.MASTER_EMAIL, "password": SETUP})
        self.assertEqual(code, 403)
        code, me = self.call("/api/profile", {"name": "Eva Neu", "email": "eva@example.ch"}, s)
        self.assertEqual((code, me["user"]["name"]), (200, "Eva Neu"))
        self.call("/api/logout", {}, s)
        self.assertEqual(self.call("/api/me", headers=s)[0], 401)

    def test_foreign_host_and_origin_rejected(self):
        self.assertEqual(self.call("/api/login", {}, {"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("/api/login", {}, {"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.call("/api/bootstrap", headers={"Origin": "https://evil.example"})[0], 403)


if __name__ == "__main__":
    unittest.main(verbosity=1)
