# Änderungsprotokoll

Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach SemVer.

## [2.2.0] – 30.11.2026

### Geändert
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
