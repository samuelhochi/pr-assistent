import { useEffect, useState, type ReactNode } from 'react';
import { LuFacebook, LuKeyRound, LuLinkedin, LuMail, LuPlug, LuSettings, LuSparkles, LuUser } from 'react-icons/lu';
import { navigate, useSetting } from '../components/hooks';
import { Field, Modal, toast, toastError } from '../components/ui';
import * as helper from '../lib/helper';
import { save, session } from '../lib/repo';
import type { User } from '../lib/types';
import { ChangePassword } from './Welcome';

const TABS = [
  { id: 'konto', label: 'Mein Konto', icon: <LuUser /> },
  { id: 'konten', label: 'Kontoverknüpfungen', icon: <LuPlug /> },
  { id: 'zugang', label: 'Zugangsdaten & Schnittstellen', icon: <LuKeyRound /> },
  { id: 'system', label: 'Systemeinstellungen', icon: <LuSettings /> },
];

export function AdminPage({ tab }: { tab: string }) {
  const current = TABS.some((t) => t.id === tab) ? tab : 'konto';
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Admin</h1>
          <div className="sub">Mein Konto, Kontoverknüpfungen, Zugangsdaten und Systemeinstellungen.</div>
        </div>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Admin-Bereiche">
          {TABS.map((t) => (
            <button key={t.id} aria-current={current === t.id} onClick={() => navigate(`/admin?tab=${t.id}`)}>
              {t.icon}
              {t.label}
            </button>
          ))}
        </nav>
        <div className="stack">
          {current === 'konto' && <Account />}
          {current === 'konten' && <Connections />}
          {current === 'zugang' && <Credentials />}
          {current === 'system' && <System />}
        </div>
      </div>
    </div>
  );
}

function Section({ title, desc, children, actions }: { title: string; desc?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card card-pad stack">
      <div className="row">
        <h2 style={{ flex: 1 }}>{title}</h2>
        {actions}
      </div>
      {desc && (
        <p className="small muted" style={{ margin: 0 }}>
          {desc}
        </p>
      )}
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- Mein Konto
function Account() {
  const u = session.user;
  const [f, setF] = useState({ name: u?.name ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pw, setPw] = useState(false);
  if (!u) return null;
  const changed = f.name.trim() !== u.name;
  const submit = async () => {
    if (!f.name.trim()) return setErr('Bitte einen Namen eingeben.');
    setBusy(true);
    setErr(null);
    try {
      const a = await helper.updateProfile(f.name.trim(), helper.LOGIN_EMAIL);
      await save<User>('users', { ...u, name: a.name, email: a.email }, { note: 'Konto geändert' });
      toast('Konto gespeichert. Bitte künftig mit den neuen Angaben anmelden.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      title="Mein Konto"
      desc="Ein Computer, ein Benutzer: Auf diesem Computer meldet sich nur diese Person an. Alle Benutzer haben dieselben Rechte. Die Anmeldung als Admin ist nach der Einrichtung nicht mehr möglich."
    >
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Name" htmlFor="ac-n" help="Wird für die Anmeldung und im Änderungsprotokoll verwendet.">
          <input id="ac-n" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="E-Mail-Adresse für die Anmeldung" htmlFor="ac-e" help="Für alle Benutzer gleich – nicht änderbar.">
          <input id="ac-e" className="input" type="email" value={helper.LOGIN_EMAIL} readOnly />
        </Field>
        {err && (
          <div className="alert err small full" role="alert">
            {err}
          </div>
        )}
        <div className="row full">
          <button className="btn primary" type="submit" disabled={busy || !changed}>
            Speichern
          </button>
          <button className="btn" type="button" onClick={() => setPw(true)}>
            <LuKeyRound /> Passwort ändern
          </button>
        </div>
      </form>
      <p className="small muted" style={{ margin: 0 }}>
        Passwort vergessen? Helfer beenden, die Datei <span className="mono">helper\users.json</span> löschen und den Helfer neu starten. Danach wird der Computer mit dem Einrichtungszugang neu eingerichtet; alle Daten bleiben erhalten.
      </p>
      {pw && (
        <Modal title="Passwort ändern" onClose={() => setPw(false)}>
          <ChangePassword
            forced={false}
            account={{ id: u.id, name: u.name, email: u.email ?? '', role: 'admin', areas: null, locked: false, mustChange: false, master: false, createdAt: '', updatedAt: '', lastLogin: null }}
            onCancel={() => setPw(false)}
            onDone={() => (toast('Passwort geändert'), setPw(false))}
          />
        </Modal>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- Kontoverknüpfungen
const CONN: { id: helper.ConnName; label: string; icon: ReactNode; desc: string }[] = [
  { id: 'email', label: 'E-Mail-Konto', icon: <LuMail />, desc: 'Versand von News-E-Mails, Leserbriefen und Kommentaren, Kopie in «Gesendet», automatische Erfassung von Medienanfragen.' },
  { id: 'linkedin', label: 'LinkedIn', icon: <LuLinkedin />, desc: 'Veröffentlichung von Beiträgen mit Bild.' },
  { id: 'facebook', label: 'Facebook-Seite', icon: <LuFacebook />, desc: 'Verknüpfung der Facebook-Seite (Verbindungsprüfung).' },
  { id: 'openai', label: 'ChatGPT / OpenAI', icon: <LuSparkles />, desc: 'Gewählt: manueller Weg über Ihr ChatGPT-Konto. Keine API, keine automatischen Kosten.' },
];

function Connections() {
  const [c, setC] = useState<helper.Connections | null>(null);
  const [result, setResult] = useState<Record<string, { ok: boolean; message: string } | 'busy'>>({});
  useEffect(() => {
    helper.adminConnections().then(setC).catch(toastError);
  }, []);
  const test = async (n: helper.ConnName) => {
    setResult((r) => ({ ...r, [n]: 'busy' }));
    try {
      const res = await helper.adminTest(n);
      setResult((r) => ({ ...r, [n]: res }));
    } catch (e) {
      setResult((r) => ({ ...r, [n]: { ok: false, message: e instanceof Error ? e.message : String(e) } }));
    }
  };
  return (
    <Section title="Kontoverknüpfungen" desc="Verbindungsstatus der verknüpften Konten. «Testen» meldet sich beim Dienst an, ohne etwas zu senden. Zugangsdaten ändern Sie unter «Zugangsdaten & Schnittstellen».">
      <div className="grid g-2">
        {CONN.map((x) => {
          const s = c?.[x.id];
          const r = result[x.id];
          return (
            <div key={x.id} className="card card-pad stack" style={{ boxShadow: 'none' }}>
              <div className="row">
                {x.icon}
                <strong style={{ flex: 1 }}>{x.label}</strong>
                {x.id === 'openai' ? <span className="badge">manuell</span> : s ? s.configured ? <span className="badge ok">eingerichtet</span> : <span className="badge">nicht verbunden</span> : <span className="badge">…</span>}
              </div>
              <div className="small muted">{x.desc}</div>
              {s?.account && <div className="small mono">{s.account}</div>}
              {x.id !== 'openai' && (
                <div className="row">
                  <button className="btn sm" disabled={!s?.configured || r === 'busy'} onClick={() => test(x.id)}>
                    {r === 'busy' ? 'Teste …' : 'Verbindung testen'}
                  </button>
                  <button className="btn sm ghost" onClick={() => navigate('/admin?tab=zugang')}>
                    Zugangsdaten
                  </button>
                </div>
              )}
              {r && r !== 'busy' && <div className={`alert small ${r.ok ? 'ok' : 'warn'}`}>{r.message}</div>}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- Zugangsdaten
const FIELDS: { key: string; label: string; help?: string; placeholder?: string; group: string }[] = [
  { key: 'gmail.address', label: 'E-Mail-Adresse', placeholder: 'medien@grundrechtsinitiative.ch', help: 'Postfach für den Versand aller News-E-Mails, Leserbriefe und Kommentare.', group: 'E-Mail-Konto' },
  { key: 'gmail.app_password', label: 'Passwort', help: 'Passwort des Postfachs (bei Gmail ein App-Passwort). Wird nur geschützt im Helfer gespeichert.', group: 'E-Mail-Konto' },
  { key: 'gmail.sender_name', label: 'Absendername', placeholder: 'Grundrechtsinitiative', group: 'E-Mail-Konto' },
  { key: 'gmail.sent_copy', label: 'Kopie in «Gesendet»', help: 'Jede versandte E-Mail im Ordner «Gesendet» des Postfachs ablegen (sichtbar in Thunderbird). Bei Rundmails eine Kopie mit allen Empfängern als Bcc.', group: 'E-Mail-Konto' },
  { key: 'gmail.smtp_host', label: 'Postausgang (SMTP)', placeholder: 'mail.grundrechtsinitiative.ch', help: 'Leer lassen: wird aus der Adresse gebildet (mail.<Domain>; Gmail automatisch).', group: 'E-Mail-Konto' },
  { key: 'gmail.smtp_port', label: 'Port Postausgang', placeholder: '465', help: 'Leer = 465 (SSL/TLS); 587 = STARTTLS.', group: 'E-Mail-Konto' },
  { key: 'gmail.imap_host', label: 'Posteingang (IMAP)', placeholder: 'mail.grundrechtsinitiative.ch', help: 'Für «Gesendet» und Medienanfragen. Leer lassen: wie oben.', group: 'E-Mail-Konto' },
  { key: 'gmail.imap_port', label: 'Port Posteingang', placeholder: '993', help: 'Leer = 993 (SSL/TLS).', group: 'E-Mail-Konto' },
  { key: 'linkedin.access_token', label: 'Zugangstoken', help: 'Berechtigung w_member_social; läuft nach 60 Tagen ab.', group: 'LinkedIn' },
  { key: 'linkedin.author_urn', label: 'Personen-ID', help: 'urn:li:person:…', group: 'LinkedIn' },
  { key: 'linkedin.api_version', label: 'API-Version', help: 'JJJJMM, z. B. 202510', group: 'LinkedIn' },
  { key: 'facebook.page_id', label: 'Seiten-ID', group: 'Facebook' },
  { key: 'facebook.page_access_token', label: 'Seiten-Zugangstoken', group: 'Facebook' },
  { key: 'media_keywords', label: 'Stichwörter für Medienanfragen', help: 'Eines pro Zeile. E-Mails mit diesen Wörtern im Betreff oder Text werden als Medienanfrage erfasst.', group: 'Medienanfragen' },
  { key: 'source_dir', label: 'Quellenordner', help: 'Leer = Ordner «Quellenordner» neben dem Programmordner. Enthält die Unterordner Grundpositionen, EMail_Versand_Liste und Bilder.', group: 'Quellenordner' },
  { key: 'allowed_origins', label: 'Freigegebene Herkünfte', help: 'Eine pro Zeile, z. B. https://ihr-name.github.io – nötig für die Fassung auf GitHub Pages.', group: 'Lokaler Helfer' },
];

function Credentials() {
  const [cfg, setCfg] = useState<helper.ConfigView | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useSetting<string>('helperUrl', 'http://127.0.0.1:8765');
  const [key, setKey] = useSetting<string>('helperKey', '');
  useEffect(() => {
    helper
      .adminConfig()
      .then((c) => {
        setCfg(c);
        setVals(Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.secret ? '' : Array.isArray(v.value) ? (v.value as string[]).join('\n') : String(v.value ?? '')])));
      })
      .catch(toastError);
  }, []);
  const saveAll = async () => {
    if (!cfg) return;
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(vals)) {
      const def = cfg[k];
      if (def.secret) {
        if (v.trim()) patch[k] = v.trim();
      } else if (k === 'media_keywords' || k === 'allowed_origins') {
        const list = v.split('\n').map((x) => x.trim()).filter(Boolean);
        if (JSON.stringify(list) !== JSON.stringify(def.value)) patch[k] = list;
      } else if (v !== String(def.value ?? '')) patch[k] = v;
    }
    if (!Object.keys(patch).length) return toast('Keine Änderungen.', 'info');
    setBusy(true);
    try {
      const c = await helper.adminSaveConfig(patch);
      setCfg(c);
      setVals((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, c[k].secret ? '' : v])));
      toast('Zugangsdaten gespeichert (nur im lokalen Helfer)');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const groups = [...new Set(FIELDS.map((f) => f.group))];
  return (
    <>
      <Section title="Zugangsdaten & Schnittstellen" desc="Werden ausschliesslich im lokalen Helfer (helper/config.json) gespeichert – nie in der App, im Browser oder im Repository. Geheime Werte werden nie wieder angezeigt; leer lassen = unverändert.">
        {!cfg ? (
          <p className="muted">Lade …</p>
        ) : (
          groups.map((g) => (
            <fieldset key={g} className="fieldset">
              <legend>{g}</legend>
              <div className="form-grid">
                {FIELDS.filter((f) => f.group === g).map((f) => {
                  const d = cfg[f.key];
                  const multi = f.key === 'media_keywords' || f.key === 'allowed_origins';
                  return (
                    <Field key={f.key} label={f.label} className={multi ? 'full' : ''} htmlFor={`cf-${f.key}`} help={<>{d.secret && <span className={`badge ${d.set ? 'ok' : ''}`}>{d.set ? 'gesetzt' : 'leer'}</span>} {f.help}</>}>
                      {f.key === 'gmail.sent_copy' ? (
                        <select id={`cf-${f.key}`} className="select" value={(vals[f.key] || 'ja').toLowerCase() === 'nein' ? 'nein' : 'ja'} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}>
                          <option value="ja">Ja</option>
                          <option value="nein">Nein</option>
                        </select>
                      ) : multi ? (
                        <textarea id={`cf-${f.key}`} className="textarea" rows={4} value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
                      ) : (
                        <input id={`cf-${f.key}`} className="input" type={d.secret ? 'password' : 'text'} autoComplete="off" placeholder={d.secret && d.set ? '•••••••• (unverändert)' : f.placeholder ?? ''} value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
                      )}
                    </Field>
                  );
                })}
              </div>
            </fieldset>
          ))
        )}
        <div className="row end">
          <button className="btn primary" disabled={!cfg || busy} onClick={saveAll}>
            Speichern
          </button>
        </div>
      </Section>
      <Section title="Verbindung zum lokalen Helfer" desc="Nur nötig, wenn die App über GitHub Pages geöffnet wird. Beim Öffnen über http://127.0.0.1:8765 geschieht alles automatisch.">
        <div className="form-grid">
          <Field label="Adresse des Helfers" htmlFor="h-u">
            <input id="h-u" className="input" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label="Helfer-Schlüssel" help="Wird im Fenster des Helfers angezeigt." htmlFor="h-k">
            <input id="h-k" className="input mono" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())} />
          </Field>
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- System
function System() {
  const links: [string, string, string][] = [
    ['Datensicherung', 'Sicherung erstellen, wiederherstellen, auf neuen Computer übertragen', '/einstellungen?tab=sicherung'],
    ['kDrive', 'Gemeinsame Daten aller Personen, Verbindung, Konflikte', '/einstellungen?tab=sync'],
    ['Datenbank', 'Integrität, Wiederherstellungspunkte, Speicherbelegung', '/einstellungen?tab=datenbank'],
    ['Import & Export', 'JSON, CSV, Excel, ZIP', '/einstellungen?tab=daten'],
    ['Standardwerte', 'Absender, Limits, Suchbegriffe, Designrichtlinie', '/einstellungen?tab=standard'],
    ['Änderungsverlauf', 'Alle Änderungen mit vorher/nachher', '/verlauf'],
    ['Datenschutz', 'Hinweise, alle lokalen Daten löschen', '/einstellungen?tab=datenschutz'],
  ];
  return (
    <Section title="Systemeinstellungen" desc="Allgemeine Einstellungen der Anwendung.">
      <ul className="list" style={{ margin: '0 -20px' }}>
        {links.map(([t, d, to]) => (
          <li key={to}>
            <div className="grow">
              <a href={`#${to}`} style={{ fontWeight: 600, color: 'var(--text-strong)', textDecoration: 'none' }}>
                {t}
              </a>
              <div className="small muted">{d}</div>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
