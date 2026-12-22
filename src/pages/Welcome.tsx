import { useEffect, useState } from 'react';
import { LuLock, LuPlug } from 'react-icons/lu';
import { Field } from '../components/ui';
import * as helper from '../lib/helper';
import { rewrapLocal } from '../lib/vault';

/** Anmeldung: Name, E-Mail-Adresse und Passwort müssen übereinstimmen (Prüfung im lokalen Helfer).
 *  Beim ersten Öffnen auf einem Computer: Einrichtungszugang, danach persönliches Konto anlegen. */
export function Login({ onLogin, onSetup, offline, firstRun, reason, onReconnect }: { onLogin: (a: helper.Account, password: string) => void; onSetup: () => void; offline: boolean; firstRun: boolean; reason?: string | null; onReconnect?: () => void }) {
  const [f, setF] = useState({ name: '', email: helper.LOGIN_EMAIL, password: '' });
  const remote = !helper.servedByHelper();
  const [conn, setConn] = useState({ url: 'http://127.0.0.1:8765', key: '', open: false, msg: '' });
  useEffect(() => {
    if (remote) helper.helperConfig().then((c) => setConn((x) => ({ ...x, url: c.url, key: c.key, open: offline || !c.key })));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const saveConn = async () => {
    await helper.saveHelperConfig(conn.url, conn.key);
    try {
      await helper.health();
      setConn((x) => ({ ...x, msg: 'Verbindung zum Helfer hergestellt.' }));
      onReconnect?.();
    } catch (e) {
      setConn((x) => ({ ...x, msg: e instanceof Error ? e.message : String(e) }));
    }
  };
  const [err, setErr] = useState<string | null>(reason ?? null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!f.name.trim() || !f.email.trim() || !f.password) return setErr('Bitte Name, E-Mail-Adresse und Passwort eingeben.');
    setBusy(true);
    setErr(null);
    try {
      const r = await helper.login(f.name.trim(), f.email.trim(), f.password);
      if (r === 'setup') onSetup();
      else onLogin(r, f.password);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setF((x) => ({ ...x, password: '' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="welcome card" aria-labelledby="login-h">
      <img className="brand-logo login-logo" src="logo.png" alt="Grundrechtsinitiative" width={250} height={38} />
      <h1 id="login-h">{firstRun ? 'Einrichten' : 'Anmelden'}</h1>
      <p className="muted" style={{ marginTop: 6 }}>Medien- und PR-Assistent</p>
      {firstRun && !offline && (
        <div className="alert info small" style={{ marginTop: 16 }}>
          <div className="grow">
            Erstes Öffnen auf diesem Computer: Bitte mit dem <strong>Einrichtungszugang</strong> anmelden (Name «Admin», E-Mail {helper.LOGIN_EMAIL} und das Einrichtungspasswort). Anschliessend legen Sie Ihr persönliches Konto an.
          </div>
        </div>
      )}
      {offline && (
        <div className="alert warn" style={{ marginTop: 16 }}>
          <LuPlug aria-hidden />
          <div className="grow">
            Der lokale Helfer ist nicht erreichbar. Bitte <strong>helper\Helfer starten.bat</strong> ausführen und diese Seite neu laden.
          </div>
        </div>
      )}
      {remote && (
        <details className="card card-pad" style={{ marginTop: 16 }} open={conn.open}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Verbindung zum lokalen Helfer</summary>
          <p className="small" style={{ marginTop: 8 }}>
            Diese Fassung läuft im Internet, Ihre Daten und die Anmeldung bleiben auf Ihrem Computer. Starten Sie «Helfer starten.bat» und übernehmen Sie den <strong>Helfer-Schlüssel</strong> aus dem schwarzen Fenster.
          </p>
          <div className="stack">
            <Field label="Adresse des Helfers" htmlFor="h-url">
              <input id="h-url" className="input" value={conn.url} onChange={(e) => setConn({ ...conn, url: e.target.value })} />
            </Field>
            <Field label="Helfer-Schlüssel" htmlFor="h-key">
              <input id="h-key" className="input" autoComplete="off" value={conn.key} onChange={(e) => setConn({ ...conn, key: e.target.value })} />
            </Field>
            <div className="row">
              <button type="button" className="btn" onClick={saveConn}>
                Verbindung speichern und prüfen
              </button>
              {conn.msg && <span className="small">{conn.msg}</span>}
            </div>
          </div>
        </details>
      )}
      <form
        className="stack"
        style={{ marginTop: 20 }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Name" htmlFor="l-n">
          <input id="l-n" className="input" autoFocus autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="E-Mail-Adresse" htmlFor="l-e" help="Für alle gleich. Name und Passwort sind persönlich.">
          <input id="l-e" className="input" type="email" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Passwort" htmlFor="l-p">
          <input id="l-p" className="input" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        {err && (
          <div className="alert err small" role="alert">
            {err}
          </div>
        )}
        <button className="btn primary" type="submit" disabled={busy || offline}>
          <LuLock /> {busy ? 'Prüfe …' : firstRun ? 'Weiter' : 'Anmelden'}
        </button>
      </form>
      <p className="small muted" style={{ marginTop: 16 }}>
        {firstRun
          ? 'Ein Computer, ein Benutzer. Nach der Einrichtung ist die Anmeldung als Admin auf diesem Computer nicht mehr möglich.'
          : 'Passwort vergessen? Den Helfer beenden, die Datei helper\\users.json löschen und neu einrichten. Ihre Daten bleiben erhalten.'}
      </p>
    </main>
  );
}

/** Nach dem Einrichtungszugang: persönliches Konto für diesen Computer anlegen. */
export function SetupAccount({ onDone, onCancel }: { onDone: (a: helper.Account, password: string) => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: '', next: '', repeat: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!f.name.trim()) return setErr('Bitte Ihren Namen eingeben.');
    if (f.next !== f.repeat) return setErr('Die beiden Passwörter stimmen nicht überein.');
    setBusy(true);
    setErr(null);
    try {
      onDone(await helper.setupAccount(f.name.trim(), helper.LOGIN_EMAIL, f.next), f.next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="welcome card" aria-labelledby="su-h">
      <img className="brand-logo login-logo" src="logo.png" alt="Grundrechtsinitiative" width={250} height={38} />
      <h1 id="su-h">Persönliches Konto anlegen</h1>
      <p className="muted" style={{ marginTop: 6 }}>
        Ab jetzt melden Sie sich auf diesem Computer mit diesen Angaben an. Die Anmeldung als Admin ist danach nicht mehr möglich.
      </p>
      <form
        className="stack"
        style={{ marginTop: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Ihr Name" htmlFor="s-n">
          <input id="s-n" className="input" autoFocus autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="E-Mail-Adresse für die Anmeldung" htmlFor="s-e" help="Für alle Benutzer gleich – nicht änderbar.">
          <input id="s-e" className="input" type="email" autoComplete="username" value={helper.LOGIN_EMAIL} readOnly />
        </Field>
        <Field label="Neues Passwort" htmlFor="s-p" help="Mindestens 12 Zeichen, Gross- und Kleinbuchstaben und eine Ziffer.">
          <input id="s-p" className="input" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        </Field>
        <Field label="Neues Passwort wiederholen" htmlFor="s-r">
          <input id="s-r" className="input" type="password" autoComplete="new-password" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })} />
        </Field>
        {err && (
          <div className="alert err small" role="alert">
            {err}
          </div>
        )}
        <div className="row">
          <button type="button" className="btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Speichere …' : 'Konto anlegen und starten'}
          </button>
        </div>
      </form>
    </main>
  );
}

/** Pflicht nach erster Anmeldung bzw. nach Zurücksetzen: eigenes Passwort festlegen. */
export function ChangePassword({ account, onDone, onCancel, forced }: { account: helper.Account; onDone: (a: helper.Account) => void; onCancel?: () => void; forced: boolean }) {
  const [f, setF] = useState({ old: '', next: '', repeat: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (f.next !== f.repeat) return setErr('Die beiden neuen Passwörter stimmen nicht überein.');
    setBusy(true);
    setErr(null);
    try {
      const acc = await helper.changePassword(f.old, f.next);
      await rewrapLocal(f.old, f.next).catch(() => undefined);
      onDone(acc);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className={forced ? 'welcome card' : ''} aria-labelledby="pw-h">
      {forced && <img className="brand-logo login-logo" src="logo.png" alt="Grundrechtsinitiative" width={250} height={38} />}
      <h1 id="pw-h">{forced ? 'Eigenes Passwort festlegen' : 'Passwort ändern'}</h1>
      {forced && (
        <p className="muted" style={{ marginTop: 6 }}>
          Guten Tag {account.name}. Aus Sicherheitsgründen müssen Sie das Start- bzw. zurückgesetzte Passwort jetzt durch ein eigenes ersetzen.
        </p>
      )}
      <form
        className="stack"
        style={{ marginTop: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Bisheriges Passwort" htmlFor="p-o">
          <input id="p-o" className="input" type="password" autoComplete="current-password" autoFocus value={f.old} onChange={(e) => setF({ ...f, old: e.target.value })} />
        </Field>
        <Field label="Neues Passwort" htmlFor="p-n" help="Mindestens 12 Zeichen, Gross- und Kleinbuchstaben und eine Ziffer.">
          <input id="p-n" className="input" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        </Field>
        <Field label="Neues Passwort wiederholen" htmlFor="p-r">
          <input id="p-r" className="input" type="password" autoComplete="new-password" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })} />
        </Field>
        {err && (
          <div className="alert err small" role="alert">
            {err}
          </div>
        )}
        <div className="row">
          {onCancel && (
            <button type="button" className="btn" onClick={onCancel}>
              Abbrechen
            </button>
          )}
          <button className="btn primary" type="submit" disabled={busy}>
            Passwort speichern
          </button>
        </div>
      </form>
    </main>
  );
}
