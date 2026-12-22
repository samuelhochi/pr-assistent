# Grundrechtsinitiative · Medien- und PR-Assistent 2.2

Desktop-Web-App für Entwürfe von **E-Mails, LinkedIn-Beiträgen, Leserbriefen und Kommentaren** auf Grundlage der **Grundpositionen** im Quellenordner.
Lokal, offline nutzbar, **ohne automatische KI-Funktionen** – Gestaltung im Stil von [grundrechtsinitiative.ch](https://grundrechtsinitiative.ch).

## Schnellstart

| Weg | Wofür | So geht's |
| --- | --- | --- |
| **Lokal mit Helfer** (empfohlen) | Alles inkl. E-Mail-Versand, LinkedIn, Mediensuche | `helper\Helfer starten.bat` doppelklicken → Browser öffnet http://127.0.0.1:8765 |
| **GitHub Pages** | Gleiche App aus dem Internet; Helfer muss trotzdem laufen | https://samuelhochi.github.io/pr-assistent/ (Helfer-Schlüssel auf der Anmeldeseite eintragen) |

### Erster Start und Anmeldung (ein Computer, ein Benutzer)

1. `helper\Helfer starten.bat` starten; der Browser öffnet http://127.0.0.1:8765.
2. Beim ersten Öffnen auf diesem Computer mit dem **Einrichtungszugang** anmelden: Name `Admin`, E-Mail `medien@grundrechtsinitiative.ch` und das gemeinsame Einrichtungspasswort (wird intern weitergegeben, steht nicht im Code).
3. Die App verlangt sofort ein **persönliches Konto**: eigener Name und eigenes Passwort; die E-Mail-Adresse `medien@grundrechtsinitiative.ch` ist für alle gleich. Passwort (mind. 12 Zeichen, Gross-/Kleinbuchstaben, Ziffer).
4. Ab jetzt meldet man sich auf diesem Computer nur noch mit dem persönlichen Konto an. Die Anmeldung als Admin ist hier nicht mehr möglich.
5. **kDrive-App** installieren (https://faq.infomaniak.com/2374), mit dem gemeinsamen Konto `medien@grundrechtsinitiative.ch` anmelden und den Ordner `PR_Assistent_Datenbank` synchronisieren (am besten «immer auf diesem Gerät behalten»).
6. **Mit kDrive verbinden** (einmal pro Computer): «Über die kDrive-App» wählen und auf «Mit kDrive verbinden» klicken. Der Helfer sucht den Ordner im kDrive-Ordner des Benutzers selbst; sonst den Pfad aus dem Explorer einfügen. Auf einem Computer mit bisherigen Daten fragt die App einmal, ob diese auf das kDrive übertragen werden sollen.

Alle Benutzer haben dieselben Rechte (keine Rollen). Name und Passwort ändern unter **Admin › Mein Konto**.

Passwort vergessen? Helfer beenden, `helper/users.json` löschen, Helfer neu starten und den Computer mit dem Einrichtungszugang neu einrichten – die Anwendungsdaten bleiben erhalten.

## Gemeinsame Daten auf dem kDrive

Alle Daten liegen im kDrive der Grundrechtsinitiative (Ordner der Organisation › Teilprojekte › PR:Marketing › PR_Assistent › **PR_Assistent_Datenbank**). Alle Personen sehen dieselben Daten.

```
PR_Assistent_Datenbank/
  Daten/<Bereich>/<id>.json      ein Eintrag pro Datei (Kontakte, Entwürfe, Medien, …)
  Daten/files/<id>.bin           Inhalt hochgeladener Dateien
  Quellen/Grundpositionen, Quellen/EMail_Versand_Liste, Quellen/Bilder
```

- **Standard: über die kDrive-App.** Die Desktop-App synchronisiert den Ordner auf jeden Computer; der lokale **Helfer** liest und schreibt ihn dort (Pfad in `helper/config.json`). Funktioniert mit jedem kSuite-Abo.
- **Alternative: WebDAV** (nur kSuite Pro/Enterprise) mit dem gemeinsamen Infomaniak-Konto (`https://<kDrive-ID>.connect.kdrive.infomaniak.com`). Das App-Passwort steht nur geschützt in `helper/config.json` (unter Windows mit DPAPI an das Windows-Konto gebunden).
- **Speichern** geht in den gemeinsamen Ordner. Änderungen der anderen erscheinen, sobald die kDrive-App sie synchronisiert hat – spätestens beim nächsten Abgleich (alle 30 Sekunden und beim Zurückkehren ins Fenster). Konfliktkopien der kDrive-App werden ignoriert.
- **Gleichzeitiges Bearbeiten:** Hat jemand denselben Eintrag inzwischen geändert, wird dessen Fassung übernommen; die eigene erscheint unter **Einstellungen › kDrive › Konflikte** zur Entscheidung.
- **Ohne Verbindung** (Ordner nicht erreichbar): nur lesen (letzter Stand). Speichern ist gesperrt, bis die Verbindung wieder steht.
- Jeder Computer behält eine Kopie zum schnellen Lesen (Browser-Datenbank, `helper/cache/`). Der eigene Login, der eigene Tresor-Schlüssel und das Änderungsprotokoll bleiben lokal.
- **Datensicherung:** Einstellungen › Datensicherung erstellt eine JSON-Datei mit allen Daten und Bildern auf dem eigenen Computer. Ein Austausch per ZIP-Datei gibt es nicht mehr.

WebDAV ist bei Infomaniak im kSuite Free und Standard nicht enthalten – deshalb ist der Weg über die kDrive-App der Standard.

## Unterschriften-Portal

Zweiter Bereich der App (oben neben dem Logo umschalten). Netzwerk von Gemeindeverantwortlichen auf einer interaktiven Karte aller 2113 Schweizer Gemeinden.

- **Karte** (`#/portal/karte`): Stand je Gemeinde (Gesammelt, Eingereicht, Beglaubigt – getrennt gezählt), Abdeckung durch Verantwortliche. Grenzen: generalisierte Gemeindegrenzen swisstopo/BFS, Stand 01.01.2026 (`public/data/ch-2026.json`, erzeugt mit `tools/gemeinden_data.py` aus dem npm-Paket swiss-maps 4.7.0, BSD-3-Clause).
- **Gemeindeverantwortliche**: Datenbank mit Kontaktdaten und zuständigen Gemeinden. «Zugang senden» schickt Link und persönlichen Code (nur als Hash gespeichert).
- **Melde-Seite** `melden.html` (öffentlich, z. B. https://samuelhochi.github.io/pr-assistent/melden.html): Die Person meldet ihren Stand; das E-Mail-Programm öffnet eine fertige Nachricht an medien@grundrechtsinitiative.ch. Kein Server.
- **Eingang**: «E-Mail-Eingang abrufen» liest die Meldungen (IMAP, Betreff «Unterschriften-Meldung»), legt die Originale im kDrive unter `PR_Assistent_Datenbank/Unterschriften-Portal/Meldungen` ab und übernimmt sie, wenn Absender und Code passen. Sonst «zu prüfen».
- **Auswertung**: Ziel, Sammelfrist, Kantone, Excel-Export.

## Quellenordner

Der Quellenordner liegt im kDrive unter `PR_Assistent_Datenbank/Quellen`. Den bisherigen lokalen Ordner kopiert **Einstellungen › kDrive › Lokalen Quellenordner auf das kDrive kopieren** einmal hinüber (vorhandene Dateien werden nie überschrieben). Die App liest ihn über den lokalen Helfer beim Anmelden, alle 10 Minuten und auf Knopfdruck.

| Unterordner | Inhalt | In der App |
| --- | --- | --- |
| `Grundpositionen` | Word (.docx), PDF, Text (.txt, .md) | **Daten › Grundpositionen** – Grundlage für E-Mail, LinkedIn, Leserbriefe, Kommentare. Geänderte Dateien werden neu eingelesen, entfernte archiviert. Bei PDF werden Kopf- und Fusszeilen, Seitenzahlen und Adressen entfernt. |
| `EMail_Versand_Liste` | Excel-Liste (.xlsx) mit Spalte «E-Mail» | **Daten › Kontakte** – jedes Tabellenblatt mit E-Mail-Spalte; Gruppe = «Blatt – Kategorie» (z. B. «Medien – Redaktion / Medium»). Im E-Mail-Editor: «+ Politik (alle)», «+ Medien (alle)», Suche. Adressen, die aus der Liste verschwinden, werden deaktiviert. |
| `Bilder` | JPG, PNG, WebP, GIF | **Bilddatenbank** und «Aus der Bilddatenbank wählen» bei LinkedIn. Neue Bilder werden dort gespeichert (nie überschrieben); «Entfernen» verschiebt nach `Bilder\_Papierkorb`. |

Kontakte und Grundpositionen aus dem Ordner sind in der App schreibgeschützt – Änderungen bitte in der Datei. Zusätzliche Kontakte nur für die App bleiben möglich.

## Corporate Design

Modern Swiss Design: Unbounded (Überschriften, 500–600, #999999), DM Sans (Text 400 #383838, Hervorhebung 700), Hintergrund #FFFFFF / #F5F5F5, Bedienelemente #292929, keine Schatten oder Verläufe. Die Farben stehen als Variablen am Anfang von `src/styles.css`.

Schriften: DM Sans liegt in `public/fonts` (SIL Open Font License). **Unbounded** (ebenfalls OFL, Google Fonts) bitte als `Unbounded-VariableFont_wght.ttf` in `public/fonts` und `dist/fonts` legen – oder unter Windows installieren. Ohne Unbounded erscheinen Überschriften in DM Sans.

## Hauptmenü

| Menü | Inhalt |
| --- | --- |
| Grundrechtsinitiative | Informationen von grundrechtsinitiative.ch (Aktualisieren mit Vorschau, manuell bearbeitbar) |
| Strategie | Argumentation · Antworten auf wichtige Fragen |
| Medienanfragen | Datenbank; automatische Erfassung aus dem E-Mail-Postfach, manuelle Erfassung, Fristen, Status |
| Initiative | Initiativtext |
| Schweizer Tournee | Kalender, Veranstaltungen, Veranstaltungspartner, Kalenderdatei (.ics) |
| Innovation | Innovatives Marketing: Ideen über ChatGPT (manuell), Bewertung, Kategorien |
| Bilddatenbank | Bilder aus `Quellenordner\Bilder` ansehen, hinzufügen, herunterladen, entfernen |
| Kommunikation | News-E-Mail (mit News-E-Mail-Planer), LinkedIn, Leserbriefe, Kommentare, Mediensuche |
| Daten | Grundpositionen (aus dem Quellenordner), Kontakte (aus der Excel-Versandliste), Social-Media-Accounts mit verschlüsseltem Passwort-Tresor, Statistik |
| Admin | Benutzer, Zugriffsrechte, Kontoverknüpfungen, Zugangsdaten, System |

## Funktionen

- **Vier Bereiche:** E-Mail (über medien@grundrechtsinitiative.ch an Kontakte, Testmail), LinkedIn (mit Bild), Leserbrief (E-Mail an Redaktion oder PDF-Brief), Kommentar (kopieren, als erledigt markieren).
- **Ohne KI:** Vorlagen aus Sätzen der Grundpositionen; halbautomatischer Weg über das eigene Chat-Konto (manuelles Kopieren/Einfügen, keine Automatik).
- **Zeichenlimits** in 100er-Schritten, Hervorhebungen `**fett**` und `[[Schlüsselsatz]]` (fett + blau), zählen nicht zum Limit.
- **Mediensuche** über Bing- und Google-News-Feeds, «Nicht relevant» je Menü, ein Leserbrief bzw. Kommentar pro Medienartikel.
- **Datenbank** (IndexedDB) mit UUIDs, Versionierung/Migrationen, Validierung, automatischem Speichern.
- **Passwortschutz und Benutzerverwaltung:** Anmeldung mit Name, E-Mail und Passwort; PBKDF2-Hashes; Sperre nach Fehlversuchen; Rollen (Administrator, Redaktion, Nur lesen) und Freigaben je Bereich; automatische Abmeldung nach 60 Minuten.
- **E-Mail-Signatur** mit Bildern und Logos, automatisch in E-Mails und Leserbriefen.
- **Änderungsprotokoll** mit vorher/nachher, Benutzer, Zeitpunkt, Bemerkung – wird nie gekürzt.
- **Gemeinsame Daten auf dem kDrive** für alle Personen, mit Konflikterkennung und «nur lesen» ohne Verbindung.
- **Datensicherung** (JSON inkl. Bilder), Wiederherstellung, Erinnerung, Wiederherstellungspunkte vor kritischen Vorgängen, Archiv, Papierkorb.
- **Import/Export:** JSON, CSV, Excel (XLSX), PDF, ZIP – einzeln, Auswahl, gesamt.
- **Dashboard** und **Statistik** (Kennzahlen, Balken, Linien, Kreis, Ring, Fortschritt, Vergleiche; Filter nach Zeitraum, Benutzer, Bereich, Status, Medienquelle; Export PDF/Excel).
- **Bedienung:** globale Suche (Strg+K), Filter, Sortierung, Mehrfachauswahl, Massenbearbeitung, Spaltenauswahl, Kontextmenüs, Tastenkürzel, Drag-and-drop, Rückgängig/Wiederholen.
- **Hell/Dunkel**, barrierearm (Tastatur, Fokus, ARIA, Kontraste), Schweizer Hochdeutsch, TT.MM.JJJJ, 24 Stunden.

## Lokaler Helfer

Browser dürfen keine E-Mails versenden und keine fremden Feeds lesen. Das erledigt `helper/server.py` (nur Python-Standardbibliothek, lauscht nur auf 127.0.0.1).

1. Python 3 installieren (python.org, «Add python.exe to PATH» ankreuzen).
2. `helper\Helfer starten.bat` starten. Beim ersten Start entsteht `helper/config.json` mit einem Helfer-Schlüssel.
3. Zugangsdaten bequem in der App unter **Admin › Zugangsdaten & Schnittstellen** eintragen (werden nur in `helper/config.json` gespeichert):
   - **E-Mail-Konto:** Adresse `medien@grundrechtsinitiative.ch` und Passwort des Postfachs. Server ergeben sich aus der Adresse (`mail.grundrechtsinitiative.ch`, Postausgang 465 SSL/TLS, Posteingang 993 SSL/TLS), wie in Thunderbird. Jede versandte E-Mail wird per IMAP in «Gesendet» abgelegt; Medienanfragen kommen aus dem Posteingang. Das Passwort steht nur geschützt (Windows: DPAPI) in `config.json`. Gmail geht weiterhin (App-Passwort, Server automatisch).
   - **LinkedIn:** Zugangstoken (`w_member_social`) und Personen-ID (`urn:li:person:…`).
   - **Facebook:** Seiten-ID und Seiten-Zugangstoken (Verbindungstest).
4. **Für GitHub Pages:** https://samuelhochi.github.io ist im Helfer bereits freigegeben. Auf der Anmeldeseite der Pages-Fassung unter «Verbindung zum lokalen Helfer» den Helfer-Schlüssel aus dem Helfer-Fenster eintragen. Wird die App vom Helfer selbst geöffnet (http://127.0.0.1:8765), geschieht das automatisch.

`config.json`, `users.json` und `sent_log.json` sind in `.gitignore` und dürfen **nie** ins Repository.

## Mehrere Computer

- Die Konten liegen in `helper/users.json` des jeweiligen Computers. Für denselben Zugang auf einem zweiten Computer den ganzen Programmordner **inklusive** `helper/users.json` und `helper/config.json` einmalig kopieren (USB-Stick, nicht per E-Mail).
- Die Anwendungsdaten kommen automatisch vom kDrive; alle verbinden sich mit dem gemeinsamen Infomaniak-Konto.

## Entwicklung

```bash
npm install
npm run build        # dist/ erzeugen
npm run dev          # Build bei Änderungen
npm test             # Unit-Tests (Node)
npm run test:e2e     # Browser-Tests (Python + Playwright), vorher build
npm run typecheck    # TypeScript
```

### Veröffentlichung auf GitHub Pages

1. Ordner mit **GitHub Desktop** als Repository veröffentlichen. `.gitignore` hält Quellenordner, Passwort-Dateien, `helper/config.json` und `helper/users.json` zurück.
2. Die Datei `.github/workflows/deploy.yml` muss im Repository liegen (Vorlage: `docs/github-deploy.yml`).
3. Im Repository: *Settings › Pages › Source: GitHub Actions*.
4. Jeder Push auf `main` testet, baut und veröffentlicht automatisch.

Vertraulich und nie im Repository: Kontaktliste und Dokumente im `Quellenordner`, das Einrichtungspasswort, Zugangsdaten (E-Mail-Konto, LinkedIn, Facebook) und Benutzerkonten. Weitere Computer erhalten den Quellenordner auf internem Weg.

## Technik

| Bereich | Umsetzung | Hinweis |
| --- | --- | --- |
| Oberfläche | React 19, TypeScript, Lucide-Icons (react-icons/lu) | |
| Build | esbuild (`build.mjs`), Code-Splitting | Statt Vite: schneller, eine Abhängigkeit weniger; Ergebnis identisch nutzbar |
| Styles | Eigenes CSS-Design-System (`src/styles.css`) mit CSS-Variablen | Statt Tailwind: keine Build-Kette nötig, Light/Dark über Variablen |
| Datenbank | IndexedDB, eigene schlanke Schicht (`src/lib/db.ts`) mit Schema-Versionen und Migrationen | Statt Dexie.js: in der Entwicklungsumgebung nicht installierbar; API bewusst ähnlich, Austausch möglich |
| ZIP / Excel / PDF | JSZip, eigene XLSX-Erzeugung, pdf-lib (wird erst bei Bedarf geladen) | |
| Offline | Service Worker cacht alle Programmdateien | |
| Cloud-Sync (später) | Architektur vorbereitet: UUIDs, Zeitstempel, Grabsteine, Drei-Wege-Abgleich (`src/lib/merge.ts`) | Supabase braucht Anmeldung und serverseitige Zugriffsregeln (Row Level Security) |

### Ordnerstruktur

```
src/lib/        Logik: Datenbank, Protokoll, Texte, Sync, Import/Export, PDF, Statistik
src/components/ Oberflächen-Bausteine (Tabelle, Dialoge, Diagramme, Suche)
src/pages/      Seiten (Übersicht, Bereiche, Editor, Statistik, Einstellungen …)
helper/         Lokaler Helfer (Python)
tests/          Unit-Tests (Node) und Browser-Tests (Playwright)
docs/           Analyse und Umsetzungsplan
```

## Sicherheit und Datenschutz

- Anwendungsdaten bleiben lokal im Browser. GitHub Pages liefert nur das Programm aus.
- Keine Schlüssel im Repository oder Frontend; Zugangsdaten nur in `helper/config.json`.
- Der Helfer akzeptiert nur 127.0.0.1/localhost (Schutz gegen DNS-Rebinding), freigegebene Herkünfte und einen geheimen Schlüssel.
- Die Anmeldung wird im lokalen Helfer geprüft (Versand, Postfach, Admin nur mit gültiger Sitzung). Die Anwendungsdaten selbst liegen im Browser dieses Computers: Wer Zugriff auf das Windows-Konto hat, könnte sie mit Entwicklerwerkzeugen lesen. Schützen Sie das Windows-Konto mit einem Passwort. Für gemeinsamen Online-Zugriff mehrerer Personen wäre ein zentraler Server nötig (z. B. Supabase) – aktuell bewusst nicht gewählt.
- Das gemeinsame Einrichtungspasswort steht nur als PBKDF2-Hash (310 000 Iterationen) in `helper/auth.py`, nie im Klartext. Es öffnet ausschliesslich die Einrichtung eines Computers, auf dem noch kein persönliches Konto besteht. Wer es kennt und Zugriff auf einen Computer mit laufendem Helfer hat, kann nach Löschen von `users.json` neu einrichten – das Windows-Konto deshalb mit Passwort schützen.
