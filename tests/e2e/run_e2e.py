#!/usr/bin/env python3
"""
Browser-Tests (Playwright, Chromium) gegen die gebaute App in dist/, ausgeliefert vom lokalen Helfer.
Aufruf: npm run build && python3 tests/e2e/run_e2e.py
Prüft die wesentlichen Arbeitsabläufe von Ende zu Ende. Externe Dienste (Gmail, LinkedIn, Feeds) werden nicht aufgerufen.
"""
from __future__ import annotations

import json
import re
import shutil
import os
import socket
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo


def today_ch() -> date:
    """«Heute» in Schweizer Zeit – wie im Test-Browser (timezone_id Europe/Zurich), unabhängig von der Uhr des Testrechners."""
    return datetime.now(ZoneInfo("Europe/Zurich")).date()

from playwright.sync_api import Page, expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fake_webdav  # noqa: E402

expect.set_options(timeout=10_000)

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "tests" / "e2e" / "artifacts"
ART.mkdir(parents=True, exist_ok=True)
PORT = 8799
DAV_PORT = 8797
DAV_URL = f"http://127.0.0.1:{DAV_PORT}"
# Testanlass immer am 10. des nächsten Monats (unabhängig vom heutigen Datum)
_NEXT = (today_ch().replace(day=1) + __import__("datetime").timedelta(days=32)).replace(day=10)
EVENT_ISO, EVENT_CH, EVENT_ICS = _NEXT.isoformat(), _NEXT.strftime("%d.%m.%Y"), _NEXT.strftime("%Y%m%d")
SETUP_PW = "Test-Einrichtung-77"  # nur für Tests; das produktive Einrichtungspasswort steht nur als Hash im Helfer
OWN_PW = "Sicheres-Kennwort-2026"
MASTER = ("Admin", "medien@grundrechtsinitiative.ch")  # Einrichtungszugang
USER = ("Eva Muster", "medien@grundrechtsinitiative.ch")  # persönliches Konto dieses Computers
BASE = f"http://127.0.0.1:{PORT}"
BODY = (
    "Die dynamische Rechtsübernahme verändert die direkte Demokratie in der Schweiz grundlegend. "
    "Das Vertragspaket mit der EU bindet unser Land an künftiges Recht, das wir heute noch nicht kennen. "
    "Viele Bürgerinnen und Bürger wissen nicht, welche Folgen die Bilaterale III für ihre Mitbestimmung haben. "
    "Unsere Heimat lebt von Werten wie Eigenverantwortung, Neutralität und Föderalismus. "
    "Wer die Souveränität aufgibt, gibt auch die Kontrolle über die eigene Zukunft ab."
)

results: list[tuple[str, bool, str]] = []


def step(name):
    def deco(fn):
        def run(*a, **kw):
            t = time.time()
            try:
                fn(*a, **kw)
                results.append((name, True, f"{time.time() - t:.1f}s"))
                print(f"  ✓ {name}")
            except Exception as e:  # noqa: BLE001
                results.append((name, False, (str(e).splitlines() or [type(e).__name__])[0][:300]))
                print(f"  ✗ {name}: {e}")
                try:
                    a[0].screenshot(path=str(ART / f"fehler-{len(results):02d}.png"), full_page=True)
                    for _ in range(3):  # offene Dialoge schliessen, damit Folgeschritte unabhängig bleiben
                        a[0].keyboard.press("Escape")
                except Exception:
                    pass
        return run
    return deco


REAL_SRC = Path("/mnt/user-data/uploads/Grundrechtsinitiative/Quellenordner")
PNG1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


def make_sources(root: Path):
    """Kleiner Test-Quellenordner: eine Word-Grundposition, eine Excel-Versandliste, ein Bild."""
    import base64
    import docx
    import openpyxl
    for sub in ("Grundpositionen", "E-Mail-Versand-Liste", "Bilder"):
        (root / sub).mkdir(parents=True, exist_ok=True)
    d = docx.Document()
    d.add_heading("Souveränität und direkte Demokratie", 0)
    d.add_heading("Unsere Position", 1)
    d.add_paragraph(BODY.replace("ss", "ß", 1))
    d.save(root / "Grundpositionen" / "Souveränität und direkte Demokratie.docx")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Politik"
    ws.append(["Kategorie", "Ebene", "Organisation", "E-Mail", "Ort / Kanton", "Name / Kontakt"])
    ws.append(["Komitee", "Bund", "Komitee A", "anna@example.ch", "Bern", "Anna Muster"])
    ws.append(["Komitee", "Bund", "Komitee B", "beat@example.ch", "Zürich", "Beat Beispiel"])
    ws.append(["Komitee", "Bund", "Ohne Adresse", "", "Zürich", "Leer"])
    wb.create_sheet("Hinweise").append(["Diese Liste wird im Quellenordner gepflegt."])
    wb.save(root / "E-Mail-Versand-Liste" / "Versandliste.xlsx")
    (root / "Bilder" / "logo.png").write_bytes(base64.b64decode(PNG1))


def setup_hash(pw: str) -> str:
    sys.path.insert(0, str(ROOT / "helper"))
    import auth  # noqa: PLC0415
    return auth.hash_password(pw)


def kdrive_dir(tmp: Path) -> Path:
    return tmp / "kdrive" / "Gemeinsame Dokumente" / "PR_Assistent" / "PR_Assistent_Datenbank"


def start_kdrive(tmp: Path):
    """Test-kDrive (WebDAV) mit Ordner PR_Assistent_Datenbank und Quellenordner darin."""
    db = kdrive_dir(tmp)
    db.mkdir(parents=True, exist_ok=True)
    (tmp / "kdrive" / "Private").mkdir(exist_ok=True)
    make_sources(db / "Quellen")
    globals()["_DAV_SERVER"] = fake_webdav.serve(tmp / "kdrive", DAV_PORT)
    return globals()["_DAV_SERVER"]


def connect_local(page: Page, path: str):
    """Standard: Ordner, den die kDrive-App auf diesem Computer synchronisiert."""
    expect(page.get_by_role("heading", name="Mit kDrive verbinden")).to_be_visible()
    page.get_by_label("Über die kDrive-App (empfohlen)").check()
    page.get_by_label("Ordner auf diesem Computer (optional)").fill(path)
    page.get_by_role("button", name="Mit kDrive verbinden").click()


def connect_kdrive(page: Page, pw: str = fake_webdav.PASSWORD):
    """Alternative: direkt per WebDAV (nur kSuite Pro)."""
    expect(page.get_by_role("heading", name="Mit kDrive verbinden")).to_be_visible()
    page.get_by_label("Direkt per WebDAV (nur kSuite Pro)").check()
    page.get_by_label("E-Mail des gemeinsamen Infomaniak-Kontos").fill(fake_webdav.USER)
    page.get_by_label("App-Passwort").fill(pw)
    page.locator("form[aria-label='Mit kDrive verbinden'] details").evaluate("d => (d.open = true)")
    page.get_by_label("WebDAV-Adresse (optional)").fill(DAV_URL)
    page.get_by_role("button", name="Mit kDrive verbinden").click()


def start_helper(tmp: Path):
    make_sources(tmp / "Quellenordner")
    cfg = {"source_dir": str(tmp / "Quellenordner"), "port": PORT, "helper_key": "testschluessel", "allowed_origins": [BASE], "gmail": {"address": "", "app_password": ""}, "linkedin": {"access_token": "", "author_urn": ""}}
    (tmp / "config.json").write_text(json.dumps(cfg))
    env = {**os.environ, "HWA_CACHE": str(tmp / "cache"), "HWA_CONFIG": str(tmp / "config.json"), "HWA_SENT_LOG": str(tmp / "sent.json"), "HWA_USERS": str(tmp / "users.json"), "HWA_SETUP_HASH": setup_hash(SETUP_PW), "HWA_PORT": str(PORT)}
    proc = subprocess.Popen([sys.executable, str(ROOT / "helper" / "server.py")], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            socket.create_connection(("127.0.0.1", PORT), 0.2).close()
            return proc
        except OSError:
            time.sleep(0.1)
    raise RuntimeError("Helfer startet nicht")


def login(page: Page, name: str, email: str, pw: str):
    page.goto(BASE + "/?nosw")
    expect(page.get_by_role("heading", name=re.compile("Anmelden|Einrichten"))).to_be_visible()
    if not (ART / "00-anmeldung.png").exists():
        page.screenshot(path=str(ART / "00-anmeldung.png"))
    page.get_by_label("Name").fill(name)
    expect(page.get_by_label("E-Mail-Adresse")).to_have_value("medien@grundrechtsinitiative.ch")
    page.get_by_label("E-Mail-Adresse").fill(email)
    page.get_by_label("Passwort").fill(pw)
    page.locator("main.welcome button[type=submit]").click()


def logout(page: Page):
    page.locator(".user-btn").click()
    page.get_by_role("button", name="Abmelden").click()
    expect(page.get_by_role("heading", name="Anmelden")).to_be_visible()


def toast_text(page: Page) -> str:
    return page.locator(".toasts").inner_text()


def main():
    if not (ROOT / "dist" / "index.html").exists():
        print("dist fehlt – bitte zuerst npm run build")
        sys.exit(2)
    tmp = Path(tempfile.mkdtemp())
    dav = start_kdrive(tmp)
    helper = start_helper(tmp)
    console_errors: list[str] = []
    try:
        with sync_playwright() as p:
            chrome = os.environ.get("CHROME_PATH")
            browser = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
            ctx = browser.new_context(accept_downloads=True, locale="de-CH", timezone_id="Europe/Zurich", viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.on("console", lambda m: m.type == "error" and console_errors.append(m.text))
            page.on("pageerror", lambda e: console_errors.append(str(e)))
            run_main_flow(page, tmp)
            run_portal_flow(page, tmp)
            run_shared_flow(browser, page, tmp)
            run_real_sources(page, tmp)
            browser.close()
    finally:
        helper.terminate()
        globals()["_DAV_SERVER"].shutdown()
    ok = sum(1 for r in results if r[1])
    print(f"\n{ok}/{len(results)} Testschritte erfolgreich")
    relevant = [e for e in console_errors if "favicon" not in e and "net::ERR" not in e and "Failed to load resource" not in e]
    if relevant:
        print("Konsolenfehler:", *relevant[:10], sep="\n  ")
    (ART / "ergebnis.json").write_text(json.dumps({"results": results, "consoleErrors": relevant}, ensure_ascii=False, indent=1))
    sys.exit(0 if ok == len(results) and not relevant else 1)


def run_main_flow(page: Page, tmp: Path):
    print("Hauptablauf")

    @step("Erstes Öffnen: Einrichtungszugang, persönliches Konto anlegen, Admin danach gesperrt")
    def _(page):
        page.goto(BASE + "/?nosw")
        expect(page.get_by_role("heading", name="Einrichten")).to_be_visible()
        page.screenshot(path=str(ART / "00-einrichten.png"))
        login(page, "Admin", MASTER[1], "falsch")
        expect(page.get_by_role("alert")).to_contain_text("Einrichtungszugang")
        login(page, "Anderer Name", MASTER[1], SETUP_PW)
        expect(page.get_by_role("alert")).to_contain_text("Anmeldung fehlgeschlagen")
        login(page, *MASTER, SETUP_PW)
        expect(page.get_by_role("heading", name="Persönliches Konto anlegen")).to_be_visible()
        page.get_by_label("Ihr Name").fill("Admin")
        expect(page.get_by_label("E-Mail-Adresse für die Anmeldung")).to_have_value(USER[1])
        page.get_by_label("Neues Passwort", exact=True).fill(OWN_PW)
        page.get_by_label("Neues Passwort wiederholen").fill(OWN_PW)
        page.get_by_role("button", name="Konto anlegen und starten").click()
        expect(page.get_by_role("alert")).to_contain_text("eigenen Namen")
        page.get_by_label("Ihr Name").fill(USER[0])
        page.get_by_label("Neues Passwort", exact=True).fill("kurz")
        page.get_by_label("Neues Passwort wiederholen").fill("kurz")
        page.get_by_role("button", name="Konto anlegen und starten").click()
        expect(page.get_by_role("alert")).to_contain_text("mindestens 12 Zeichen")
        page.get_by_label("Neues Passwort", exact=True).fill(OWN_PW)
        page.get_by_label("Neues Passwort wiederholen").fill(OWN_PW)
        page.screenshot(path=str(ART / "00-konto-anlegen.png"))
        page.get_by_role("button", name="Konto anlegen und starten").click()
        # Ohne kDrive keine Daten: zuerst mit dem eigenen Infomaniak-Konto verbinden
        expect(page.get_by_role("heading", name="Mit kDrive verbinden")).to_be_visible()
        page.screenshot(path=str(ART / "00-kdrive-verbinden.png"))
        expect(page.get_by_label("Über die kDrive-App (empfohlen)")).to_be_checked()
        connect_local(page, str(tmp / "gibt-es-nicht"))
        expect(page.get_by_role("alert")).to_contain_text("existiert auf diesem Computer nicht")
        page.get_by_label("Direkt per WebDAV (nur kSuite Pro)").check()
        expect(page.get_by_label("E-Mail des gemeinsamen Infomaniak-Kontos")).to_have_value("medien@grundrechtsinitiative.ch")
        connect_kdrive(page, "falsches-App-Passwort")
        expect(page.get_by_role("alert")).to_contain_text("kDrive-Anmeldung abgelehnt")
        # Verbinden über den Ordner der kDrive-App (übergeordneter Ordner genügt, der Helfer sucht darin)
        connect_local(page, str(tmp / "kdrive"))
        # erstes Verbinden: das neue Profil liegt erst lokal → auf das kDrive übertragen
        dlg = page.get_by_role("dialog", name="Daten dieses Computers übernehmen?")
        expect(dlg).to_contain_text("Profile: 1")
        dlg.get_by_role("button", name="Auf das kDrive übertragen").click()
        expect(page.locator(".toasts")).to_contain_text("auf das kDrive übertragen")
        expect(page.get_by_role("heading", name="Guten Tag, Eva")).to_be_visible()
        cfg = (tmp / "config.json").read_text()
        assert fake_webdav.PASSWORD not in cfg, "App-Passwort im Klartext in config.json!"
        assert (kdrive_dir(tmp) / "Daten" / "users").is_dir() and len(list((kdrive_dir(tmp) / "Daten" / "users").glob("*.json"))) == 1, "Profil nicht auf dem kDrive"
        assert SETUP_PW not in (ROOT / "dist" / "app.js").read_text(), "Einrichtungspasswort im Quellcode!"
        users_json = (tmp / "users.json").read_text()
        assert SETUP_PW not in users_json and OWN_PW not in users_json, "Passwort im Klartext gespeichert!"
        assert len(json.loads(users_json)) == 1, "ein Computer, ein Benutzer"
        # Abmelden: Admin geht nicht mehr, persönliches Konto schon
        logout(page)
        expect(page.get_by_role("heading", name="Anmelden")).to_be_visible()
        login(page, *MASTER, SETUP_PW)
        expect(page.get_by_role("alert")).to_contain_text("nicht mehr möglich")
        login(page, *USER, OWN_PW)
        expect(page.get_by_role("heading", name="Guten Tag, Eva")).to_be_visible()
        page.screenshot(path=str(ART / "01-dashboard-leer.png"), full_page=True)
    _(page)

    @step("Grundpositionen aus dem Quellenordner (Word), nur lesen")
    def _(page):
        page.goto(BASE + "/#/artikel")
        expect(page.get_by_role("heading", name="Grundpositionen", exact=True)).to_be_visible()
        expect(page.locator("table.data")).to_contain_text("Souveränität und direkte Demokratie", timeout=15000)
        expect(page.get_by_text("Souveränität und direkte Demokratie.docx · übernommen")).to_be_visible()
        page.get_by_role("button", name="Aus Quellenordner aktualisieren").click()
        expect(page.locator(".toasts")).to_contain_text("1 unverändert")
        page.locator(".cell-main", has_text="Souveränität und direkte Demokratie").click()
        dlg = page.get_by_role("dialog")
        expect(dlg).to_contain_text("Änderungen bitte in der Datei vornehmen")
        expect(dlg).to_contain_text("Unsere Position")
        assert "ß" not in dlg.inner_text(), "ß nicht ersetzt"
        page.screenshot(path=str(ART / "02a-grundpositionen.png"), full_page=True)
        page.keyboard.press("Escape")
    _(page)

    @step("Kontakte aus der Excel-Versandliste; zusätzlicher Kontakt mit Duplikat- und Adressprüfung")
    def _(page):
        page.goto(BASE + "/#/kontakte")
        expect(page.locator("table.data tbody tr")).to_have_count(2)
        expect(page.locator("table.data")).to_contain_text("Politik – Komitee")
        expect(page.get_by_text("2 aus der Liste · 0 zusätzlich")).to_be_visible()
        page.locator("tr", has_text="Anna Muster").dblclick()
        dlg = page.get_by_role("dialog")
        expect(dlg).to_contain_text("Änderungen bitte in der Excel-Datei vornehmen")
        page.keyboard.press("Escape")
        page.get_by_role("button", name="Zusätzlicher Kontakt").click()
        dlg = page.get_by_role("dialog")
        dlg.get_by_label("Name").fill("Doppelt")
        dlg.get_by_label("E-Mail").fill("ANNA@example.ch")
        dlg.get_by_role("button", name="Speichern").click()
        expect(dlg).to_contain_text("gehört bereits zu «Anna Muster»")
        dlg.get_by_label("E-Mail").fill("kein-mail")
        dlg.get_by_role("button", name="Speichern").click()
        expect(dlg).to_contain_text("ungültig")
        dlg.get_by_label("Name").fill("Carla Neu")
        dlg.get_by_label("E-Mail").fill("carla@example.ch")
        dlg.get_by_label("Gruppe").fill("Presse")
        dlg.get_by_role("button", name="Speichern").click()
        expect(dlg).to_be_hidden()
        expect(page.locator("table.data tbody tr")).to_have_count(3)
        page.get_by_role("button", name="Aus Versandliste aktualisieren").click()
        expect(page.locator(".toasts")).to_contain_text("2 unverändert")
        expect(page.locator("table.data tbody tr")).to_have_count(3)
        with page.expect_download() as dl:
            page.get_by_role("button", name="Excel").first.click()
        path = tmp / "kontakte.xlsx"
        dl.value.save_as(path)
        assert "carla@example.ch" in zipfile.ZipFile(path).read("xl/worksheets/sheet1.xml").decode()
        page.screenshot(path=str(ART / "02b-kontakte.png"), full_page=True)
    _(page)

    @step("E-Mail-Entwurf: Vorlage ohne KI, Limit, Empfänger, Hervorhebung")
    def _(page):
        page.goto(BASE + "/#/email?neu=1")
        expect(page.locator("#ed-body")).to_be_visible()
        page.get_by_role("button", name="Vorlage aus Grundpositionen (ohne KI)").click()
        body = page.locator("#ed-body")
        expect(body).not_to_have_value("")
        val = body.input_value()
        assert "ß" not in val, "ß nicht ersetzt"
        assert "[[" in val, "kein Schlüsselsatz"
        counter = page.locator("#ed-count").inner_text()
        used, limit = [int(x) for x in counter.split(" Zeichen")[0].split(" / ")]
        assert used <= limit, counter
        page.locator("#ed-title").fill("Rundmail November")
        page.get_by_role("button", name="+ Politik (alle)").click()
        expect(page.get_by_text("2 Kontakte gewählt")).to_be_visible()
        page.get_by_label("Empfänger suchen").fill("carla")
        page.get_by_role("button", name="+ alle 1 Treffer").click()
        expect(page.get_by_text("3 Kontakte gewählt")).to_be_visible()
        page.get_by_role("button", name="− Treffer entfernen").click()
        expect(page.get_by_text("2 Kontakte gewählt")).to_be_visible()
        page.get_by_label("Empfänger suchen").fill("")
        expect(page.locator(".preview .key, .preview strong").first).to_be_visible()
        # Ohne Gmail-Konfiguration ist der Versand gesperrt, mit klarem Hinweis
        expect(page.get_by_role("button", name="An 2 Kontakte senden …")).to_be_disabled()
        expect(page.get_by_text("Das E-Mail-Konto ist im Helfer nicht eingerichtet")).to_be_visible()
        page.keyboard.press("Control+s")
        expect(page.locator(".toasts")).to_contain_text("Gespeichert")
        page.screenshot(path=str(ART / "02-editor-email.png"), full_page=True)
    _(page)

    @step("Limit-Überschreitung wird angezeigt und gekürzt")
    def _(page):
        page.get_by_label("Zeichenlimit").select_option("500")
        body = page.locator("#ed-body")
        body.fill(body.input_value() + " " + BODY * 2)
        expect(page.locator("#ed-count")).to_contain_text("zu viel")
        page.get_by_role("button", name="Kürzen").click()
        expect(page.locator("#ed-count")).not_to_contain_text("zu viel")
    _(page)

    @step("LinkedIn-Entwurf mit Bild per Datei")
    def _(page):
        png = tmp / "bild.png"
        import base64
        png.write_bytes(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="))
        page.goto(BASE + "/#/linkedin?neu=1")
        page.locator("#ed-body").fill("Unsere **Heimat** braucht klare Werte.")
        page.locator(".dropzone input[type=file]").set_input_files(str(png))
        expect(page.get_by_role("img", name="Gewähltes Bild für den LinkedIn-Beitrag").first).to_be_visible()
        expect(page.locator(".preview.linkedin")).to_contain_text("𝗛𝗲𝗶𝗺𝗮𝘁")
    _(page)

    @step("Medienartikel manuell erfassen, Leserbrief und «Nicht relevant»")
    def _(page):
        page.goto(BASE + "/#/medien")
        for t, u in (("Bundesrat verabschiedet Botschaft", "https://www.nzz.ch/schweiz/botschaft-1"), ("Wetter im November", "https://www.srf.ch/meteo/1")):
            page.get_by_role("button", name="Manuell erfassen").click()
            dlg = page.get_by_role("dialog")
            dlg.get_by_label("Titel").fill(t)
            dlg.get_by_label("Adresse (URL)").fill(u)
            dlg.get_by_label("Datum").fill("28.11.2026")
            dlg.get_by_role("button", name="Speichern").click()
            expect(dlg).to_be_hidden()
        page.get_by_role("button", name="Manuell erfassen").click()
        dlg = page.get_by_role("dialog")
        dlg.get_by_label("Titel").fill("Doppelt")
        dlg.get_by_label("Adresse (URL)").fill("https://nzz.ch/schweiz/botschaft-1/?utm_source=x")
        dlg.get_by_role("button", name="Speichern").click()
        expect(dlg).to_contain_text("bereits erfasst")
        dlg.get_by_role("button", name="Abbrechen").click()
        page.goto(BASE + "/#/leserbrief")
        item = page.locator("li.media-item", has_text="Wetter im November")
        item.get_by_role("button", name="Nicht relevant").click()
        expect(page.locator("li.media-item", has_text="Wetter im November")).to_have_count(0)
        page.locator("li.media-item", has_text="Bundesrat").get_by_role("button", name="Leserbrief verfassen").click()
        expect(page.locator("#ed-title")).to_have_value("Leserbrief: Bundesrat verabschiedet Botschaft")
        page.get_by_role("button", name="Vorlage aus Grundpositionen (ohne KI)").click()
        expect(page.locator("#ed-body")).to_have_value(__import__("re").compile("^Zum Artikel «Bundesrat verabschiedet Botschaft» \\(nzz.ch, 28.11.2026\\):"))
        with page.expect_download() as dl:
            page.get_by_role("button", name="PDF-Brief herunterladen").click()
        pdf = tmp / "brief.pdf"
        dl.value.save_as(pdf)
        assert pdf.read_bytes()[:5] == b"%PDF-", "kein PDF"
        page.get_by_role("dialog").get_by_role("button", name="Als erledigt markieren").click()
        expect(page.locator(".badge", has_text="Erledigt").first).to_be_visible()
        # Pro Medienartikel nur ein Leserbrief: Kommentar-Menü ist unabhängig
        page.goto(BASE + "/#/kommentar")
        expect(page.locator("li.media-item")).to_have_count(2)
        page.goto(BASE + "/#/leserbrief")
        expect(page.locator("li.media-item")).to_have_count(0)
        page.get_by_role("button", name="Nicht relevant").click()
        page.locator("li.media-item", has_text="Wetter").get_by_role("button", name="Für erneute Bearbeitung freigeben").click()
        page.get_by_role("button", name="Offen", exact=True).click()
        expect(page.locator("li.media-item", has_text="Wetter")).to_have_count(1)
    _(page)

    @step("Mediensuche: «Suche in der Schweiz», bisherige Suchergebnisse einmalig gelöscht, manuelle bleiben")
    def _(page):
        page.goto(BASE + "/#/medien")
        expect(page.get_by_text("Suche in der Schweiz", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Suche in der Schweiz starten")).to_be_visible()
        page.screenshot(path=str(ART / "mediensuche-schweiz.png"))
        # Zwei alte Treffer der früheren Suche (Bing/Google) auf das kDrive legen und die einmalige Bereinigung erneut auslösen
        now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
        for rid, origin, url in (("alt-1", "bing", "https://www.spiegel.de/x"), ("alt-2", "google", "https://news.google.com/rss/articles/y")):
            (kdrive_dir(tmp) / "Daten" / "media" / f"{rid}.json").write_text(json.dumps({"id": rid, "createdAt": now, "updatedAt": now, "url": url, "title": "Alter Suchtreffer " + rid, "source": "alt", "origin": origin, "query": "EU", "state": {"leserbrief": "offen", "kommentar": "offen"}}))
        page.evaluate("() => localStorage.removeItem('hwa.mediensuche.zurueckgesetzt.2026-12-16')")
        page.reload()
        expect(page.locator(".toasts")).to_contain_text("2 bisherige Suchergebnisse gelöscht")
        expect(page.get_by_text("Alter Suchtreffer")).to_have_count(0)
        expect(page.get_by_text("Bundesrat verabschiedet Botschaft")).to_be_visible()
        purged = json.loads((kdrive_dir(tmp) / "Daten" / "media" / "alt-1.json").read_text())
        assert purged.get("purgedAt"), "Löschung nicht auf dem kDrive"
        expect(page.get_by_text("Wetter im November")).to_be_visible()
        # nur einmal je Computer
        page.reload()
        expect(page.get_by_text("Mediensuche zurückgesetzt")).to_have_count(0)
    _(page)

    @step("Kontextmenü, Papierkorb, Rückgängig (Strg+Z), Wiederherstellen")
    def _(page):
        page.goto(BASE + "/#/kontakte")
        page.locator("tr", has_text="Carla Neu").click(button="right")
        page.get_by_role("menuitem", name="In den Papierkorb").click()
        expect(page.locator("table.data tbody tr")).to_have_count(2)
        page.locator("body").click()
        page.keyboard.press("Control+z")
        expect(page.locator("table.data tbody tr")).to_have_count(3)
        page.locator("tr", has_text="Carla Neu").click(button="right")
        page.get_by_role("menuitem", name="In den Papierkorb").click()
        page.goto(BASE + "/#/papierkorb")
        expect(page.locator("table.data")).to_contain_text("Carla Neu")
        page.locator("tr", has_text="Carla Neu").click(button="right")
        page.get_by_role("menuitem", name="Wiederherstellen").click()
        page.goto(BASE + "/#/kontakte")
        expect(page.locator("table.data tbody tr")).to_have_count(3)
    _(page)

    @step("Mehrfachauswahl und Massenbearbeitung")
    def _(page):
        page.get_by_label("Alle sichtbaren auswählen").check()
        expect(page.locator(".bulkbar")).to_contain_text("3 ausgewählt")
        expect(page.get_by_role("button", name="Gruppe ändern")).to_have_count(0)  # Listenkontakte sind schreibgeschützt
        page.get_by_label("Alle sichtbaren auswählen").uncheck()
        page.get_by_placeholder("Suchen …").fill("Carla")
        page.get_by_label("Alle sichtbaren auswählen").check()
        expect(page.locator(".bulkbar")).to_contain_text("1 ausgewählt")
        page.get_by_role("button", name="Gruppe ändern").click()
        page.get_by_role("dialog").get_by_label("Gruppe").fill("Verteiler")
        page.get_by_role("button", name="Übernehmen").click()
        expect(page.locator("table.data")).to_contain_text("Verteiler")
        page.get_by_placeholder("Suchen …").fill("")
    _(page)

    @step("Globale Suche (Strg+K)")
    def _(page):
        page.keyboard.press("Control+k")
        page.get_by_placeholder("Suchen oder Befehl eingeben …").fill("Souveränität")
        expect(page.locator(".palette").get_by_role("option").first).to_contain_text("Souveränität und direkte Demokratie")
        page.keyboard.press("Enter")
        expect(page.get_by_role("dialog")).to_contain_text("Änderungen bitte in der Datei vornehmen")
        page.keyboard.press("Escape")
    _(page)

    @step("Änderungsverlauf mit vorher/nachher")
    def _(page):
        page.goto(BASE + "/#/verlauf")
        page.get_by_label("Verlauf durchsuchen").fill("Carla")
        first = page.locator(".timeline li").first
        expect(first).to_contain_text("geändert")
        first.get_by_role("button").first.click()
        dlg = page.get_by_role("dialog")
        expect(dlg).to_contain_text("Gruppe")
        expect(dlg.locator(".old")).to_contain_text("Presse")
        expect(dlg.locator(".new")).to_contain_text("Verteiler")
        page.keyboard.press("Escape")
    _(page)

    @step("Statistik mit Diagrammen, Filter, Excel- und PDF-Export")
    def _(page):
        page.goto(BASE + "/#/statistik")
        expect(page.locator(".kpi .value").first).to_have_text("3")
        expect(page.locator("figure.chart svg").first).to_be_visible()
        page.get_by_label("Bereich", exact=True).select_option("linkedin")
        expect(page.locator(".kpi .value").first).to_have_text("1")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Excel").click()
        x = tmp / "stat.xlsx"
        dl.value.save_as(x)
        assert len(zipfile.ZipFile(x).namelist()) > 8
        with page.expect_download() as dl:
            page.get_by_role("button", name="PDF").click()
        pdfp = tmp / "stat.pdf"
        dl.value.save_as(pdfp)
        assert pdfp.read_bytes()[:5] == b"%PDF-"
        page.get_by_label("Bereich", exact=True).select_option("")
        page.wait_for_timeout(5500)  # Meldungen ausblenden lassen
        page.screenshot(path=str(ART / "03-statistik.png"), full_page=True)
    _(page)

    @step("Lokaler Helfer: Schlüssel und Sitzung automatisch, veralteter Schlüssel wird erneuert, Status geprüft")
    def _(page):
        page.goto(BASE + "/#/email")
        page.get_by_role("link", name="Rundmail November").click()
        expect(page.get_by_text("Das E-Mail-Konto ist im Helfer nicht eingerichtet")).to_be_visible()
        expect(page.get_by_text("Der lokale Helfer läuft nicht")).to_have_count(0)
        # Veralteter Schlüssel im Browser (z. B. nach Neuinstallation des Helfers): wird selbst erneuert
        set_key = """async (k) => await new Promise((ok, no) => { const r = indexedDB.open('heimat-und-werte'); r.onerror = no; r.onsuccess = () => { const tx = r.result.transaction('settings', 'readwrite'); tx.objectStore('settings').put({ id: 'helperKey', value: k }); tx.oncomplete = () => { r.result.close(); ok(true); }; tx.onerror = no; }; })"""
        get_key = """async () => await new Promise((ok, no) => { const r = indexedDB.open('heimat-und-werte'); r.onerror = no; r.onsuccess = () => { const q = r.result.transaction('settings').objectStore('settings').get('helperKey'); q.onsuccess = () => { r.result.close(); ok(q.result ? q.result.value : ''); }; }; })"""
        page.evaluate(set_key, "veralteter-schluessel")
        page.reload()
        page.goto(BASE + "/#/email")
        page.get_by_role("link", name="Rundmail November").click()
        expect(page.get_by_text("Das E-Mail-Konto ist im Helfer nicht eingerichtet")).to_be_visible()
        expect(page.get_by_text("Der Helfer-Schlüssel stimmt nicht")).to_have_count(0)
        fresh = page.evaluate(get_key)
        assert fresh and fresh != "veralteter-schluessel", "Schlüssel wurde nicht erneuert"
    _(page)


    @step("Initiativtext direkt unter «Initiative», Innovation ohne Untermenü")
    def _(page):
        page.goto(BASE + "/#/initiative/initiativtext")
        expect(page.locator(".sidebar a", has_text="Initiativtext")).to_have_count(0)  # kein einzelner Untermenüpunkt
        expect(page.locator(".sidebar a", has_text="Innovatives Marketing")).to_have_count(0)
        expect(page.locator(".sidebar a[aria-current=page]")).to_have_text("Initiative")
        page.get_by_role("button", name="Bearbeiten").click()
        page.locator("#doc-body").fill("# Eidgenössische Volksinitiative\n\nDie Bundesverfassung wird wie folgt geändert:\n\n- **Art. 1** Grundrechte gelten.\n- Art. 2 Gerichte prüfen.")
        expect(page.locator(".prose h2")).to_have_text("Eidgenössische Volksinitiative")
        page.get_by_role("button", name="Speichern").click()
        expect(page.locator("article.prose")).to_contain_text("Gerichte prüfen")
    _(page)

    @step("Strategie: eine Seite mit Argumentation und Antworten auf wichtige Fragen, ohne Untermenü")
    def _(page):
        page.goto(BASE + "/#/dashboard")
        side = page.locator(".sidebar")
        expect(side.locator("a", has_text="Argumentation")).to_have_count(0)
        expect(side.locator("a", has_text="Antworten auf wichtige Fragen")).to_have_count(0)
        side.locator("a", has_text="Strategie").click()
        expect(page.get_by_role("heading", name="Strategie", exact=True)).to_be_visible()
        expect(side.locator("a[aria-current=page]")).to_have_text("Strategie")
        arg = page.locator("#abschnitt-argumentation")
        faq = page.locator("#abschnitt-fragen")
        expect(arg.get_by_role("heading", name="Argumentation", exact=True)).to_be_visible()
        expect(faq.get_by_role("heading", name="Antworten auf wichtige Fragen", exact=True)).to_be_visible()
        arg.get_by_role("button", name="Bearbeiten").click()
        page.locator("#doc-body").fill("## Kernargument\n\nGrundrechte brauchen wirksamen Schutz.")
        arg.get_by_role("button", name="Speichern").click()
        expect(arg.locator("article.prose")).to_contain_text("wirksamen Schutz")
        page.get_by_role("button", name="Antworten auf wichtige Fragen").click()
        for q, a in (("Warum braucht es die Initiative?", "Weil Einschränkungen gerichtlich überprüfbar sein sollen."), ("Wer steht dahinter?", "Ein überparteiliches Komitee.")):
            page.get_by_role("button", name="Frage hinzufügen").click()
            d = page.get_by_role("dialog")
            d.get_by_label("Frage").fill(q)
            d.get_by_label("Kategorie").fill("Allgemein")
            d.get_by_label("Antwort").fill(a)
            d.get_by_role("button", name="Speichern").click()
            expect(d).to_be_hidden()
        page.get_by_text("Warum braucht es die Initiative?").click()
        expect(page.get_by_text("gerichtlich überprüfbar")).to_be_visible()
        page.get_by_role("button", name="Nach oben").nth(1).click()
        expect(page.locator(".faq summary strong").first).to_have_text("Wer steht dahinter?")
        # alte Adressen führen weiterhin auf die gemeinsame Seite
        page.goto(BASE + "/#/strategie/fragen")
        expect(page.get_by_role("heading", name="Strategie", exact=True)).to_be_visible()
        expect(page.locator("#abschnitt-fragen")).to_be_in_viewport()
        page.screenshot(path=str(ART / "12-strategie.png"), full_page=True)
    _(page)

    @step("Grundrechtsinitiative: Aktualisieren mit Vorschau bzw. klarer Meldung, manuelle Pflege")
    def _(page):
        page.goto(BASE + "/#/grundrechtsinitiative")
        page.get_by_role("button", name="Von der Webseite aktualisieren").click()
        dlg = page.get_by_role("dialog")
        toasts = page.locator(".toast.err")
        expect(dlg.or_(toasts).first).to_be_visible(timeout=40_000)
        if dlg.is_visible():  # mit Internet: Vorschau übernehmen
            dlg.get_by_role("button", name="Übernehmen").click()
            expect(page.locator("article.prose")).to_be_visible()
        else:  # ohne Internet: verständliche Fehlermeldung, nichts gespeichert
            expect(toasts.first).to_contain_text("nicht erreichbar")
        page.get_by_role("tab", name="Kontakt").click()
        page.get_by_role("button", name="Bearbeiten").click()
        page.get_by_role("dialog").get_by_label("Text").fill("## Kontakt\n\ninfo@grundrechtsinitiative.ch")
        page.get_by_role("dialog").get_by_role("button", name="Speichern").click()
        expect(page.locator("article.prose")).to_contain_text("info@grundrechtsinitiative.ch")
    _(page)

    @step("Medienanfragen: erfassen, Frist überschritten, Status, Postfach-Abruf ohne Verbindung")
    def _(page):
        page.goto(BASE + "/#/medienanfragen")
        page.get_by_role("button", name="Anfrage erfassen").click()
        d = page.get_by_role("dialog")
        d.get_by_label("Medium").fill("SRF")
        d.get_by_label("Journalist/in").fill("Eva Reporter")
        d.get_by_label("E-Mail").fill("eva@srf.ch")
        d.get_by_label("Thema / Betreff").fill("Interview zur Grundrechtsinitiative")
        d.get_by_label("Frist").fill("01.11.2026")
        d.get_by_role("button", name="Speichern").click()
        expect(d).to_be_hidden()
        expect(page.locator("table.data")).to_contain_text("Interview zur Grundrechtsinitiative")
        expect(page.locator(".badge.err").first).to_contain_text("01.11.2026")
        expect(page.locator("button.kpi", has_text="Neu")).to_contain_text("1 mit überschrittener Frist")
        page.locator("tr", has_text="SRF").click(button="right")
        page.get_by_role("menuitem", name="Status: Beantwortet").click()
        expect(page.locator("tr", has_text="SRF")).to_contain_text("Beantwortet")
        page.get_by_role("button", name="Jetzt E-Mails abrufen").click()
        expect(page.locator(".toast.err").first).to_contain_text("nicht verbunden")
    _(page)

    @step("Schweizer Tournee: Partner, Event, Kalender, Kalenderdatei")
    def _(page):
        page.goto(BASE + "/#/tournee")
        page.get_by_role("button", name="Partner erfassen").click()
        d = page.get_by_role("dialog")
        d.get_by_label("Name der Organisation").fill("Verein Freiheit Bern")
        d.get_by_label("Kontaktperson").fill("Hans Muster")
        d.get_by_label("Telefonnummer").fill("+41 31 123 45 67")
        d.get_by_label("E-Mail-Adresse").fill("hans@verein.ch")
        d.get_by_label("Webseite").fill("verein.ch")
        d.get_by_role("button", name="Speichern").click()
        expect(d).to_contain_text("https://")
        d.get_by_label("Webseite").fill("https://verein.ch")
        d.get_by_role("button", name="Speichern").click()
        expect(d).to_be_hidden()
        page.get_by_role("button", name="Neuen Event erfassen").click()
        d = page.get_by_role("dialog")
        d.get_by_label("Veranstaltungsname").fill("Infoabend Bern")
        d.get_by_label("Veranstaltungsort").fill("Kornhaus, Bern")
        d.get_by_label("Datum").fill(EVENT_ISO)
        d.get_by_label("Uhrzeit").fill("25:00")
        d.get_by_role("button", name="Speichern").click()
        expect(d).to_contain_text("24 Stunden")
        d.get_by_label("Uhrzeit").fill("19:30")
        d.get_by_role("button", name="Verein Freiheit Bern").click()
        expect(d.locator(".partner-block")).to_contain_text("Hans Muster")
        d.get_by_label("Status").select_option("bestaetigt")
        d.get_by_role("button", name="Speichern").click()
        expect(d).to_be_hidden()
        page.get_by_role("button", name="Nächster Monat").click()
        expect(page.locator(".cal-event")).to_contain_text("Infoabend Bern")
        page.get_by_role("tab", name="Veranstaltungen (1)").click()
        expect(page.locator("table.data")).to_contain_text(EVENT_CH)
        with page.expect_download() as dl:
            page.get_by_role("button", name="Kalenderdatei (.ics)").click()
        ics = tmp / "tournee.ics"
        dl.value.save_as(ics)
        t = ics.read_text()
        assert "SUMMARY:Infoabend Bern" in t and f"DTSTART;TZID=Europe/Zurich:{EVENT_ICS}T193000" in t, t
        page.get_by_role("tab", name="Veranstaltungspartner (1)").click()
        expect(page.locator("table.data")).to_contain_text("Hans Muster")
        page.get_by_role("tab", name="Kalender").click()
        page.screenshot(path=str(ART / "08-tournee.png"), full_page=True)
    _(page)

    @step("Innovation: Ideen aus ChatGPT-Antwort übernehmen, bewerten, kategorisieren")
    def _(page):
        page.goto(BASE + "/#/innovation/marketing")
        page.get_by_role("button", name="Ideen mit ChatGPT entwickeln").click()
        d = page.get_by_role("dialog")
        d.get_by_label("Ziel", exact=True).fill("10 000 Unterschriften")
        d.get_by_label("2. Antwort von ChatGPT hier einfügen").fill(
            "Gerne, hier sind Ideen:\n\n1. **Grundrechte-Velotour**: Velotour durch alle Kantonshauptorte.\nKategorie: Veranstaltung\n"
            "2. **Erklärvideo**: 60 Sekunden für Social Media.\nKategorie: Social Media\n3. **Strassenkreide-Aktion**: Botschaften vor Gemeindehäusern.\nKategorie: Guerilla\n\nViel Erfolg!")
        expect(d).to_contain_text("Erkannte Ideen prüfen (3)")
        d.get_by_role("button", name="3 Ideen speichern").click()
        expect(page.locator("table.data tbody tr")).to_have_count(3)
        page.locator("tr", has_text="Grundrechte-Velotour").click(button="right")
        page.get_by_role("menuitem", name="Weiterverfolgen").click()
        page.locator("tr", has_text="Strassenkreide").click(button="right")
        page.get_by_role("menuitem", name="Verwerfen").click()
        expect(page.locator("button.kpi", has_text="Weiterverfolgen")).to_contain_text("1")
        page.locator("tr", has_text="Erklärvideo").dblclick()
        d = page.get_by_role("dialog")
        d.get_by_role("radio", name="4 Sterne").click()
        d.get_by_role("button", name="Speichern").click()
        expect(page.locator("tr", has_text="Erklärvideo").get_by_role("img", name="4 von 5 Sternen")).to_be_visible()
    _(page)

    @step("Bilddatenbank: nur Bilder, ohne Bildgenerator; hinzufügen, herunterladen, entfernen")
    def _(page):
        import base64
        png = tmp / "motiv.png"
        png.write_bytes(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="))
        page.goto(BASE + "/#/dashboard")
        side = page.locator(".sidebar")
        expect(side.locator("a", has_text="Bildgenerator")).to_have_count(0)
        side.locator("a", has_text="Bilddatenbank").click()
        expect(page.get_by_role("heading", name="Bilddatenbank", exact=True)).to_be_visible()
        for gone in ("Bild erstellen", "Referenzbilder", "Designrichtlinie"):
            expect(page.get_by_text(gone)).to_have_count(0)
        expect(page.get_by_role("tab")).to_have_count(0)
        expect(page.get_by_text("1 Bild(er)", exact=True)).to_be_visible()
        page.locator(".dropzone input[type=file]").set_input_files(str(png))
        expect(page.locator(".toasts")).to_contain_text("in der Bilddatenbank gespeichert")
        expect(page.get_by_text("2 Bild(er)", exact=True)).to_be_visible()
        assert (kdrive_dir(tmp) / "Quellen" / "Bilder" / "motiv.png").exists(), "Bild nicht im Ordner «Bilder» auf dem kDrive gespeichert"
        page.goto(BASE + "/#/bildgenerator")  # alte Adresse
        expect(page.get_by_role("heading", name="Bilddatenbank", exact=True)).to_be_visible()
        page.screenshot(path=str(ART / "13-bilddatenbank.png"), full_page=True)
        page.get_by_role("button", name="Bild motiv.png").click()
        with page.expect_download() as dl:
            page.get_by_role("dialog").get_by_role("link", name="Herunterladen").click()
        assert dl.value.suggested_filename == "motiv.png"
        page.get_by_role("dialog").get_by_role("button", name="Entfernen").click()
        page.get_by_role("dialog").get_by_role("button", name="Entfernen").last.click()
        expect(page.locator(".toasts")).to_contain_text("_Papierkorb")
        assert (kdrive_dir(tmp) / "Quellen" / "Bilder" / "_Papierkorb" / "motiv.png").exists()
        expect(page.get_by_text("1 Bild(er)", exact=True)).to_be_visible()
        # LinkedIn: Bild aus der Bilddatenbank wählen
        page.goto(BASE + "/#/linkedin?neu=1")
        page.get_by_role("button", name="Aus der Bilddatenbank wählen").click()
        page.get_by_role("dialog").get_by_role("button", name="Bild logo.png").click()
        expect(page.get_by_role("img", name="Gewähltes Bild für den LinkedIn-Beitrag").first).to_be_visible()
    _(page)

    @step("News-E-Mail-Planer direkt auf «News-E-Mail»: planen, Erinnerung, Entwurf erstellen, Rhythmus, Kalenderdatei")
    def _(page):
        soon = today_ch() + timedelta(days=2)
        page.goto(BASE + "/#/dashboard")
        side = page.locator(".sidebar")
        expect(side.locator("a", has_text="Planer")).to_have_count(0)  # kein Untermenü
        side.locator("a", has_text="News-E-Mail").first.click()
        expect(page.get_by_role("heading", name="News-E-Mail-Planer")).to_be_visible()
        expect(page.get_by_role("heading", name="Entwürfe", exact=True)).to_be_visible()
        page.get_by_role("button", name="Versand planen").click()
        page.locator("#np-d").fill(soon.isoformat())
        expect(page.locator("#np-due")).to_have_value((soon - timedelta(days=2)).isoformat())
        page.locator("#np-t").fill("07:30")
        page.locator("#np-topic").fill("Planer-Test Grundrechte")
        page.get_by_role("group", name="Grundpositionen").locator("button").first.click()
        page.get_by_role("group", name="Zielgruppe").get_by_role("button", name="Politik (alle)").click()
        expect(page.get_by_text("2 aktive Adressen")).to_be_visible()
        page.locator("#np-occ").fill("Test-Anlass")
        page.get_by_role("button", name="Speichern", exact=True).click()
        expect(page.locator(".toasts")).to_contain_text("Versand geplant")
        row = page.locator("#abschnitt-planer tr", has_text="Planer-Test Grundrechte")
        expect(row).to_contain_text(soon.strftime("%d.%m.%Y"))
        expect(row).to_contain_text("07:30")
        expect(row).to_contain_text("2 Adr.")
        expect(row).to_contain_text("Geplant")
        expect(row.locator(".badge", has_text="Noch kein Entwurf")).to_be_visible()
        page.screenshot(path=str(ART / "planer-01.png"), full_page=True)
        # Entwurf aus dem Plan: Thema, Grundposition und Empfänger übernommen
        row.get_by_role("button", name="Erstellen").click()
        expect(page.locator("#ed-title")).to_have_value("Planer-Test Grundrechte")
        expect(page.get_by_text("2 Kontakte gewählt")).to_be_visible()
        page.go_back()
        row = page.locator("#abschnitt-planer tr", has_text="Planer-Test Grundrechte")
        expect(row).to_contain_text("In Arbeit")
        expect(row.get_by_role("link", name="Öffnen")).to_be_visible()
        # Rhythmus: alle 2 Wochen über 6 Wochen = 4 Termine
        start = today_ch() + timedelta(days=20)
        page.get_by_role("button", name="Rhythmus anlegen").click()
        page.locator("#sr-s").fill(start.isoformat())
        page.locator("#sr-i").select_option("2wochen")
        page.locator("#sr-u").fill((start + timedelta(days=42)).isoformat())
        page.get_by_role("button", name="4 Versände anlegen").click()
        expect(page.locator(".toasts")).to_contain_text("4 Versände geplant")
        expect(page.locator("#abschnitt-planer tr", has_text="Thema offen")).to_have_count(4)
        # Kalenderdatei
        with page.expect_download() as dl:
            page.get_by_role("button", name="Kalender (.ics)").click()
        ics = Path(dl.value.path()).read_text(encoding="utf-8")
        assert ics.count("BEGIN:VEVENT") == 5, ics
        assert "TZID=Europe/Zurich" in ics and "Planer-Test Grundrechte" in ics
        # Übersicht
        page.goto(BASE + "/#/dashboard")
        card = page.locator("a.kpi", has_text="Nächste News-E-Mail")
        expect(card).to_contain_text(soon.strftime("%d.%m.%Y"))
        page.screenshot(path=str(ART / "planer-02-uebersicht.png"), full_page=True)
    _(page)

    @step("E-Mail-Signatur mit Logo, automatisch im E-Mail-Entwurf")
    def _(page):
        page.goto(BASE + "/#/einstellungen?tab=profil")
        ed = page.get_by_role("textbox", name="E-Mail-Signatur")
        ed.click()
        page.keyboard.type("Samuel Hochstrasser")
        page.keyboard.press("Enter")
        page.keyboard.type("Grundrechtsinitiative")
        page.locator("input[aria-label='Bild für Signatur wählen']").set_input_files(str(tmp / "motiv.png"))
        expect(ed.locator("img")).to_have_count(1)
        page.get_by_role("button", name="Signatur speichern").click()
        expect(page.locator(".toasts")).to_contain_text("Signatur gespeichert")
        page.goto(BASE + "/#/email")
        page.get_by_role("link", name="Rundmail November").click()
        sig = page.locator(".preview .signature")
        expect(sig).to_contain_text("Grundrechtsinitiative")
        expect(sig.locator("img")).to_have_count(1)
        page.get_by_label("E-Mail-Signatur anfügen").uncheck()
        expect(page.locator(".preview .signature")).to_have_count(0)
        page.get_by_label("E-Mail-Signatur anfügen").check()
    _(page)

    @step("Admin: Mein Konto (Name, E-Mail, Passwort), keine Rollen, Konten, Zugangsdaten")
    def _(page):
        page.goto(BASE + "/#/admin")
        expect(page.get_by_role("heading", name="Mein Konto")).to_be_visible()
        expect(page.get_by_text("Benutzer erfassen")).to_have_count(0)
        expect(page.get_by_text("Rolle")).to_have_count(0)
        page.get_by_label("Name", exact=True).fill("Eva Beispiel")
        page.get_by_role("button", name="Speichern", exact=True).click()
        expect(page.locator(".toasts")).to_contain_text("Konto gespeichert")
        expect(page.locator(".user-btn")).to_contain_text("Eva Beispiel")
        page.get_by_role("button", name="Passwort ändern").click()
        d = page.get_by_role("dialog")
        d.get_by_label("Bisheriges Passwort").fill(OWN_PW)
        d.get_by_label("Neues Passwort", exact=True).fill("Blauer-Himmel-2026")
        d.get_by_label("Neues Passwort wiederholen").fill("Blauer-Himmel-2026")
        d.get_by_role("button", name="Passwort speichern").click()
        expect(page.locator(".toasts")).to_contain_text("Passwort geändert")
        page.get_by_role("button", name="Kontoverknüpfungen").click()
        expect(page.locator(".card", has_text="E-Mail-Konto").first).to_contain_text("nicht verbunden")
        expect(page.locator(".card", has_text="ChatGPT / OpenAI").first).to_contain_text("manuell")
        page.get_by_role("button", name="Zugangsdaten & Schnittstellen").click()
        page.get_by_label("Stichwörter für Medienanfragen").fill("Medienanfrage\nInterview\nTalkshow")
        # E-Mail-Konto medien@grundrechtsinitiative.ch: Server ergeben sich aus der Adresse, Passwort nur geschützt
        expect(page.get_by_label("Postausgang (SMTP)")).to_have_attribute("placeholder", "mail.grundrechtsinitiative.ch")
        expect(page.get_by_label("Kopie in «Gesendet»")).to_have_value("ja")
        page.get_by_label("E-Mail-Adresse", exact=True).fill("medien@grundrechtsinitiative.ch")
        page.get_by_label("Passwort", exact=True).fill("Postfach-Test-Passwort-9")
        page.get_by_role("button", name="Speichern", exact=True).click()
        expect(page.locator(".toasts")).to_contain_text("Zugangsdaten gespeichert")
        cfg = json.loads((tmp / "config.json").read_text())
        assert cfg["media_keywords"] == ["Medienanfrage", "Interview", "Talkshow"], cfg["media_keywords"]
        assert cfg["gmail"]["address"] == "medien@grundrechtsinitiative.ch", cfg["gmail"]
        assert "Postfach-Test-Passwort-9" not in (tmp / "config.json").read_text(), "Passwort im Klartext"
        page.get_by_role("button", name="Kontoverknüpfungen").click()
        expect(page.locator(".card", has_text="E-Mail-Konto").first).to_contain_text("eingerichtet")
        expect(page.locator(".card", has_text="E-Mail-Konto").first).to_contain_text("medien@grundrechtsinitiative.ch")
        logout(page)
        login(page, *USER, OWN_PW)
        expect(page.get_by_role("alert")).to_contain_text("stimmen nicht überein")
        login(page, "Eva Beispiel", USER[1], "Blauer-Himmel-2026")
        expect(page.get_by_role("heading", name="Guten Tag, Eva")).to_be_visible()
        page.screenshot(path=str(ART / "09-dashboard-voll.png"), full_page=True)
    _(page)

    @step("Social-Media-Accounts unter Daten: 7 Plattformen, Passwort-Tresor nur mit Login-Passwort, verschlüsselt gespeichert")
    def _(page):
        NEW_PW = "Blauer-Himmel-2026"
        page.locator(".sidebar").get_by_role("link", name="Social-Media-Accounts").click()
        expect(page.get_by_role("heading", name="Social-Media-Accounts", exact=True)).to_be_visible()
        for name in ("LinkedIn", "Instagram", "Facebook", "TikTok", "X", "Telegram", "WhatsApp"):
            expect(page.locator("tbody tr", has=page.get_by_text(name, exact=True)).first).to_contain_text("Noch nicht erfasst")
        # Beim Login geöffnet (Schlüssel nach dem Passwortwechsel mit dem neuen Passwort neu verschlüsselt)
        expect(page.locator(".alert", has_text="Passwort-Tresor geöffnet")).to_be_visible()
        page.get_by_role("button", name="Sperren").click()
        expect(page.locator(".alert", has_text="Passwort-Tresor gesperrt")).to_be_visible()
        page.get_by_label("Login-Passwort").fill(OWN_PW)  # altes Passwort
        page.get_by_role("button", name="Tresor öffnen").click()
        expect(page.get_by_role("alert")).to_contain_text("Das Passwort ist falsch")
        page.get_by_label("Login-Passwort").fill(NEW_PW)
        page.get_by_role("button", name="Tresor öffnen").click()
        expect(page.locator(".alert", has_text="Passwort-Tresor geöffnet")).to_be_visible()
        # Instagram erfassen
        page.get_by_role("button", name="Instagram erfassen").click()
        d = page.get_by_role("dialog")
        d.get_by_label("Name des Accounts").fill("Grundrechtsinitiative")
        d.get_by_label("Benutzername / Handle").fill("@grundrechte_test")
        d.get_by_label("Profil-Link").fill("https://www.instagram.com/grundrechte_test")
        d.get_by_label("Login", exact=True).fill("social@example.ch")
        d.get_by_label("Passwort", exact=True).fill("Insta-Test-Pass-91")
        d.get_by_label("Zwei-Faktor-Anmeldung").select_option("app")
        d.get_by_label("Wiederherstellungscodes").fill("1111-2222 3333-4444")
        d.get_by_role("button", name="Speichern").click()
        expect(page.locator(".toasts")).to_contain_text("Account erfasst")
        row = page.locator("tbody tr", has_text="@grundrechte_test")
        expect(row).to_contain_text("social@example.ch")
        expect(row).to_contain_text("Authenticator-App")
        expect(row).not_to_contain_text("Insta-Test-Pass-91")
        row.get_by_role("button", name="Passwort Grundrechtsinitiative anzeigen").click()
        expect(row).to_contain_text("Insta-Test-Pass-91")
        # In der Datenbank nur verschlüsselt
        raw = page.evaluate("""() => new Promise((ok, ko) => {
          const r = indexedDB.open('heimat-und-werte');
          r.onsuccess = () => {
            const tx = r.result.transaction(['socialAccounts', 'vaultMembers', 'vaultLocal', 'changelog'], 'readonly');
            const out = {};
            let n = 0;
            for (const s of ['socialAccounts', 'vaultMembers', 'vaultLocal', 'changelog']) {
              const q = tx.objectStore(s).getAll();
              q.onsuccess = () => { out[s] = q.result; if (++n === 4) { r.result.close(); ok(JSON.stringify(out)); } };
            }
          };
          r.onerror = () => ko(r.error);
        })""")
        for secret in ("Insta-Test-Pass-91", "1111-2222", NEW_PW, OWN_PW):
            assert secret not in raw, f"Klartext in der Datenbank: {secret}"
        data = json.loads(raw)
        acc = data["socialAccounts"][0]
        assert set(acc["password"]) == {"kid", "iv", "ct"} and set(acc["recovery"]) == {"kid", "iv", "ct"}, acc
        assert len(data["vaultMembers"]) == 1 and len(data["vaultMembers"][0]["keys"]) == 1
        # Gesperrt: kein Anzeigen, Passwort im Dialog nicht bearbeitbar; nach Neuladen wieder gesperrt
        page.get_by_role("button", name="Sperren").click()
        expect(row).to_contain_text("gesperrt")
        expect(row).not_to_contain_text("Insta-Test-Pass-91")
        page.reload()
        expect(page.locator(".alert", has_text="Passwort-Tresor gesperrt")).to_be_visible()
        row.get_by_role("button", name="Grundrechtsinitiative bearbeiten").click()
        expect(page.get_by_role("dialog").get_by_label("Passwort", exact=True)).to_be_disabled()
        page.get_by_role("dialog").get_by_role("button", name="Abbrechen").click()
        page.get_by_label("Login-Passwort").fill(NEW_PW)
        page.get_by_role("button", name="Tresor öffnen").click()
        expect(page.locator(".alert", has_text="Passwort-Tresor geöffnet")).to_be_visible()
        row.get_by_role("button", name="Passwort Grundrechtsinitiative anzeigen").click()
        expect(row).to_contain_text("Insta-Test-Pass-91")
        page.screenshot(path=str(ART / "social-media-accounts.png"), full_page=True)
    _(page)

    @step("Datensicherung erstellen und wiederherstellen")
    def _(page):
        page.goto(BASE + "/#/einstellungen?tab=sicherung")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Datensicherung jetzt erstellen").click()
        assert dl.value.suggested_filename.endswith(".json"), dl.value.suggested_filename
        z = tmp / "sicherung.json"
        dl.value.save_as(z)
        backup = json.loads(z.read_text())
        assert backup["format"] == "pr-assistent-sicherung" and backup["manifest"]["kind"] == "backup"
        assert any(f.get("_blob") for f in backup["data"]["files"]), "Bild fehlt in der Sicherung"
        # Datensatz löschen, dann Sicherung zurückspielen
        page.goto(BASE + "/#/kontakte")
        page.locator("tr", has_text="Carla Neu").click(button="right")
        page.get_by_role("menuitem", name="In den Papierkorb").click()
        expect(page.locator("table.data tbody tr")).to_have_count(2)
        page.goto(BASE + "/#/einstellungen?tab=sicherung")
        page.locator(".dropzone input[type=file]").set_input_files(str(z))
        dlg = page.get_by_role("dialog")
        expect(dlg).to_contain_text("Datensicherung von")
        dlg.get_by_role("button", name="Sicherung wiederherstellen").click()
        page.wait_for_load_state("load")
        page.wait_for_timeout(1200)
        page.goto(BASE + "/#/kontakte")
        expect(page.locator("table.data tbody tr")).to_have_count(3)
        carla = [json.loads(f.read_text()) for f in (kdrive_dir(tmp) / "Daten" / "contacts").glob("*.json")]
        assert any(c["name"] == "Carla Neu" and not c.get("deletedAt") for c in carla), "Wiederherstellung nicht auf dem kDrive"
        page.goto(BASE + "/#/einstellungen?tab=datenbank")
        expect(page.locator("table.data")).to_contain_text("Vor Wiederherstellung einer Datensicherung")
        page.goto(BASE + "/#/tournee")
        page.get_by_role("tab", name="Veranstaltungen (1)").click()
        expect(page.locator("table.data")).to_contain_text("Infoabend Bern")
        page.goto(BASE + "/#/initiative/initiativtext")
        expect(page.locator("article.prose")).to_contain_text("Gerichte prüfen")
    _(page)

    @step("Dunkler Modus und Tastaturbedienung")
    def _(page):
        page.goto(BASE + "/#/dashboard")
        page.get_by_role("button", name="Hell/Dunkel umschalten").click()
        assert page.evaluate("document.documentElement.dataset.theme") == "dark"
        page.wait_for_timeout(400)
        page.screenshot(path=str(ART / "04-dashboard-dunkel.png"), full_page=True)
        page.get_by_role("button", name="Hell/Dunkel umschalten").click()
        page.keyboard.press("Alt+7")
        expect(page.get_by_role("heading", name="Grundpositionen", exact=True)).to_be_visible()
        page.screenshot(path=str(ART / "05-artikel.png"))
        page.goto(BASE + "/#/dashboard")
        page.wait_for_timeout(500)
        page.screenshot(path=str(ART / "06-dashboard.png"), full_page=True)
    _(page)

    @step("Corporate Design: Schriften, Farben, keine Schatten; Tablet und Smartphone ohne Überlauf")
    def _(page):
        page.goto(BASE + "/#/dashboard")
        page.wait_for_timeout(300)
        st = page.evaluate("""() => { const h = getComputedStyle(document.querySelector('h1')), b = getComputedStyle(document.body), c = document.querySelector('.card');
            return { h1Font: h.fontFamily, h1Color: h.color, h1Weight: h.fontWeight, bodyFont: b.fontFamily, bodyColor: b.color, bg: b.backgroundColor,
                     cardShadow: c ? getComputedStyle(c).boxShadow : 'none', cardRadius: c ? getComputedStyle(c).borderRadius : '0px',
                     dmLoaded: document.fonts.check('400 16px "DM Sans"') }; }""")
        print("    Stil:", st)
        assert st["h1Color"] == "rgb(153, 153, 153)", st
        assert st["bodyColor"] == "rgb(56, 56, 56)" and st["bg"] == "rgb(255, 255, 255)", st
        assert st["h1Font"].startswith('"Unbounded CD"') and st["bodyFont"].startswith('"DM Sans"'), st
        assert st["cardShadow"] == "none" and st["cardRadius"] in ("2px", "0px"), st
        assert st["dmLoaded"], "DM Sans nicht geladen"
        for w, h, name in ((820, 1180, "tablet"), (390, 844, "smartphone")):
            page.set_viewport_size({"width": w, "height": h})
            for route in ("dashboard", "kontakte", "email?neu=1", "portal/karte", "portal/gemeinden"):
                page.goto(BASE + "/#/" + route)
                page.wait_for_timeout(400)
                over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                assert over <= 1, f"{name} {route}: {over}px seitlicher Überlauf"
            page.goto(BASE + "/#/dashboard")
            page.wait_for_timeout(300)
            page.screenshot(path=str(ART / f"11-{name}.png"), full_page=False)
        page.set_viewport_size({"width": 1440, "height": 900})
    _(page)


def run_portal_flow(page: Page, tmp: Path):
    print("Unterschriften-Portal")
    state: dict = {}

    @step("Portal: Bereich wechseln, Karte mit allen 2113 Gemeinden")
    def _(page):
        page.set_viewport_size({"width": 1440, "height": 900})
        page.goto(BASE + "/#/dashboard")
        sw = page.get_by_role("navigation", name="Bereich wechseln")
        expect(sw.get_by_role("link", name="Medien- und PR-Assistent")).to_have_attribute("aria-current", "page")
        sw.get_by_role("link", name="Unterschriften-Portal").click()
        expect(page.get_by_role("heading", name="Karte", exact=True)).to_be_visible()
        expect(sw.get_by_role("link", name="Unterschriften-Portal")).to_have_attribute("aria-current", "page")
        nav = page.get_by_role("navigation", name="Hauptnavigation")
        for label in ("Karte", "Gemeindeverantwortliche", "Gemeinden", "Eingang", "Auswertung", "Einstellungen"):
            expect(nav.get_by_role("link", name=re.compile(f"^{label}"))).to_be_visible()
        expect(nav.get_by_role("link", name="News-E-Mail")).to_have_count(0)
        expect(page.locator(".map-svg path.m-g")).to_have_count(2113)
        expect(page.locator(".map-svg path.m-kt")).to_have_count(26)
        page.screenshot(path=str(ART / "20-portal-karte.png"))
    _(page)

    @step("Portal: Gemeindeverantwortliche erfassen, Gemeinden zuordnen, Doppelte verhindern")
    def _(page):
        page.get_by_role("navigation", name="Hauptnavigation").get_by_role("link", name="Gemeindeverantwortliche").click()
        expect(page.get_by_role("heading", name="Noch keine Gemeindeverantwortlichen")).to_be_visible()
        for name, mail, gems in (("Hans Sammler", "hans@example.ch", ["Winterthur", "Wiesendangen"]), ("Maria Beispiel", "maria@example.ch", ["Zürich"])):
            page.get_by_role("button", name="Person erfassen").click()
            dlg = page.get_by_role("dialog")
            dlg.get_by_label("Name", exact=True).fill(name)
            dlg.get_by_label("E-Mail-Adresse").fill(mail)
            dlg.get_by_label("Telefon").fill("079 000 00 00")
            for g in gems:
                dlg.get_by_placeholder("Gemeinde suchen").fill(g)
                dlg.locator(".gp-list button", has_text=g).first.click()
            expect(dlg.locator(".gp-chip")).to_have_count(len(gems))
            dlg.get_by_role("button", name="Speichern").click()
            expect(dlg).to_have_count(0)
        # gleiche E-Mail-Adresse ein zweites Mal
        page.get_by_role("button", name="Person erfassen").click()
        dlg = page.get_by_role("dialog")
        dlg.get_by_label("Name", exact=True).fill("Doppelt")
        dlg.get_by_label("E-Mail-Adresse").fill("HANS@example.ch")
        dlg.get_by_role("button", name="Speichern").click()
        expect(dlg.get_by_role("alert")).to_contain_text("bereits bei einer anderen Person")
        dlg.get_by_role("button", name="Abbrechen").click()
        expect(page.locator("table.data tbody tr")).to_have_count(2)
        expect(page.locator("tr", has_text="Hans Sammler")).to_contain_text("Winterthur, Wiesendangen")
        # Daten liegen gemeinsam im kDrive
        assert len(list((kdrive_dir(tmp) / "Daten" / "gv").glob("*.json"))) == 2, "Gemeindeverantwortliche nicht im kDrive"
        page.screenshot(path=str(ART / "21-portal-verantwortliche.png"))
    _(page)

    @step("Portal: Zugang senden (ohne E-Mail-Konto → Code zum selbst Übermitteln), Code nur als Hash gespeichert")
    def _(page):
        # Versand schlägt fest fehl – unabhängig davon, ob die Testumgebung einen Mailserver erreicht
        page.route("**/api/mail", lambda route: route.fulfill(status=502, content_type="application/json", body=json.dumps({"error": "Verbindung zum Postausgangs-Server fehlgeschlagen."})))
        page.locator("tr", has_text="Hans Sammler").get_by_role("button", name="Zugang senden").click()
        page.get_by_role("dialog").get_by_role("button", name="Zugang senden").click()
        dlg = page.get_by_role("dialog", name="Zugang selbst übermitteln")
        expect(dlg).to_contain_text("konnte nicht gesendet werden")
        code = dlg.locator(".gv-code").inner_text().strip()
        assert re.fullmatch(r"[A-Z2-9]{4}-[A-Z2-9]{4}", code), code
        expect(dlg.locator("textarea")).to_contain_text("melden.html")
        state["code"] = code
        dlg.get_by_role("button", name="Schliessen").click()
        expect(page.locator("tr", has_text="Hans Sammler")).to_contain_text("seit")
        raw = "".join(f.read_text() for f in (kdrive_dir(tmp) / "Daten" / "gv").glob("*.json"))
        assert code not in raw and code.replace("-", "") not in raw, "Zugangscode im Klartext gespeichert!"
        assert '"codeHash"' in raw
        page.unroute("**/api/mail")
    _(page)

    @step("Portal: Gemeinde auf der Karte suchen, Stand von Hand erfassen, Farbe ändert sich")
    def _(page):
        page.get_by_role("navigation", name="Hauptnavigation").get_by_role("link", name="Karte").click()
        page.get_by_label("Gemeinde auf der Karte suchen").fill("Wiesendangen")
        page.locator(".map-search .gp-list button", has_text="Wiesendangen").click()
        side = page.get_by_role("complementary", name="Ausgewählte Gemeinde")
        expect(side.get_by_role("heading", name="Wiesendangen")).to_be_visible()
        expect(side).to_contain_text("Hans Sammler")
        side.get_by_label("Gesammelt").fill("30")
        side.get_by_label("Beglaubigt").fill("12")
        side.get_by_role("button", name="Stand speichern").click()
        expect(page.locator(".toasts")).to_contain_text("Stand für Wiesendangen gespeichert")
        expect(side.locator(".gd-total .value")).to_have_text("42")
        expect(page.locator(".map-svg path[data-b='298']")).to_have_class(re.compile("m-s2"))
        page.locator(".map-card .chip", has_text="Gemeindeverantwortliche").click()
        expect(page.locator(".map-svg path[data-b='298']")).to_have_class(re.compile("m-cov"))
        expect(page.locator(".map-svg path[data-b='351']")).to_have_class(re.compile("m-nocov"))
        page.locator(".map-card .chip", has_text="Total").click()
        page.screenshot(path=str(ART / "22-portal-karte-gemeinde.png"))
    _(page)

    @step("Melde-Seite: anmelden, Gemeinden und Zahlen erfassen, E-Mail-Text erzeugen")
    def _(page):
        page.goto(BASE + "/melden.html")
        expect(page.get_by_role("heading", name="Stand der Unterschriften melden")).to_be_visible()
        page.get_by_label("E-Mail-Adresse").fill("hans@example.ch")
        page.get_by_label("Zugangscode").fill("kurz")
        page.get_by_role("button", name="Weiter").click()
        expect(page.get_by_role("alert")).to_contain_text("8 Zeichen")
        page.get_by_label("Zugangscode").fill(state["code"].lower())
        page.get_by_role("button", name="Weiter").click()
        page.get_by_label("Name").fill("Hans Sammler")
        page.get_by_label("Telefon").fill("079 111 22 33")
        page.get_by_label("PLZ").fill("8400")
        page.get_by_label("Ort").fill("Winterthur")
        for g in ("Winterthur", "Wiesendangen"):
            page.get_by_placeholder("Gemeinde suchen").fill(g)
            page.locator(".gp-list button", has_text=g).first.click()
        page.get_by_label("Winterthur (ZH): gesammelt").fill("120")
        page.get_by_label("Winterthur (ZH): eingereicht").fill("40")
        page.get_by_label("Winterthur (ZH): beglaubigt").fill("20")
        page.get_by_label("Wiesendangen (ZH): gesammelt").fill("35")
        expect(page.locator(".melden-table tfoot")).to_contain_text("215")
        page.screenshot(path=str(ART / "23-melde-seite.png"), full_page=True)
        page.get_by_role("button", name="E-Mail-Text kopieren").click()
        text = page.get_by_label("Text der Meldung").input_value()
        assert "Winterthur (ZH): 120 / 40 / 20" in text and "BEGINN MELDUNG" in text, text
        assert state["code"] not in text.split("BEGINN")[0], "Code steht lesbar im Text"
        state["text"] = text
        # nichts wird auf einem Server gespeichert; nur der eigene Stand ohne Code im Browser
        saved = page.evaluate("localStorage.getItem('gr.melden.v1')")
        assert '"b":230' in saved and '"g":120' in saved, saved
        assert state["code"].replace("-", "") not in saved.upper().replace("-", ""), "Zugangscode im Browser gespeichert"
    _(page)

    @step("Eingang: Meldung aus dem E-Mail-Eingang übernehmen, fremde Meldung zur Prüfung")
    def _(page):
        mails = [{"messageId": "<m1@example.ch>", "receivedAt": "2026-12-22T09:00:00Z", "fromEmail": "hans@example.ch", "fromName": "Hans Sammler", "subject": "Unterschriften-Meldung – Hans Sammler", "body": state["text"], "archivedAs": "Unterschriften-Portal/Meldungen/2026-12-22_a.eml"}]
        page.route("**/api/sig/fetch", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"items": mails, "archived": len(mails)})))
        page.goto(BASE + "/#/portal/eingang")
        page.get_by_role("button", name="E-Mail-Eingang abrufen").click()
        expect(page.locator(".toasts")).to_contain_text("1 neue Meldung(en): 1 übernommen")
        expect(page.locator(".report").first).to_contain_text("übernommen")
        # zweimal abrufen: nichts doppelt
        page.get_by_role("button", name="E-Mail-Eingang abrufen").click()
        expect(page.locator(".toasts")).to_contain_text("Keine neuen Meldungen")
        # dieselbe Meldung von einer fremden Adresse → zu prüfen
        mails.append({**mails[0], "messageId": "<m2@example.ch>", "fromEmail": "fremd@example.ch", "receivedAt": "2026-12-22T09:30:00Z"})
        page.get_by_role("button", name="E-Mail-Eingang abrufen").click()
        expect(page.locator(".toasts")).to_contain_text("1 zu prüfen")
        card = page.locator(".report", has_text="zu prüfen")
        expect(card).to_contain_text("Absender fremd@example.ch passt nicht")
        page.screenshot(path=str(ART / "24-portal-eingang.png"))
        card.get_by_role("button", name="Ablehnen").click()
        expect(page.locator(".report", has_text="abgelehnt")).to_have_count(1)
        page.unroute("**/api/sig/fetch")
        # übernommene Werte: Karte und Person aktualisiert
        page.goto(BASE + "/#/portal/gemeinden")
        page.get_by_label("Gemeinden suchen").fill("Winterthur")
        row = page.locator("tr", has_text="Winterthur").first
        expect(row).to_contain_text("120")
        expect(row).to_contain_text("180")
        page.get_by_label("Gemeinden suchen").fill("Wiesendangen")
        expect(page.locator("tr", has_text="Wiesendangen").first).to_contain_text("35")
        page.goto(BASE + "/#/portal/verantwortliche")
        expect(page.locator("tr", has_text="Hans Sammler")).to_contain_text("079 111 22 33")
        expect(page.locator("tr", has_text="Hans Sammler")).to_contain_text("215")
    _(page)

    @step("Auswertung: Ziel und Sammelfrist, Kantone, Excel-Export")
    def _(page):
        page.goto(BASE + "/#/portal/auswertung")
        page.get_by_label("Ziel (Unterschriften)").fill("1000")
        page.get_by_label("Sammelfrist (Ende)").fill((today_ch() + timedelta(days=100)).isoformat())  # «heute» wie im Browser (Schweizer Zeit)
        page.get_by_role("button", name="Einstellungen speichern").click()
        expect(page.locator(".toasts")).to_contain_text("Einstellungen gespeichert")
        expect(page.locator(".kpi", has_text="Total")).to_contain_text(re.compile(r"22 % von 1.000"))
        expect(page.locator(".kpi", has_text="Sammelfrist")).to_contain_text("noch 100 Tage")
        expect(page.locator("tr", has_text="ZH").first).to_contain_text("215")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Excel exportieren").click()
        path = dl.value.path()
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            assert any("sheet3" in n for n in names), names
            strings = z.read("xl/sharedStrings.xml").decode() if "xl/sharedStrings.xml" in names else "".join(z.read(n).decode() for n in names if n.startswith("xl/worksheets/"))
            assert "Winterthur" in strings and "Hans Sammler" in strings
        page.screenshot(path=str(ART / "25-portal-auswertung.png"), full_page=True)
        page.goto(BASE + "/#/dashboard")

    _(page)


def run_real_sources(page: Page, tmp: Path):
    print("Echte Quelldateien (Kopie)")
    if not REAL_SRC.exists():
        print("  – übersprungen: keine Kopie des echten Quellenordners vorhanden (z. B. auf GitHub)")
        return

    @step("Echter Quellenordner: Word + PDF als Grundpositionen, Excel-Versandliste mit Blättern Politik und Medien")
    def _(page):
        # Kopie des echten Quellenordners ersetzt den Test-Quellenordner auf dem Test-kDrive
        q = kdrive_dir(tmp) / "Quellen"
        shutil.rmtree(q)
        shutil.copytree(REAL_SRC, q)
        (q / "Bilder").mkdir(exist_ok=True)
        page.goto(BASE + "/#/artikel")
        page.get_by_role("button", name="Aus Quellenordner aktualisieren").click()
        expect(page.locator(".toasts")).to_contain_text("2 neu", timeout=30000)
        expect(page.locator(".toasts")).to_contain_text("1 entfernt")
        rows = page.locator("table.data tbody tr")
        expect(rows).to_have_count(2)
        txt = page.locator("table.data").inner_text()
        print("    Grundpositionen:", txt.replace("\n", " | ")[:400])
        page.locator("table.data tbody tr").filter(has_text=".pdf").locator(".cell-main").click()
        body = page.get_by_role("dialog").inner_text()
        assert "1 von 7" not in body and "10:22" not in body, "PDF-Kopf-/Fusszeilen nicht entfernt"
        assert "190" in body, "Initiativtext (Art. 190) fehlt im PDF-Text"
        page.screenshot(path=str(ART / "08-echt-pdf.png"))
        page.keyboard.press("Escape")
        page.locator("table.data tbody tr").filter(has_text=".docx").locator(".cell-main").click()
        body = page.get_by_role("dialog").inner_text()
        assert "Grundrechte" in body
        page.keyboard.press("Escape")
        page.goto(BASE + "/#/kontakte")
        page.get_by_role("button", name="Aus Versandliste aktualisieren").click()
        expect(page.locator(".toasts")).to_contain_text("Kontaktliste_Schweiz_Politik_Medien.xlsx", timeout=30000)
        msg = page.locator(".toasts").inner_text()
        print("    Versandliste:", msg.replace("\n", " | ")[:400])
        info = page.get_by_text(__import__("re").compile(r"\d+ aus der Liste")).inner_text()
        n = int(info.split(" ")[0])
        print("    Kontakte aus der Liste:", n)
        assert n > 500, info
        page.screenshot(path=str(ART / "09-echt-kontakte.png"))
        page.goto(BASE + "/#/email?neu=1")
        page.get_by_role("button", name="+ Medien (alle)").click()
        sel = page.get_by_text(__import__("re").compile(r"\d+ Kontakte gewählt")).inner_text()
        print("    Medien (alle):", sel)
        page.get_by_role("button", name="Vorlage aus Grundpositionen (ohne KI)").click()
        val = page.locator("#ed-body").input_value()
        print("    Vorlage:", val[:300].replace("\n", " "))
        assert "http" not in val and "von 7" not in val, "Störtext in der Vorlage"
        page.screenshot(path=str(ART / "10-echt-email.png"), full_page=True)
    _(page)


def run_shared_flow(browser, page_a: Page, tmp: Path):
    print("Gemeinsame Daten: zwei Personen, ein kDrive")

    @step("kDrive: zweiter Computer sieht dieselben Daten, Änderungen kommen an, gleichzeitiges Bearbeiten, nur lesen ohne Verbindung")
    def _(page_a):
        page_a.goto(BASE + "/#/einstellungen?tab=sync")
        expect(page_a.locator(".kv")).to_contain_text("verbunden")
        expect(page_a.locator(".kv")).to_contain_text("PR_Assistent_Datenbank")
        page_a.screenshot(path=str(ART / "07-kdrive-einstellungen.png"), full_page=True)
        # Computer B = eigener Browser-Speicher, gleicher Helfer und gleiches kDrive
        ctx_b = browser.new_context(accept_downloads=True, locale="de-CH", timezone_id="Europe/Zurich", viewport={"width": 1280, "height": 860})
        b = ctx_b.new_page()
        login(b, "Eva Beispiel", USER[1], "Blauer-Himmel-2026")
        expect(b.get_by_role("heading", name="Guten Tag, Eva")).to_be_visible()
        b.goto(BASE + "/#/kontakte")
        expect(b.locator("table.data tbody tr")).to_have_count(3)  # ohne Import, direkt vom kDrive
        # B ändert Carla und legt Dora an
        b.locator("tr", has_text="Carla Neu").dblclick()
        b.get_by_role("dialog").get_by_label("Bemerkung").fill("Von Laptop")
        b.get_by_role("dialog").get_by_role("button", name="Speichern").click()
        expect(b.locator(".toasts")).to_contain_text("Kontakt gespeichert")
        b.get_by_role("button", name="Zusätzlicher Kontakt").click()
        dlg = b.get_by_role("dialog")
        dlg.get_by_label("Name").fill("Dora Laptop")
        dlg.get_by_label("E-Mail").fill("dora@example.ch")
        dlg.get_by_role("button", name="Speichern").click()
        expect(b.locator("table.data tbody tr")).to_have_count(4)
        # A hat Carla noch im alten Stand und ändert sie ebenfalls → Konflikt
        page_a.goto(BASE + "/#/kontakte")
        page_a.locator("tr", has_text="Carla Neu").dblclick()
        page_a.get_by_role("dialog").get_by_label("Bemerkung").fill("Vom Büro")
        page_a.get_by_role("dialog").get_by_role("button", name="Speichern").click()
        expect(page_a.locator(".toasts")).to_contain_text("inzwischen von jemand anderem geändert")
        page_a.keyboard.press("Escape")
        page_a.goto(BASE + "/#/einstellungen?tab=sync")
        expect(page_a.get_by_role("heading", name="Konflikte (1)")).to_be_visible()
        expect(page_a.locator(".diff")).to_contain_text("Vom Büro")
        expect(page_a.locator(".diff")).to_contain_text("Von Laptop")
        page_a.screenshot(path=str(ART / "07-kdrive-konflikt.png"), full_page=True)
        page_a.get_by_role("button", name="Meine Fassung speichern").click()
        expect(page_a.get_by_role("heading", name="Konflikte (1)")).to_have_count(0)
        # A sieht Dora (Änderung von B) nach dem Abgleich; B sieht die Fassung von A
        page_a.get_by_role("button", name="Jetzt abgleichen").click()
        page_a.goto(BASE + "/#/kontakte")
        expect(page_a.locator("table.data tbody tr")).to_have_count(4)
        b.goto(BASE + "/#/einstellungen?tab=sync")
        b.get_by_role("button", name="Jetzt abgleichen").click()
        b.goto(BASE + "/#/kontakte")
        b.get_by_role("button", name="Spalten").click()
        b.get_by_role("dialog").get_by_label("Bemerkung").check()
        b.get_by_role("button", name="Fertig").click()
        expect(b.locator("tr", has_text="Carla Neu")).to_contain_text("Vom Büro")
        on_disk = [json.loads(f.read_text()) for f in (kdrive_dir(tmp) / "Daten" / "contacts").glob("*.json")]
        assert any(c["name"] == "Dora Laptop" for c in on_disk) and any(c.get("notes") == "Vom Büro" for c in on_disk), "kDrive-Stand falsch"
        # Ordner nicht erreichbar (kDrive-App aus, Laufwerk fehlt) → nur lesen; Speichern wird abgelehnt; danach wieder verbunden
        (tmp / "kdrive").rename(tmp / "kdrive-weg")
        b.goto(BASE + "/#/einstellungen?tab=sync")
        b.get_by_role("button", name="Jetzt abgleichen").click()
        expect(b.locator(".alert", has_text="Nur lesen")).to_be_visible(timeout=40000)
        b.goto(BASE + "/#/kontakte")
        b.locator("tr", has_text="Dora Laptop").dblclick()
        b.get_by_role("dialog").get_by_label("Bemerkung").fill("Offline geändert")
        b.get_by_role("dialog").get_by_role("button", name="Speichern").click()
        expect(b.locator(".toasts")).to_contain_text("Nur lesen")
        b.keyboard.press("Escape")
        b.screenshot(path=str(ART / "07-kdrive-nur-lesen.png"), full_page=True)
        (tmp / "kdrive-weg").rename(tmp / "kdrive")
        b.locator(".alert", has_text="Nur lesen").get_by_role("button", name="Erneut versuchen").click()
        expect(b.locator(".alert", has_text="Nur lesen")).to_have_count(0, timeout=20000)
        assert not any(c.get("notes") == "Offline geändert" for c in (json.loads(f.read_text()) for f in (kdrive_dir(tmp) / "Daten" / "contacts").glob("*.json")))
        ctx_b.close()
    _(page_a)


if __name__ == "__main__":
    main()
