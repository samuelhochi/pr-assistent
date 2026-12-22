import { useState } from 'react';
import { ShortcutHelp } from '../App';

export function HelpPage() {
  const [keys, setKeys] = useState(false);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Hilfe & Bedienungsanleitung</h1>
          <div className="sub">Kurzanleitung zum Medien- und PR-Assistenten der Grundrechtsinitiative.</div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setKeys(true)}>
            Tastenkombinationen
          </button>
        </div>
      </div>
      <div className="grid g-2">
        <section className="card card-pad help-doc span-2">
          <h2>Anmeldung und Grundrechtsinitiative</h2>
          <ul>
            <li>
              <strong>Anmeldung:</strong> Name, E-Mail-Adresse und Passwort müssen zusammenpassen. Nach 5 Fehlversuchen ist die Anmeldung 5 Minuten gesperrt. Nach 60 Minuten ohne Bedienung werden Sie automatisch abgemeldet.
            </li>
            <li>
              <strong>Passwort vergessen:</strong> Die Administration setzt es unter «Admin» zurück; bei der nächsten Anmeldung legen Sie ein neues fest.
            </li>
            <li>
              <strong>Strategie:</strong> Argumentation und Antworten auf wichtige Fragen stehen gemeinsam auf einer Seite. Den Initiativtext finden Sie unter «Initiative».
            </li>
            <li>
              <strong>Medienanfragen</strong> werden alle 15 Minuten aus dem verbundenen Postfach übernommen (Stichwörter unter Admin › Zugangsdaten). Bereits erfasste E-Mails werden nicht doppelt übernommen.
            </li>
            <li>
              <strong>Schweizer Tournee:</strong> Doppelklick auf einen Kalendertag erfasst einen Event. Partner werden einmal erfasst und beliebig vielen Events zugeordnet. Die Kalenderdatei (.ics) lässt sich in Outlook oder Google Kalender importieren.
            </li>
            <li>
              <strong>Social-Media-Accounts:</strong> Unter «Daten». Zugangsdaten für LinkedIn, Instagram, Facebook, TikTok, X, Telegram und WhatsApp. Passwörter und Wiederherstellungscodes liegen verschlüsselt im Passwort-Tresor (AES-256). Der Tresor öffnet sich beim Login automatisch oder mit dem eigenen Login-Passwort und sperrt sich nach 15 Minuten. Weitere Personen erhalten Zugriff, wenn jemand mit Zugriff auf seinem Computer «Freigeben» wählt und danach synchronisiert wird. Kopierte Passwörter werden nach 30 Sekunden aus der Zwischenablage gelöscht.
            </li>
            <li>
              <strong>News-E-Mail-Planer:</strong> Oben auf der Seite «News-E-Mail». Versände mit Datum, Themenschwerpunkt, Grundpositionen, Zielgruppe, Anlass, Verantwortlich und Entwurfsfrist planen, auch als Rhythmus (z. B. alle 2 Wochen). «Erstellen» legt den Entwurf mit Thema, Grundpositionen und Empfängern an; nach dem Versand wird der Status automatisch «Versendet». Der Planer erinnert nur, er versendet nicht selbst.
            </li>
            <li>
              <strong>Innovatives Marketing:</strong> Auftrag kopieren, in Ihrem ChatGPT-Konto einfügen und die Antwort zurückholen. <strong>Bilddatenbank:</strong> alle Bilder aus dem Quellenordner «Bilder»; neue Bilder per Ziehen hinzufügen.
            </li>
            <li>
              <strong>E-Mail-Signatur:</strong> Einstellungen › Profil. Bilder und Logos werden beim Versand eingebettet.
            </li>
          </ul>
        </section>
        <section className="card card-pad help-doc span-2">
          <h2>Unterschriften-Portal</h2>
          <p>
            Oben neben dem Logo wechseln Sie zwischen <strong>Medien- und PR-Assistent</strong> und <strong>Unterschriften-Portal</strong>. Das Portal ist ein Netzwerk von Gemeindeverantwortlichen: Jede Gemeinde erhält eine verantwortliche Person, die den Stand der Unterschriften meldet. Alle Daten liegen gemeinsam im kDrive.
          </p>
          <ul>
            <li>
              <strong>Karte:</strong> alle 2113 Gemeinden der Schweiz (Grenzen swisstopo/BFS, Stand 01.01.2026). Die Farbe zeigt die Anzahl Unterschriften; «Gemeindeverantwortliche» zeigt, wo noch niemand zuständig ist. Klick auf eine Gemeinde: Stand von Hand ändern, Person zuordnen.
            </li>
            <li>
              <strong>Drei Stadien, getrennt gezählt:</strong> Gesammelt (noch nicht eingereicht), Eingereicht (bei der Gemeinde zur Stimmrechtsbescheinigung), Beglaubigt (bescheinigt). Jede Unterschrift steht in genau einem Stadium; das Total ist die Summe.
            </li>
            <li>
              <strong>Gemeindeverantwortliche:</strong> Name, E-Mail, Telefon, Adresse und zuständige Gemeinden (mehrere möglich). «Zugang senden» schickt per E-Mail den Link zur Melde-Seite und einen persönlichen Zugangscode; gespeichert wird nur ein Hash des Codes. Ein neuer Code ersetzt den alten.
            </li>
            <li>
              <strong>Melde-Seite</strong> (<span className="mono">…/melden.html</span>): Die Person meldet dort ihre Angaben, Gemeinden und den aktuellen Stand je Gemeinde. «Meldung senden» öffnet ihr E-Mail-Programm mit einer fertigen Nachricht an medien@grundrechtsinitiative.ch. Die Seite speichert nichts auf einem Server.
            </li>
            <li>
              <strong>Eingang:</strong> «E-Mail-Eingang abrufen» liest die Meldungen (Betreff «Unterschriften-Meldung»), legt die Originale im kDrive unter <span className="mono">PR_Assistent_Datenbank\Unterschriften-Portal\Meldungen</span> ab und übernimmt sie automatisch, wenn Absender und Zugangscode passen und die Gemeinden niemand anderem gehören. Sonst erscheinen sie als «zu prüfen» und können von Hand übernommen oder abgelehnt werden. Eine ältere Meldung überschreibt nie eine neuere.
            </li>
            <li>
              <strong>Auswertung:</strong> Fortschritt zum Ziel, Sammelfrist, nötige Unterschriften pro Tag, Stand nach Kantonen, Export nach Excel. Ziel, Sammelfrist und Adresse der Melde-Seite stellen Sie dort ein.
            </li>
          </ul>
        </section>
        <section className="card card-pad help-doc">
          <h2>Erste Schritte</h2>
          <ol>
            <li>
              Word- und PDF-Dateien in den Ordner <span className="mono">Quellenordner\Grundpositionen</span> legen; sie erscheinen unter <a href="#/artikel">Grundpositionen</a>.
            </li>
            <li>
              Die Excel-Versandliste in <span className="mono">Quellenordner\EMail_Versand_Liste</span> pflegen; sie erscheint unter <a href="#/kontakte">Kontakte</a>. Bilder liegen in <span className="mono">Quellenordner\Bilder</span>.
            </li>
            <li>
              Unter <a href="#/einstellungen?tab=standard">Einstellungen › Standardwerte</a> Absender, Anrede, Gruss, Limits und Suchbegriffe festlegen.
            </li>
            <li>Für Versand und Mediensuche den lokalen Helfer starten (siehe rechts).</li>
          </ol>

          <h3>Entwürfe verfassen</h3>
          <ul>
            <li>
              <strong>Vorlage aus Grundpositionen (ohne KI):</strong> stellt passende Sätze aus den Grundpositionen zu einem Entwurf zusammen. Bitte immer prüfen und anpassen.
            </li>
            <li>
              <strong>Mit Chat-Konto (manuell):</strong> Auftrag kopieren, in ChatGPT einfügen, Antwort («Code kopieren») zurück ins Antwortfeld einfügen. Es gibt keine automatische Verbindung.
            </li>
            <li>
              <strong>Hervorhebungen:</strong> Satz markieren und «Fett» oder «Schlüsselsatz» (fett und blau, einer pro Text) wählen. Im Text erscheinen sie als **fett** und [[blau]]. Sie zählen nicht zum Limit.
            </li>
            <li>
              <strong>Limit:</strong> in 100er-Schritten wählbar. Bei E-Mail und Leserbrief zählen Anrede, Gruss und Absender mit. «Kürzen» schneidet am Satzende.
            </li>
            <li>Der Text wird automatisch gespeichert. Jede Version ist im Änderungsverlauf nachvollziehbar.</li>
          </ul>

          <h3>Leserbriefe und Kommentare</h3>
          <ul>
            <li>
              Medienartikel finden Sie über die <a href="#/medien">Mediensuche</a> (Bing- und Google-Feeds) oder erfassen sie manuell.
            </li>
            <li>Pro Medienartikel entsteht höchstens ein Leserbrief und ein Kommentar.</li>
            <li>«Nicht relevant» erledigt den Artikel ohne Text – nur im jeweiligen Menü. «Für erneute Bearbeitung freigeben» macht es rückgängig.</li>
            <li>Leserbriefe senden Sie per E-Mail an die Redaktion oder laden sie als PDF-Brief herunter. Kommentare kopieren Sie und fügen sie auf der Artikelseite ein.</li>
          </ul>

          <h3>Senden ohne Doppelversand</h3>
          <p>Vor jedem Versand erscheint eine Vorschau mit Empfängern. Nach dem Versand ist der Entwurf gesperrt. Kontakte, die eine E-Mail bereits erhalten haben, werden automatisch übersprungen.</p>
        </section>

        <section className="card card-pad help-doc">
          <h2>Lokaler Helfer (E-Mail, LinkedIn, Feeds)</h2>
          <p>Browser dürfen aus Sicherheitsgründen keine E-Mails versenden. Das übernimmt ein kleines Python-Programm auf Ihrem Computer.</p>
          <ol>
            <li>
              Python 3 installieren (<span className="mono">python.org</span>, bei der Installation «Add to PATH» ankreuzen).
            </li>
            <li>
              Im Programmordner <span className="mono">helper\Helfer starten.bat</span> doppelklicken. Beim ersten Start wird <span className="mono">helper\config.json</span> angelegt und ein Helfer-Schlüssel angezeigt.
            </li>
            <li>
              Beim ersten Start das Startpasswort für «Admin» eingeben. Danach erledigt die App die Verbindung automatisch, wenn sie über http://127.0.0.1:8765 geöffnet wird.
            </li>
            <li>
              <strong>E-Mail:</strong> News-E-Mails, Leserbriefe und Kommentare gehen über das Postfach <strong>medien@grundrechtsinitiative.ch</strong>. Unter <a href="#/admin?tab=zugang">Admin › Zugangsdaten</a> Adresse und Passwort des Postfachs eintragen; die Server (mail.grundrechtsinitiative.ch, 465 und 993) ergeben sich aus der Adresse. Jede versandte E-Mail erscheint im Ordner «Gesendet» (auch in Thunderbird). Medienanfragen werden aus dem Posteingang desselben Postfachs gelesen.
            </li>
            <li>
              <strong>LinkedIn / Facebook:</strong> Zugangstoken und Personen- bzw. Seiten-ID unter <a href="#/admin?tab=zugang">Admin › Zugangsdaten</a> eintragen und unter «Kontoverknüpfungen» testen.
            </li>
          </ol>
          <p className="small muted">Der Helfer kann die App auch offline unter http://127.0.0.1:8765 bereitstellen – wie bisher.</p>

          <h3>Gemeinsame Daten auf dem kDrive</h3>
          <ul>
            <li>
              Alle Daten liegen im kDrive der Grundrechtsinitiative im Ordner <strong>PR_Assistent_Datenbank</strong> (Daten und Quellenordner). Auf jedem Computer läuft die <strong>kDrive-App</strong>, angemeldet mit dem gemeinsamen Konto (medien@grundrechtsinitiative.ch); sie synchronisiert diesen Ordner. Der lokale Helfer liest und schreibt ihn. Direkter Zugriff per WebDAV ist nur mit kSuite Pro möglich.
            </li>
            <li>
              Gespeichert wird in den synchronisierten Ordner; die kDrive-App lädt die Änderung hoch. Änderungen der anderen erscheinen, sobald die kDrive-App sie heruntergeladen hat (meist nach wenigen Sekunden) – spätestens beim nächsten Abgleich nach 30 Sekunden. Ist der Ordner nicht erreichbar, ist der Assistent <strong>nur lesbar</strong>.
            </li>
            <li>
              Ändern zwei Personen denselben Eintrag gleichzeitig, gilt zuerst die zuerst gespeicherte Fassung; die andere erscheint unter Einstellungen › kDrive › Konflikte zur Entscheidung.
            </li>
            <li>
              <strong>Datensicherung</strong> (Einstellungen › Datensicherung) ist eine vollständige Kopie als JSON-Datei auf dem eigenen Computer.
            </li>
            <li>Vor kritischen Vorgängen legt die App automatisch einen Wiederherstellungspunkt an (Einstellungen › Datenbank).</li>
          </ul>

          <h3>Löschen, Archiv, Papierkorb</h3>
          <p>Gelöschte Einträge landen im Papierkorb und lassen sich wiederherstellen. Archivierte Einträge sind ausgeblendet, aber erhalten. Rückgängig/Wiederholen: Strg+Z / Strg+Y.</p>

          <h3>Anmeldung und Konto</h3>
          <p>
            Ein Computer, ein Benutzer. Beim ersten Öffnen melden Sie sich mit dem gemeinsamen Einrichtungszugang an (Name «Admin», E-Mail medien@grundrechtsinitiative.ch, Einrichtungspasswort) und legen sofort Ihr persönliches Konto mit eigenem Namen und eigenem Passwort an. Die E-Mail-Adresse medien@grundrechtsinitiative.ch ist für alle gleich. Danach ist die Anmeldung als Admin auf diesem Computer nicht mehr möglich. Alle Benutzer haben dieselben Rechte.
          </p>
          <p>Name und E-Mail ändern Sie unter «Admin › Mein Konto», das Passwort oben rechts über Ihren Namen. Passwort vergessen? Helfer beenden, die Datei helper\users.json löschen und neu einrichten – Ihre Daten bleiben erhalten.</p>

          <h3>Offline</h3>
          <p>Nach dem ersten Aufruf funktioniert die App auch ohne Internet. Nur Versand, Veröffentlichung und Mediensuche brauchen eine Verbindung.</p>
        </section>
      </div>
      {keys && <ShortcutHelp onClose={() => setKeys(false)} />}
    </div>
  );
}
