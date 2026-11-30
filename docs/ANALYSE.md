# Analyse und Umsetzungsplan

Stand 30.11.2026. Grundlage: Programm-Übersicht «Heimat und Werte Assistent» (Version 1) und Master-Prompt.

## 1. Ausgangslage (Version 1)

Lokales Programm auf 127.0.0.1:8765 mit lokaler Datenbank. Vier Bereiche (E-Mail, LinkedIn, Leserbrief, Kommentar), Zeichenlimits in 100er-Schritten, Hervorhebungen fett/blau, Vorschau vor jedem Versand, Gmail-Versand, LinkedIn-Veröffentlichung, Feeds von Bing und Google, «Nicht relevant» je Menü, ein Leserbrief/Kommentar pro Medienartikel, KI-Anbieter (Claude, Gemini, Ollama), Chat-Weg, «Ohne KI».

**Hinweis:** Der Quellcode von Version 1 lag für diese Überarbeitung nicht vor (Ordnerzugriff nicht erteilt; neuer Projektordner leer). Version 2 wurde daher anhand der Programm-Übersicht nachgebaut. Bestehende Daten aus Version 1 können über JSON/CSV/XLSX importiert werden; ein direkter Datenbankimport erfordert den alten Code bzw. das Datenformat.

## 2. Abgleich mit dem Master-Prompt

| Anforderung | Version 1 | Version 2 |
| --- | --- | --- |
| GitHub, Pages, Actions | – | Workflow vorhanden, Repository noch anzulegen |
| React/TypeScript | – | ja (Build mit esbuild statt Vite) |
| Tailwind | – | eigenes CSS-Design-System (siehe README) |
| IndexedDB/Dexie | lokale DB | IndexedDB mit eigener Schicht (Dexie nicht installierbar) |
| UUID, Validierung, Migration | teilweise | ja |
| Benutzerverwaltung, Rollen | – | ja (lokal, ohne Zugriffsschutz) |
| Änderungsprotokoll | – | ja |
| Synchronisation per ZIP | – | ja, mit Konflikten und Duplikaten |
| Sicherung, Archiv, Papierkorb | – | ja |
| Import/Export JSON, CSV, XLSX, PDF, ZIP | PDF-Brief | ja |
| Dashboard, Statistik | – | ja |
| Suche, Filter, Massenbearbeitung, Kontextmenü, Tastenkürzel, Undo | – | ja |
| Hell/Dunkel, WCAG 2.2 AA | – | umgesetzt (manuell geprüft, kein Audit-Werkzeug) |
| Schweizer Formate | ja | ja |
| Automatisierte Tests | 71 Tests | 22 Unit + 18 Browser-Abläufe |
| KI-Funktionen | ja | entfernt (Wunsch), manueller Chat-Weg bleibt |

## 3. Architekturentscheid: Hybrid

GitHub Pages kann aus Sicherheitsgründen weder Gmail noch LinkedIn direkt ansprechen. Deshalb:

- **App** (statisch, offline): Oberfläche, Datenbank, Sicherung, Synchronisation, Statistik.
- **Lokaler Helfer** (Python): Versand, Veröffentlichung, Feeds; Zugangsdaten nur dort. Er kann die App wie bisher auf 127.0.0.1:8765 bereitstellen.

## 4. Datenmodell

`users`, `articles`, `contacts`, `media`, `drafts`, `files` (synchronisiert) sowie `changelog`, `settings`, `syncHistory`, `conflicts`, `restorePoints`. Gemeinsame Felder: `id` (UUID), `createdAt`, `updatedAt`, `createdBy`, `updatedBy`, `deletedAt` (Papierkorb), `archivedAt`, `purgedAt` (Grabstein). Verknüpfungen: Entwurf → Artikel (`articleIds`), Medienartikel (`mediaId`), Kontakte (`recipientIds`), Bild (`imageFileId`).

## 5. Offene Punkte

- Gmail- und LinkedIn-Versand sowie die Bing/Google-Feeds sind im Code umgesetzt, aber **nicht an den echten Diensten getestet** (keine Zugangsdaten, kein Netzzugang in der Entwicklungsumgebung).
- GitHub-Repository und Pages-Veröffentlichung: noch nicht erfolgt.
- Typprüfung mit den echten React-Typen läuft erst in GitHub Actions (lokal mit vereinfachten Typen geprüft).
- Supabase-Synchronisation: nur vorbereitet, nicht eingerichtet.

## 6. Anforderungsliste «Web-Applikation Grundrechtsinitiative» (Version 2.1)

| Anforderung | Umsetzung |
| --- | --- |
| Passwortschutz, Anmeldung mit Name + E-Mail + Passwort | Login-Seite; Prüfung im Helfer (`helper/auth.py`), alle drei Angaben müssen passen |
| Automatisch erzeugte Passwörter, Bearbeiten, Sperren, Löschen, Zurücksetzen | Admin › Benutzerverwaltung |
| Master-Administrator, Masterpasswort nicht im Code, Hashes | Startpasswort wird beim ersten Start eingegeben, PBKDF2-SHA256, Wechselzwang |
| E-Mail-Signatur mit Bildern/Logos | Einstellungen › Profil; automatisch in E-Mails (CID-Einbettung) |
| Grundrechtsinitiative (Info, aktualisierbar) | Übernahme von grundrechtsinitiative.ch mit Vorschau; manuell bearbeitbar |
| Strategie: Argumentation, Initiativtext, FAQ | zentrale Texte (`documents`) und `faqs` |
| Medienanfragen inkl. automatischer Erfassung aus E-Mail | `mediaRequests`; IMAP-Abruf alle 15 Min. über den Helfer |
| Initiative › Initiativtext, gemeinsamer Datenbestand | gleicher Datensatz `documents/initiativtext` |
| Schweizer Tournee: Kalender, Events, Partner | `events`, `partners`; Kalender, Liste, .ics |
| Innovation: ChatGPT, Ideen-Datenbank, Bewertung | manueller ChatGPT-Weg (Entscheid), `ideas` mit Weiterverfolgen/Verwerfen |
| Admin: Kontoverknüpfungen, API, Zugangsdaten, Status | Admin › Kontoverknüpfungen / Zugangsdaten (nur im Helfer gespeichert) |
| Bildgenerator: OpenAI, Designrichtlinie, Referenzbilder, Bilddatenbank | Richtlinie, Referenzbilder, Galerie; Erzeugung manuell über ChatGPT (Entscheid) |

**Entscheide vom 30.11.2026:** eine gemeinsame App; KI nur manuell (keine OpenAI-API); Anmeldung über den lokalen Helfer statt Server; Masterpasswort nur als Startpasswort mit Wechselzwang.

**Nicht an echten Diensten getestet:** Gmail (SMTP/IMAP), LinkedIn, Facebook, Abruf von grundrechtsinitiative.ch durch den Helfer – mangels Zugangsdaten bzw. Internet in der Entwicklungsumgebung. Die Auswertung (Feeds, Webseite, E-Mails) ist mit Beispieldaten getestet.
