# Änderungsprotokoll

Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach SemVer.

## [2.7.1] – 23.12.2026

### Behoben
- **«Der Helfer-Schlüssel stimmt nicht»** nach einer Neuinstallation des Helfers: Wird die App über http://127.0.0.1:8765 geöffnet, holt sie bei einem veralteten Schlüssel den aktuellen jetzt selbst und wiederholt die Anfrage. Bisher blieb der alte Schlüssel im Browser gespeichert, und die Anmeldung war auf diesem Weg nicht mehr möglich.
- Zugangs-E-Mail des Unterschriften-Portals: Knopf «Zur Melde-Seite» statt der ausgeschriebenen Adresse (Textfassung behält die Adresse).
- Browser-Tests unabhängig davon, ob die Testumgebung einen Mailserver erreicht.

## [2.7.0] – 22.12.2026

### Neu: Unterschriften-Portal
- **Bereichswechsel** oben neben dem Logo: «Medien- und PR-Assistent» und «Unterschriften-Portal», jeder Bereich mit eigenem Menü.
- **Karte** aller 2113 Gemeinden der Schweiz (generalisierte Grenzen swisstopo/BFS, Stand 01.01.2026, über das Paket swiss-maps 4.7.0, BSD-3-Clause). Färbung nach Total, Gesammelt, Eingereicht, Beglaubigt oder Abdeckung durch Gemeindeverantwortliche; Zoom, Verschieben, Suche, Kantonsgrenzen und Seen; Klick zeigt den Stand und die verantwortliche Person.
- **Gemeindeverantwortliche:** Datenbank mit Name, E-Mail, Telefon, Adresse und zuständigen Gemeinden (Mehrfachauswahl mit Suche nach Name, Kanton oder BFS-Nummer).
- **Drei Stadien** je Gemeinde, getrennt gezählt: Gesammelt, Eingereicht, Beglaubigt.
- **Zugang für Gemeindeverantwortliche:** «Zugang senden» schickt den Link zur öffentlichen Melde-Seite (`melden.html`) und einen persönlichen Zugangscode (gespeichert nur als SHA-256-Hash mit Salz). Ohne E-Mail-Konto wird der Code einmalig zum selbst Übermitteln angezeigt.
- **Melde-Seite:** Angaben, Gemeinden und Stand je Gemeinde erfassen; «Meldung senden» öffnet das E-Mail-Programm mit einer fertigen Nachricht an medien@grundrechtsinitiative.ch (lesbare Übersicht und maschinenlesbarer Teil). Kein Server, keine Speicherung ausser dem eigenen Stand (ohne Code) im Browser.
- **Eingang:** «E-Mail-Eingang abrufen» liest Meldungen per IMAP, legt die Originale im kDrive unter `Unterschriften-Portal/Meldungen` ab und übernimmt sie automatisch, wenn Absender und Zugangscode passen und keine Gemeinde einer anderen Person gehört; sonst «zu prüfen» mit Begründung (von Hand übernehmen oder ablehnen). Jede Meldung wird nur einmal übernommen, ältere überschreiben keine neueren.
- **Gemeinden:** Tabelle aller Gemeinden mit Filter nach Kanton und Abdeckung.
- **Auswertung:** Ziel, Sammelfrist, nötige Unterschriften pro Tag, Stand nach Kantonen, Excel-Export (Gemeinden, Kantone, Verantwortliche).
- Daten gemeinsam im kDrive (neue Bereiche `gv`, `signatures`, `sigReports`, `portalSettings`), in der Datensicherung enthalten; Datenbankschema 5.

## [2.6.0] – 22.12.2026

### Geändert
- **Versand über medien@grundrechtsinitiative.ch:** News-E-Mails und Leserbriefe gehen über das eigene Postfach statt über Gmail (SMTP mail.grundrechtsinitiative.ch:465, SSL/TLS). Server werden aus der Adresse gebildet und lassen sich unter Admin › Zugangsdaten anpassen (auch Port 587/STARTTLS). Gmail bleibt möglich.
- **Kopie in «Gesendet»:** Jede versandte E-Mail wird per IMAP (993) im Ordner «Gesendet» abgelegt und ist so auch in Thunderbird sichtbar; bei Rundmails eine Kopie mit allen Empfängern als Bcc. Abschaltbar.
- Medienanfragen werden aus dem Posteingang desselben Postfachs gelesen.
- Das Postfach-Passwort wird nur noch geschützt gespeichert (Windows: DPAPI), nicht mehr im Klartext.
- Der Verbindungstest meldet Postausgang, Posteingang und den gefundenen Ordner «Gesendet».
- Das gemeinsame kDrive-Konto heisst jetzt medien@grundrechtsinitiative.ch (vorher info@autokratie.ch).

## [2.5.1] – 22.12.2026

### Geändert
- **Gemeinsame Login-Adresse:** Alle melden sich mit medien@grundrechtsinitiative.ch an; Name und Passwort bleiben persönlich. Auch der Einrichtungszugang verwendet diese Adresse (Name «Admin», Einrichtungspasswort). Bestehende Konten werden bei der nächsten Anmeldung umgestellt (die bisherige Adresse gilt ein letztes Mal).
- **kDrive ohne WebDAV (Standard):** Der Helfer arbeitet mit dem Ordner «PR_Assistent_Datenbank», den die kDrive-Desktop-App auf jedem Computer synchronisiert (gemeinsames Konto info@autokratie.ch). Grund: WebDAV ist in kSuite Standard nicht enthalten (alle Anfragen wurden mit 403 abgelehnt). Der Helfer findet den Ordner im kDrive-Ordner des Benutzers selbst; Konfliktkopien und temporäre Dateien der kDrive-App werden ignoriert. Ist der Ordner nicht erreichbar, gilt «nur lesen».
- WebDAV bleibt als Alternative für kSuite Pro wählbar (Formular vorausgefüllt mit info@autokratie.ch); bei einem Fehler schreibt der Helfer eine Diagnose nach `helper/cache/kdrive-diagnose.txt` (ohne Zugangsdaten).
- Der Helfer findet den Ordner «PR_Assistent_Datenbank» auch tief verschachtelt (Ordner der Organisation › Teilprojekte › PR:Marketing › PR_Assistent; per WebDAV «Common documents») und nennt bei einem Fehler die Ordner, die das Konto sieht.

## [2.5.0] – 22.12.2026

### Geändert
- **Gemeinsame Daten auf dem kDrive (Infomaniak):** Alle Daten liegen im Ordner «PR_Assistent_Datenbank» (Ordner der Organisation › PR_Assistent). Alle Personen sehen dieselben Daten; es gibt keinen Austausch per ZIP-Datei mehr.
- Jede Person verbindet sich einmal mit dem eigenen Infomaniak-Konto (App-Passwort). Der Helfer greift per WebDAV zu, findet den Ordner selbst und speichert das App-Passwort nur geschützt (Windows: DPAPI).
- Eine Datei pro Eintrag (`Daten/<Bereich>/<id>.json`, Dateiinhalte als `.bin`). Speichern geht direkt auf das kDrive; gleichzeitige Änderungen werden über ETags erkannt und als Konflikt zur Entscheidung angeboten.
- Abgleich beim Start, alle 30 Sekunden, beim Zurückkehren ins Fenster und auf Knopfdruck. Ohne Verbindung: nur lesen.
- **Quellenordner** (Grundpositionen, E-Mail-Versandliste, Bilder) ebenfalls auf dem kDrive (`Quellen/…`); einmaliges Kopieren des bisherigen lokalen Ordners in den Einstellungen.
- Erste Verbindung eines Computers: Angebot, bisherige lokale Einträge auf das kDrive zu übertragen oder (nach automatischer Sicherung) zu verwerfen.
- **Datensicherung als JSON-Datei** (mit Bildern); ältere ZIP-Sicherungen lassen sich weiterhin einlesen. Wiederherstellen schreibt die Einträge der Sicherung auf das kDrive.
- Einstellungen: «Synchronisation» ersetzt durch «kDrive (gemeinsame Daten)» mit Status, Abgleich, Quellenordner kopieren, Verbindung trennen und Konflikten.

## [2.4.0] – 16.12.2026

### Hinzugefügt
- **Social-Media-Accounts** (neuer Menüpunkt unter «Daten»): LinkedIn, Instagram, Facebook, TikTok, X, Telegram und WhatsApp mit Name, Handle, Profil-Link, Login, Passwort, Zwei-Faktor-Anmeldung, Wiederherstellungscodes und -kontakt, Verantwortlich, Status und Notizen; mehrere Accounts je Plattform möglich.
- **Passwort-Tresor:** Passwörter und Wiederherstellungscodes werden im Browser mit AES-256-GCM verschlüsselt und nur verschlüsselt gespeichert, gesichert und synchronisiert. Öffnen nur mit dem eigenen Login-Passwort (beim Login automatisch; sonst Prüfung über den Helfer mit Sperre nach 5 Fehlversuchen). Der eigene Schlüssel bleibt verschlüsselt auf dem eigenen Computer (PBKDF2-SHA-256, 600 000 Runden) und wird bei einem Passwortwechsel neu verschlüsselt. Zugriff für weitere Personen per «Freigeben» (ECDH P-256), Entziehen möglich. Automatische Sperre nach 15 Minuten und beim Abmelden; angezeigte Passwörter werden nach 30 Sekunden wieder verborgen, die Zwischenablage nach 30 Sekunden geleert.
- Helfer: Endpunkt zur Prüfung des Login-Passworts (`/api/verify-password`).

## [2.3.0] – 16.12.2026

### Geändert
- **Mediensuche: «Suche in der Schweiz».** Übernommen werden nur noch Artikel aus 68 Schweizer Zeitungen und Newsportalen, die Leserbriefe veröffentlichen oder Kommentare zulassen (Liste in der App unter «Medien anzeigen»). Erkennung über die Adresse, die Quellen-Adresse von Google News oder den Quellennamen. Der Helfer liefert dafür bis zu 150 Treffer je Suchbegriff und die Quellen-Adresse.
- **Bisherige Suchergebnisse gelöscht:** Beim ersten Start der neuen Version werden auf jedem Computer einmalig alle früheren Treffer der Mediensuche (Bing/Google) endgültig gelöscht – mit Wiederherstellungspunkt; die Synchronisation bringt sie nicht zurück. Manuell erfasste und importierte Artikel bleiben.

### Hinzugefügt
- **News-E-Mail-Planer** direkt auf der Seite «News-E-Mail» (kein Untermenü), oberhalb der Entwürfe: Tabelle der geplanten Versände mit Versanddatum und Uhrzeit, Themenschwerpunkt, Grundpositionen, Zielgruppe (mit Anzahl aktiver Adressen), Anlass (optional mit Tournee-Termin), Verantwortlich, Entwurf bis (Standard 2 Tage vorher), Status (Idee, Geplant, In Arbeit, Bereit, Versendet, Verschoben, Abgesagt), Entwurf und Notizen.
- «Erstellen» legt den E-Mail-Entwurf mit Thema, Grundpositionen und Empfängern an; Status «Bereit» und «Versendet» (mit Datum und Anzahl Empfänger) werden automatisch aus dem Entwurf übernommen.
- «Rhythmus anlegen»: Versände wöchentlich, alle 2 Wochen oder monatlich bis zu einem Enddatum.
- Erinnerungen in der Tabelle (Versanddatum verpasst, Entwurfsfrist abgelaufen, noch kein Entwurf) und Kachel «Nächste News-E-Mail» in der Übersicht. Der Planer versendet nie selbst.
- Filter nach Status, Monat und Verantwortlichen; Export als Excel und Kalenderdatei (.ics, Zeitzone Zürich); Daten im Papierkorb, Änderungsverlauf, Datensicherung und Synchronisation enthalten.

## [2.2.0] – 30.11.2026

### Geändert
- **Bildgenerator** heisst jetzt **Bilddatenbank** und ist eine reine Bilddatenbank (Ordner «Bilder»: ansehen, hinzufügen, herunterladen, entfernen). «Bild erstellen», «Referenzbilder» und «Designrichtlinie» sind entfernt.
- **Strategie** ist eine einzige Seite: Argumentation und Antworten auf wichtige Fragen stehen untereinander, mit Sprungknöpfen; im Menü steht nur noch «Strategie». Frühere Adressen führen auf die passende Stelle.
- **Anmeldung neu: ein Computer, ein Benutzer.** Beim ersten Öffnen meldet man sich mit dem gemeinsamen Einrichtungszugang an (Admin, info@grundrechtsinitiative.ch, Einrichtungspasswort – nur als Hash im Helfer) und legt sofort ein persönliches Konto an (Name, E-Mail, eigenes Passwort). Danach ist die Anmeldung als Admin auf diesem Computer gesperrt. Alle Benutzer haben dieselben Rechte; Rollen, Bereichsfreigaben und die Benutzerverwaltung entfallen. Neu: Admin › Mein Konto. Der Helfer fragt beim Start nicht mehr nach einem Startpasswort. Bestehende Konten in `users.json` werden durch die Einrichtung ersetzt.
- **Corporate Design** (Modern Swiss Design): Überschriften Unbounded 500–600 in #999999 mit reduziertem Buchstabenabstand, Fliesstext DM Sans 400 in #383838, Hervorhebungen DM Sans 700; Hintergrund #FFFFFF, Navigation auf #F5F5F5, Bedienelemente #292929; keine Schatten, Verläufe oder Einblend-Animationen, Ecken max. 2 px; grosszügige Abstände, breite linksbündige Inhaltsbereiche; Kopfzeile für Tablet und Smartphone angepasst. DM Sans ist eingebunden (OFL); Unbounded wird verwendet, sobald installiert oder als `fonts/Unbounded-VariableFont_wght.ttf` vorhanden – sonst DM Sans.
- Menü Kommunikation: «E-Mail» heisst **News-E-Mail**.
- Name: **Medien- und PR-Assistent** (statt «Heimat und Werte Assistent»), mit dem Logo der Grundrechtsinitiative in Kopfzeile und Anmeldung (im dunklen Modus hell dargestellt).
- «Initiativtext» erscheint nur noch unter **Initiative** (bei Strategie entfernt); «Initiative» und «Innovation» öffnen ihre Seite direkt, ohne Untermenü.
- «Meine Artikel» heisst **Grundpositionen**; Quelle ist der Ordner `Quellenordner\Grundpositionen` (Word, PDF, Text). Alle Vorlagen und Chat-Aufträge der Kommunikation beruhen darauf.
- **Kontakte** kommen aus der Excel-Liste in `Quellenordner\E-Mail-Versand-Liste` (alle Blätter mit E-Mail-Spalte, Gruppen je Blatt und Kategorie). Manueller Import entfällt; zusätzliche App-Kontakte bleiben möglich.
- **Bilddatenbank** = Ordner `Quellenordner\Bilder`; Speichern ohne Überschreiben, Entfernen in `_Papierkorb`.
- Vorlagen ohne Überschriften, Nummern-Präfixe, Adressen und Quellenangaben.

### Hinzugefügt
- Helfer: Quellenordner-Schnittstelle (`/api/sources`, Datei lesen, Bild speichern/entfernen), Pfad unter Admin › Zugangsdaten › Quellenordner.
- E-Mail-Editor: Empfängersuche, «+ Politik (alle)» / «+ Medien (alle)», Treffer gesamthaft hinzufügen oder entfernen.
- LinkedIn: «Aus der Bilddatenbank wählen».
- Automatischer Abgleich beim Anmelden und alle 10 Minuten.

### Behoben
- Unterordner im Quellenordner werden unabhängig von der Schreibweise erkannt (z. B. `EMail_Versand_Liste` oder `E-Mail-Versand-Liste`); Standardname neu `EMail_Versand_Liste`.
- Fassung auf GitHub Pages: Helfer-Schlüssel lässt sich jetzt direkt auf der Anmeldeseite eintragen («Verbindung zum lokalen Helfer»); https://samuelhochi.github.io ist im Helfer standardmässig freigegeben.
- Admin › Zugangsdaten: Felder ohne Gruppe wurden falsch gespeichert.

## [2.1.0] – 30.11.2026

Erweiterung zur «Web-Applikation Grundrechtsinitiative» (Anforderungsliste vom 30.11.2026).

### Hinzugefügt
- **Passwortschutz:** Anmeldung nur mit Name, E-Mail-Adresse und Passwort (alle drei müssen übereinstimmen). Prüfung im lokalen Helfer; Passwörter nur als PBKDF2-Hash; Sperre nach 5 Fehlversuchen; automatische Abmeldung nach 60 Minuten Inaktivität.
- **Master-Administrator** (Admin, info@grundrechtsinitiative.ch): Startpasswort wird beim ersten Start des Helfers eingegeben (nie im Quellcode) und muss bei der ersten Anmeldung durch ein eigenes ersetzt werden.
- **Admin:** Benutzer erfassen (Passwort wird automatisch erzeugt und einmalig angezeigt), bearbeiten, sperren, löschen, Passwort zurücksetzen, Zugriff je Bereich; Kontoverknüpfungen (E-Mail, LinkedIn, Facebook, ChatGPT/OpenAI) mit Verbindungstest; Zugangsdaten und Schnittstellen (nur im Helfer gespeichert); Systemeinstellungen.
- **E-Mail-Signatur** mit Formatierung, Links, Bildern und Logos; wird an E-Mails und Leserbriefe angefügt (Bilder eingebettet).
- **Grundrechtsinitiative:** Informationen von grundrechtsinitiative.ch übernehmen (mit Vorschau) oder manuell pflegen.
- **Strategie:** Argumentation, Initiativtext, Antworten auf wichtige Fragen (Kategorien, Reihenfolge per Ziehen).
- **Initiative › Initiativtext:** gemeinsamer Datenbestand mit «Strategie › Initiativtext».
- **Medienanfragen:** eigene Datenbank; automatische Erfassung aus dem E-Mail-Postfach (IMAP, alle 15 Minuten, Stichwörter einstellbar); manuelle Erfassung, Fristen, Status, Zuständigkeit, Export.
- **Schweizer Tournee:** Veranstaltungen mit Kalender, Liste und Kalenderdatei (.ics); Veranstaltungspartner als eigene, zuordenbare Datensätze.
- **Innovation › Innovatives Marketing:** Ideen über das eigene ChatGPT-Konto entwickeln (manueller Weg), automatisch zerlegen, speichern, bewerten (Weiterverfolgen/Verwerfen, Sterne), kategorisieren.
- **Bildgenerator:** verbindliche Designrichtlinie, Referenzbilder-Datenbank, Bildauftrag für ChatGPT, Bilddatenbank mit Galerie, Vorschau, Download, Löschen.
- Datenbank-Schema 2 mit Migration (bestehende Daten bleiben erhalten); Synchronisation, Sicherung, Suche und Dashboard umfassen alle neuen Bereiche.

### Geändert
- Benutzerwechsel ohne Passwort ersetzt durch Anmeldung/Abmeldung; Profil und Signatur unter Einstellungen › Profil.
- Synchronisation: Profile derselben Person auf zwei Computern führen nicht mehr zu Konflikten (neuere Fassung gewinnt).

### Bewusst nicht umgesetzt (Entscheid 30.11.2026)
- Keine OpenAI-API-Anbindung: Marketingideen und Bilder entstehen manuell über das eigene ChatGPT-Konto.
- Kein zentraler Server: Anmeldung und Zugangsdaten im lokalen Helfer; die Anwendungsdaten liegen lokal je Computer und werden per Synchronisation abgeglichen.

## [2.0.0] – 30.11.2026

Neuaufbau als Desktop-Web-App gemäss Master-Prompt. Fachliche Abläufe der Version 1 (lokaler Server 127.0.0.1:8765) bleiben erhalten.

### Hinzugefügt
- Oberfläche im Stil von grundrechtsinitiative.ch mit Hell- und Dunkelmodus, Seitenleiste, Befehlspalette (Strg+K), Tastenkürzeln.
- Lokale Datenbank (IndexedDB) mit UUIDs, Schema-Versionierung, Migrationen, Validierung und automatischem Speichern.
- Benutzerverwaltung mit Rollen (Administrator, Redaktion, Nur lesen), Profilbild, Benutzerwechsel und eigenen Einstellungen.
- Änderungsprotokoll (vorher/nachher, Benutzer, Zeitpunkt, Bemerkung) mit Filter, Detailansicht und CSV-Export.
- Synchronisation zwischen Computern über ZIP-Dateien: Drei-Wege-Abgleich, Duplikat- und Konflikterkennung, Konfliktlösung, Löschungen, Historie.
- Datensicherung und Wiederherstellung (ZIP inkl. Bilder), Erinnerung, Wiederherstellungspunkte, Archiv, Papierkorb.
- Import (JSON, CSV, XLSX) mit Prüfung und Vorschau; Export (JSON, CSV, XLSX, PDF, ZIP) einzeln, Auswahl, gesamt.
- Dashboard mit Kennzahlen, Aktivitäten, offenen Vorgängen, Fortschritt, Synchronisations- und Sicherungsstatus.
- Statistik mit Kennzahlen, Balken-, Linien-, Kreis- und Ringdiagrammen, Vergleichen, Filtern; Export als PDF und Excel.
- Tabellen mit Suche, Sortierung, Mehrfachauswahl, Massenbearbeitung, Spaltenauswahl und Kontextmenü; Rückgängig/Wiederholen.
- Offline-Betrieb (Service Worker), GitHub-Actions-Workflow für Tests und GitHub Pages.
- Lokaler Helfer (Python, ohne Zusatzpakete) für Gmail, LinkedIn und Nachrichten-Feeds; Schutz vor Doppelversand.
- Unit-Tests (22) und Browser-Tests (18 Abläufe).

### Geändert
- Medienartikel, Entwürfe, Kontakte und Artikel sind eigenständige, verknüpfte Datensätze.
- Kommentar-Menü und Leserbrief-Menü führen den Bearbeitungsstand («Nicht relevant», «Erledigt») getrennt.
- LinkedIn: Fett wird als Unicode-Fettschrift umgesetzt (LinkedIn kennt keine Formatierung).

### Entfernt (auf Wunsch)
- Automatische KI-Anbieter (Claude, Gemini, Ollama/KI-Rechner) und «Suche mit KI».
- Beibehalten: Vorlagen «Ohne KI» und der manuelle Chat-Konto-Weg (Kopieren/Einfügen).
