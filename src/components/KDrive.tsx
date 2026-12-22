import { useEffect, useState } from 'react';
import { LuCloud, LuCloudOff, LuExternalLink, LuFolderUp, LuLogOut, LuRefreshCw, LuUpload } from 'react-icons/lu';
import { Field, Modal, toast, toastError } from './ui';
import * as helper from '../lib/helper';
import { exportBackup } from '../lib/archive';
import { discardLocalOnly, onSharedChange, pull, sharedState, startShared, stopShared, uploadLocalOnly, type SharedState } from '../lib/shared';
import { session } from '../lib/repo';
import { download, fmtDateTime } from '../lib/util';

/** Standard-kDrive der Grundrechtsinitiative (Zahl nach «/drive/» in der kDrive-Adresse). */
export const DEFAULT_DRIVE_ID = '5386921';
/** Gemeinsames kDrive-Konto aller Benutzer (bis 22.12.2026: info@autokratie.ch). */
export const KDRIVE_DEFAULT_USER = 'medien@grundrechtsinitiative.ch';
const STORE_LABEL: Record<string, string> = {
  users: 'Profile', articles: 'Grundpositionen', contacts: 'Kontakte', media: 'Medienartikel', drafts: 'Entwürfe', files: 'Dateien', documents: 'Dokumente', faqs: 'Fragen', mediaRequests: 'Medienanfragen',
  events: 'Tournee-Termine', partners: 'Partner', ideas: 'Ideen', newsPlans: 'Geplante Versände', socialAccounts: 'Social-Media-Accounts', vaultMembers: 'Tresor-Zugänge', gv: 'Gemeindeverantwortliche', signatures: 'Unterschriften je Gemeinde', sigReports: 'Unterschriften-Meldungen', portalSettings: 'Portal-Einstellungen',
};

export function useShared(): SharedState {
  const [s, setS] = useState(sharedState());
  useEffect(() => onSharedChange(() => setS(sharedState())), []);
  return s;
}

/** Formular: über den Ordner der kDrive-App (Standard) oder per WebDAV (nur kSuite Pro) verbinden. */
export function KDriveConnectForm({ onConnected, compact }: { onConnected: () => void; compact?: boolean }) {
  const [f, setF] = useState({ mode: 'local' as 'local' | 'webdav', path: '', driveId: DEFAULT_DRIVE_ID, user: KDRIVE_DEFAULT_USER, password: '', url: '', root: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (f.mode === 'local') await helper.kdriveConnect({ mode: 'local', path: f.path.trim() || undefined });
      else await helper.kdriveConnect({ mode: 'webdav', driveId: f.driveId.trim(), user: f.user.trim(), password: f.password, url: f.url.trim() || undefined, root: f.root.trim() || undefined });
      setF((x) => ({ ...x, password: '' }));
      await startShared();
      toast('Mit dem kDrive verbunden');
      onConnected();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="stack" onSubmit={submit} aria-label="Mit kDrive verbinden">
      <fieldset className="row" style={{ border: 0, padding: 0, margin: 0, gap: 16, flexWrap: 'wrap' }}>
        <legend className="small muted" style={{ marginBottom: 6 }}>Zugriff</legend>
        <label className="row" style={{ gap: 6 }}>
          <input type="radio" name="kd-mode" checked={f.mode === 'local'} onChange={() => setF({ ...f, mode: 'local' })} /> Über die kDrive-App (empfohlen)
        </label>
        <label className="row" style={{ gap: 6 }}>
          <input type="radio" name="kd-mode" checked={f.mode === 'webdav'} onChange={() => setF({ ...f, mode: 'webdav' })} /> Direkt per WebDAV (nur kSuite Pro)
        </label>
      </fieldset>
      {f.mode === 'local' && (
        <>
          <div className="alert info small">
            <div className="grow">
              Voraussetzung: Die <strong>kDrive-App</strong> ist auf diesem Computer installiert, mit dem gemeinsamen Konto ({KDRIVE_DEFAULT_USER}) angemeldet und synchronisiert den Ordner «PR_Assistent_Datenbank». Der Helfer findet ihn selbst.
            </div>
          </div>
          <Field label="Ordner auf diesem Computer (optional)" htmlFor="kd-path" help="Leer lassen: wird im kDrive-Ordner gesucht. Sonst den Pfad aus dem Explorer einfügen.">
            <input id="kd-path" className="input mono" placeholder="C:\Users\…\kDrive\…\PR_Assistent_Datenbank" value={f.path} onChange={(e) => setF({ ...f, path: e.target.value })} />
          </Field>
        </>
      )}
      {f.mode === 'webdav' && (
      <>
      <div className={compact ? 'form-grid' : 'stack'}>
        <Field label="E-Mail des gemeinsamen Infomaniak-Kontos" htmlFor="kd-user">
          <input id="kd-user" className="input" type="email" autoComplete="username" value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} />
        </Field>
        <Field label="App-Passwort" htmlFor="kd-pw" help="Wird nur auf diesem Computer geschützt gespeichert und nie angezeigt.">
          <input id="kd-pw" className="input" type="password" autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
      </div>
      <details className="small">
        <summary style={{ cursor: 'pointer' }}>Erweitert</summary>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <Field label="kDrive-ID" htmlFor="kd-id" help="Zahl nach «/drive/» in der Adresse des kDrive">
            <input id="kd-id" className="input" inputMode="numeric" value={f.driveId} onChange={(e) => setF({ ...f, driveId: e.target.value })} />
          </Field>
          <Field label="WebDAV-Adresse (optional)" htmlFor="kd-url" help="Leer lassen: wird aus der kDrive-ID gebildet">
            <input id="kd-url" className="input" placeholder="https://…connect.kdrive.infomaniak.com" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
          </Field>
          <Field label="Ordner (optional)" htmlFor="kd-root" help="Leer lassen: «PR_Assistent_Datenbank» wird automatisch gesucht" className="full">
            <input id="kd-root" className="input" value={f.root} onChange={(e) => setF({ ...f, root: e.target.value })} />
          </Field>
        </div>
      </details>
      </>
      )}
      {err && (
        <div className="alert err small" role="alert">
          {err}
        </div>
      )}
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy || (f.mode === 'webdav' && (!f.user || !f.password))}>
          <LuCloud /> {busy ? 'Verbinde und lade Daten …' : 'Mit kDrive verbinden'}
        </button>
        {f.mode === 'webdav' ? (
          <a className="btn ghost" href="https://faq.infomaniak.com/2855" target="_blank" rel="noopener noreferrer">
            App-Passwort erstellen <LuExternalLink aria-hidden />
          </a>
        ) : (
          <a className="btn ghost" href="https://faq.infomaniak.com/2374" target="_blank" rel="noopener noreferrer">
            kDrive-App herunterladen <LuExternalLink aria-hidden />
          </a>
        )}
      </div>
    </form>
  );
}

/** Ganze Seite: Ohne Verbindung zum kDrive kann der Assistent nicht verwendet werden. */
export function KDriveConnectPage({ onConnected, onLogout }: { onConnected: () => void; onLogout: () => void }) {
  return (
    <main className="welcome card stack" aria-labelledby="kd-h">
      <img className="brand-logo login-logo" src="logo.png" alt="Grundrechtsinitiative" width={250} height={38} />
        <h1 id="kd-h" style={{ marginBottom: 0 }}>Mit kDrive verbinden</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          Alle Daten des PR-Assistenten liegen gemeinsam im kDrive der Grundrechtsinitiative (Ordner «PR_Assistent_Datenbank»). Verbinden Sie diesen Computer einmal: Die kDrive-App synchronisiert den Ordner, der PR-Assistent liest und schreibt ihn über den lokalen Helfer.
        </p>
        <KDriveConnectForm onConnected={onConnected} />
        <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={onLogout}>
          <LuLogOut /> Abmelden
        </button>
    </main>
  );
}

/** Hinweis «nur lesen» und Dialog bei der ersten Verbindung (lokale Einträge übernehmen). */
export function SharedNotices() {
  const s = useShared();
  const [busy, setBusy] = useState(false);
  const pending = s.pendingLocal ? Object.entries(s.pendingLocal).filter(([, n]) => n) : [];
  return (
    <>
      {s.active && !s.online && (
        <div className="alert warn" role="status" style={{ margin: '0 0 16px' }}>
          <LuCloudOff aria-hidden />
          <div className="grow">
            <strong>Nur lesen – keine Verbindung zum kDrive.</strong>{' '}
            <span className="small">
              Angezeigt wird der Stand {s.lastPullAt ? `vom ${fmtDateTime(s.lastPullAt)}` : 'dieses Computers'}. Änderungen sind wieder möglich, sobald die Verbindung steht.{s.error ? ` (${s.error})` : ''}
            </span>
          </div>
          <button className="btn sm" disabled={s.syncing} onClick={() => void pull(true)}>
            <LuRefreshCw /> Erneut versuchen
          </button>
        </div>
      )}
      {pending.length > 0 && (
        <Modal
          title="Daten dieses Computers übernehmen?"
          onClose={() => undefined}
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await exportBackup();
                    download(r.blob, r.name);
                    await discardLocalOnly();
                    toast('Sicherung heruntergeladen; es gilt jetzt der Stand auf dem kDrive');
                  } catch (e) {
                    toastError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Nicht übernehmen (vorher sichern)
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const n = await uploadLocalOnly();
                    toast(`${n} Einträge auf das kDrive übertragen`);
                  } catch (e) {
                    toastError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <LuUpload /> {busy ? 'Wird übertragen …' : 'Auf das kDrive übertragen'}
              </button>
            </>
          }
        >
          <p>Auf diesem Computer gibt es Einträge, die noch nicht auf dem kDrive liegen:</p>
          <div className="row">
            {pending.map(([k, n]) => (
              <span key={k} className="badge">
                {STORE_LABEL[k] ?? k}: {n}
              </span>
            ))}
          </div>
          <p className="small muted">
            «Übertragen» ergänzt das kDrive um diese Einträge; Einträge, die es dort schon gibt, werden nicht überschrieben. «Nicht übernehmen» lädt zuerst eine Datensicherung (JSON) herunter und verwendet danach nur noch die Daten vom kDrive.
          </p>
        </Modal>
      )}
    </>
  );
}

/** Einstellungen › kDrive */
export function KDriveSettings() {
  const s = useShared();
  const [st, setSt] = useState<helper.KDriveStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const reload = () => helper.kdriveStatus().then(setSt).catch(() => setSt(null));
  useEffect(() => {
    void reload();
  }, [s.lastPullAt, s.online]);
  return (
    <div className="stack">
      <dl className="kv">
        <dt>Status</dt>
        <dd>{s.active ? (s.online ? <span className="badge ok">verbunden</span> : <span className="badge warn">nur lesen – keine Verbindung</span>) : <span className="badge">nicht verbunden</span>}</dd>
        <dt>Zugriff</dt>
        <dd>{st ? (st.mode === 'local' ? 'über die kDrive-App (Ordner auf diesem Computer)' : `per WebDAV (${st.user || '–'})`) : '–'}</dd>
        <dt>Ordner</dt>
        <dd className="mono small" style={{ overflowWrap: 'anywhere' }}>{(st?.mode === 'local' ? st.path : st?.root) || '–'}</dd>
        <dt>Letzter Abgleich</dt>
        <dd>{s.lastPullAt ? fmtDateTime(s.lastPullAt) : '–'} (automatisch alle 30 Sekunden)</dd>
        {st?.counts && (
          <>
            <dt>Einträge</dt>
            <dd className="row" style={{ gap: 4 }}>
              {Object.entries(st.counts)
                .filter(([, n]) => n)
                .map(([k, n]) => (
                  <span key={k} className="badge">
                    {STORE_LABEL[k] ?? k}: {n}
                  </span>
                ))}
            </dd>
          </>
        )}
      </dl>
      {s.error && <div className="alert warn small">{s.error}</div>}
      <div className="row">
        <button className="btn" disabled={!s.active || s.syncing} onClick={() => pull(true).then(() => (sharedState().online ? toast('Abgeglichen') : toast('Abgleich nicht möglich: keine Verbindung zum kDrive', 'err')))}>
          <LuRefreshCw /> Jetzt abgleichen
        </button>
        <button
          className="btn"
          disabled={!s.active || !s.online || busy !== null}
          onClick={async () => {
            setBusy('quellen');
            try {
              const r = await helper.kdriveUploadSources();
              toast(`${r.copied.length} Datei(en) kopiert, ${r.skipped.length} bereits vorhanden${r.errors.length ? `, ${r.errors.length} Fehler` : ''}`, r.errors.length ? 'err' : 'ok');
            } catch (e) {
              toastError(e);
            } finally {
              setBusy(null);
            }
          }}
        >
          <LuFolderUp /> {busy === 'quellen' ? 'Kopiere …' : 'Lokalen Quellenordner auf das kDrive kopieren'}
        </button>
        <button
          className="btn danger"
          disabled={busy !== null}
          onClick={async () => {
            setBusy('trennen');
            try {
              await helper.kdriveDisconnect();
              stopShared();
              toast('Verbindung zum kDrive getrennt');
            } catch (e) {
              toastError(e);
            } finally {
              setBusy(null);
            }
          }}
        >
          Verbindung trennen
        </button>
      </div>
      <p className="small muted">«Lokalen Quellenordner kopieren» überträgt Grundpositionen, Versandliste und Bilder aus dem bisherigen Quellenordner dieses Computers in «PR_Assistent_Datenbank/Quellen». Dateien, die dort schon liegen, werden nie überschrieben.</p>
    </div>
  );
}
