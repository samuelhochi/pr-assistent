import { useEffect, useState, type ReactNode } from 'react';
import {
  LuDatabase,
  LuDownload,
  LuFolderSync,
  LuHardDrive,
  LuInfo,
  LuPalette,
  LuShieldCheck,
  LuSlidersHorizontal,
  LuUpload,
  LuUsers,
  LuFileJson,
  LuTriangleAlert,
  LuRotateCcw,
  LuTrash2,
} from 'react-icons/lu';
import { navigate, useLive, useSetting } from '../components/hooks';
import { ImportDialog } from '../components/ImportDialog';
import { Avatar, confirmDialog, Dropzone, Field, Modal, toast, toastError } from '../components/ui';
import * as db from '../lib/db';
import { SCHEMA_VERSION } from '../lib/db';
import { exportBackup, exportSync, importSync, readArchive, resolveConflict, restoreBackup, type ArchiveContent } from '../lib/archive';
import { DEFAULTS, type Defaults } from '../lib/drafts';
import { applyRestorePoint, can, createRestorePoint, deviceId, deviceName, save, session, setDeviceName, snapshot, countsOf } from '../lib/repo';
import { CHANNEL_LABEL, CHANNELS, LIMITS, type Conflict, type RestorePoint, type SyncEntry, type User } from '../lib/types';
import { download, fileStamp, fmtBytes, fmtDateTime, plural } from '../lib/util';
import { SignatureEditor } from '../components/SignatureEditor';
import { storageEstimate } from '../lib/db';

declare const __APP_VERSION__: string;
declare const __BUILD_TIME__: string;

const TABS: { id: string; label: string; icon: ReactNode }[] = [
  { id: 'allgemein', label: 'Design & Darstellung', icon: <LuPalette /> },
  { id: 'profil', label: 'Profil & E-Mail-Signatur', icon: <LuUsers /> },
  { id: 'standard', label: 'Standardwerte', icon: <LuSlidersHorizontal /> },
  { id: 'daten', label: 'Import & Export', icon: <LuFileJson /> },
  { id: 'sync', label: 'Synchronisation', icon: <LuFolderSync /> },
  { id: 'sicherung', label: 'Datensicherung', icon: <LuHardDrive /> },
  { id: 'datenbank', label: 'Datenbank', icon: <LuDatabase /> },
  { id: 'datenschutz', label: 'Datenschutz', icon: <LuShieldCheck /> },
  { id: 'info', label: 'Version', icon: <LuInfo /> },
];

export function SettingsPage({ tab }: { tab: string }) {
  const current = TABS.some((t) => t.id === tab) ? tab : 'allgemein';
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Einstellungen</h1>
          <div className="sub">Benutzer, Darstellung, Standardwerte, Daten, Synchronisation und Sicherung.</div>
        </div>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Einstellungsbereiche">
          {TABS.map((t) => (
            <button key={t.id} aria-current={current === t.id} onClick={() => navigate(`/einstellungen?tab=${t.id}`)}>
              {t.icon}
              {t.label}
            </button>
          ))}
          <a className="btn ghost" style={{ justifyContent: 'flex-start' }} href="#/hilfe">
            Hilfe & Anleitung
          </a>
        </nav>
        <div className="stack">
          {current === 'allgemein' && <Appearance />}
          {current === 'profil' && <Profile />}
          {current === 'standard' && <DefaultsForm />}
          {current === 'daten' && <DataIO />}
          {current === 'sync' && <Sync />}
          {current === 'sicherung' && <Backup />}
          {current === 'datenbank' && <Database />}
          {current === 'datenschutz' && <Privacy />}
          {current === 'info' && <Info />}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children, desc }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section className="card card-pad stack">
      <h2>{title}</h2>
      {desc && <p className="small muted" style={{ margin: 0 }}>{desc}</p>}
      {children}
    </section>
  );
}

// ---------- Darstellung ----------
function Appearance() {
  const u = session.user!;
  const upd = async (patch: Partial<User['settings']>) => {
    const next = { ...u, settings: { ...u.settings, ...patch } };
    try {
      await save<User>('users', next, { perm: 'edit', note: 'Darstellung' });
    } catch {
      session.setUser(next);
      toast('Als Leser gilt die Änderung nur für diese Sitzung.', 'info');
    }
  };
  return (
    <Section title="Design & Darstellung" desc="Die Einstellungen gelten für Ihr Benutzerprofil.">
      <Field label="Farbschema">
        <div className="btn-group" role="group" aria-label="Farbschema">
          {(['system', 'light', 'dark'] as const).map((t) => (
            <button key={t} className="btn" aria-pressed={(u.settings.theme ?? 'system') === t} onClick={() => upd({ theme: t })}>
              {t === 'system' ? 'Wie System' : t === 'light' ? 'Hell' : 'Dunkel'}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Dichte der Tabellen">
        <div className="btn-group" role="group" aria-label="Dichte">
          {(['normal', 'kompakt'] as const).map((t) => (
            <button key={t} className="btn" aria-pressed={(u.settings.density ?? 'normal') === t} onClick={() => upd({ density: t })}>
              {t === 'normal' ? 'Normal' : 'Kompakt'}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Schriftgrösse">
        <div className="btn-group" role="group" aria-label="Schriftgrösse">
          {[0.93, 1, 1.1, 1.2].map((s) => (
            <button key={s} className="btn" aria-pressed={(u.settings.fontScale ?? 1) === s} onClick={() => upd({ fontScale: s })}>
              {Math.round(s * 100)} %
            </button>
          ))}
        </div>
      </Field>
    </Section>
  );
}

// ---------- Profil & Signatur ----------
function Profile() {
  const u = session.user!;
  const [avatar, setAvatar] = useState<string | null>(u.avatar ?? null);
  const saveProfile = async (patch: Partial<User>) => {
    try {
      await save<User>('users', { ...u, ...patch }, { perm: 'edit', note: 'Profil' });
      toast('Profil gespeichert');
    } catch (e) {
      toastError(e);
    }
  };
  const onAvatar = async (fs: File[]) => {
    const file = fs[0];
    if (!/^image\//.test(file.type)) return toast('Bitte ein Bild wählen.', 'err');
    const bmp = await createImageBitmap(file);
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const sz = Math.min(bmp.width, bmp.height);
    c.getContext('2d')!.drawImage(bmp, (bmp.width - sz) / 2, (bmp.height - sz) / 2, sz, sz, 0, 0, 128, 128);
    const url = c.toDataURL('image/jpeg', 0.85);
    setAvatar(url);
    await saveProfile({ avatar: url });
  };
  return (
    <>
      <Section title="Profil" desc="Name und E-Mail-Adresse ändern Sie unter «Admin › Mein Konto». Profilbild und Signatur gehören zu Ihrem Konto.">
        <div className="row">
          <Avatar name={u.name} src={avatar} lg />
          <div>
            <strong>{u.name}</strong>
            <div className="small muted">
              {u.email}
            </div>
          </div>
        </div>
        <div className="row">
          <Dropzone accept="image/*" onFiles={(fs) => onAvatar(fs).catch(toastError)}>
            Profilbild (optional) hierher ziehen
          </Dropzone>
          {avatar && (
            <button className="btn sm" onClick={() => (setAvatar(null), saveProfile({ avatar: null }))}>
              Bild entfernen
            </button>
          )}
        </div>
      </Section>
      <SignatureEditor />
    </>
  );
}

// ---------- Standardwerte ----------
function DefaultsForm() {
  const [stored, setStored, ready] = useSetting<Partial<Defaults>>('defaults', {});
  const [f, setF] = useState<Defaults>(DEFAULTS);
  const [interval, setInterval_] = useSetting<number>('backupIntervalDays', 7);
  useEffect(() => {
    if (ready) setF({ ...DEFAULTS, ...stored, salutation: { ...DEFAULTS.salutation, ...stored.salutation }, closing: { ...DEFAULTS.closing, ...stored.closing }, limits: { ...DEFAULTS.limits, ...stored.limits } });
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const ro = !can('settings') && !can('edit');
  const submit = async () => {
    const topics = f.topics.map((t) => t.trim()).filter(Boolean);
    if (!topics.length) return toast('Mindestens ein Suchbegriff ist nötig.', 'err');
    await setStored({ ...f, topics });
    toast('Standardwerte gespeichert');
  };
  return (
    <>
      <Section title="Absender und Briefangaben" desc="Werden in neue Entwürfe übernommen.">
        <div className="form-grid">
          <Field label="Absender (Name, Funktion)" htmlFor="df-s">
            <textarea id="df-s" className="textarea" rows={2} readOnly={ro} value={f.sender} onChange={(e) => setF({ ...f, sender: e.target.value })} />
          </Field>
          <Field label="Adresse für PDF-Briefe" htmlFor="df-a">
            <textarea id="df-a" className="textarea" rows={2} readOnly={ro} value={f.senderAddress} onChange={(e) => setF({ ...f, senderAddress: e.target.value })} />
          </Field>
          <Field label="Ort (für Datumszeile)" htmlFor="df-o">
            <input id="df-o" className="input" readOnly={ro} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
          </Field>
        </div>
      </Section>
      <Section title="Anrede, Gruss und Limits je Bereich">
        <table className="data">
          <thead>
            <tr>
              <th>Bereich</th>
              <th>Anrede</th>
              <th>Gruss</th>
              <th>Standard-Limit</th>
            </tr>
          </thead>
          <tbody>
            {CHANNELS.map((c) => {
              const opts: number[] = [];
              for (let n = LIMITS[c].min; n <= LIMITS[c].max; n += 100) opts.push(n);
              const letter = c === 'email' || c === 'leserbrief';
              return (
                <tr key={c}>
                  <td>{CHANNEL_LABEL[c]}</td>
                  <td>{letter ? <input className="input" aria-label={`Anrede ${CHANNEL_LABEL[c]}`} readOnly={ro} value={f.salutation[c]} onChange={(e) => setF({ ...f, salutation: { ...f.salutation, [c]: e.target.value } })} /> : '–'}</td>
                  <td>{letter ? <input className="input" aria-label={`Gruss ${CHANNEL_LABEL[c]}`} readOnly={ro} value={f.closing[c]} onChange={(e) => setF({ ...f, closing: { ...f.closing, [c]: e.target.value } })} /> : '–'}</td>
                  <td>
                    <select className="select" aria-label={`Limit ${CHANNEL_LABEL[c]}`} disabled={ro} value={f.limits[c]} onChange={(e) => setF({ ...f, limits: { ...f.limits, [c]: Number(e.target.value) } })}>
                      {opts.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
      <Section title="Suchbegriffe für die Mediensuche" desc="Ein Begriff pro Zeile.">
        <textarea className="textarea" rows={4} readOnly={ro} aria-label="Suchbegriffe" value={f.topics.join('\n')} onChange={(e) => setF({ ...f, topics: e.target.value.split('\n') })} />
      </Section>
      <Section title="Designregeln für LinkedIn-Bilder" desc="Fliessen in den Bildauftrag ein (Stil, ohne Text, Farben, Format).">
        <textarea className="textarea" rows={6} readOnly={ro} aria-label="Designregeln" value={f.linkedinDesign} onChange={(e) => setF({ ...f, linkedinDesign: e.target.value })} />
      </Section>
      <Section title="Erinnerung an Datensicherung">
        <Field label="Erinnern nach" htmlFor="df-i">
          <select id="df-i" className="select" style={{ width: 'auto' }} value={interval} onChange={(e) => setInterval_(Number(e.target.value))}>
            {[1, 3, 7, 14, 30, 0].map((d) => (
              <option key={d} value={d}>
                {d === 0 ? 'nie erinnern' : plural(d, 'Tag', 'Tagen')}
              </option>
            ))}
          </select>
        </Field>
      </Section>
      {!ro && (
        <div className="row end">
          <button className="btn primary" onClick={() => submit().catch(toastError)}>
            Standardwerte speichern
          </button>
        </div>
      )}
    </>
  );
}

// ---------- Import / Export ----------
function DataIO() {
  const [imp, setImp] = useState<null | 'contacts' | 'articles' | 'media'>(null);
  const exportAllJson = async () => {
    const data = await snapshot();
    download(new Blob([JSON.stringify({ app: 'heimat-und-werte-assistent', exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: 'application/json' }), `hwa-gesamtexport-${fileStamp()}.json`);
  };
  return (
    <>
      <Section title="Import" desc="Dateien werden vor dem Speichern auf Vollständigkeit, Fehler und Duplikate geprüft. Vorher entsteht automatisch ein Wiederherstellungspunkt.">
        <div className="row">
          <button className="btn" disabled={!can('import')} onClick={() => setImp('articles')}>
            <LuUpload /> Artikel
          </button>
          <button className="btn" disabled={!can('import')} onClick={() => setImp('contacts')}>
            <LuUpload /> Kontakte
          </button>
          <button className="btn" disabled={!can('import')} onClick={() => setImp('media')}>
            <LuUpload /> Medienartikel
          </button>
        </div>
        <p className="small muted">Formate: JSON, CSV (Semikolon oder Komma, UTF-8) und Excel (XLSX). Eine Datensicherung (ZIP) spielen Sie unter «Datensicherung» ein.</p>
      </Section>
      <Section title="Export" desc="Einzelne oder ausgewählte Datensätze exportieren Sie direkt in den Listen (Mehrfachauswahl oder Rechtsklick). Hier der gesamte Datenbestand:">
        <div className="row">
          <button className="btn" onClick={() => exportAllJson().catch(toastError)}>
            <LuDownload /> Gesamter Bestand als JSON
          </button>
          <button className="btn" onClick={() => exportBackup().then((r) => download(r.blob, r.name)).catch(toastError)}>
            <LuDownload /> Gesamter Bestand als ZIP (mit Dateien)
          </button>
          <a className="btn" href="#/statistik">
            Statistik als PDF/Excel
          </a>
        </div>
      </Section>
      {imp && <ImportDialog table={imp} onClose={() => setImp(null)} />}
    </>
  );
}

// ---------- Synchronisation ----------
function Sync() {
  const history = useLive<SyncEntry>('syncHistory').data.sort((a, b) => b.at.localeCompare(a.at));
  const conflicts = useLive<Conflict>('conflicts', (c) => !c.resolvedAt).data;
  const [name, setName] = useState(deviceName());
  const [pending, setPending] = useState<{ content: ArchiveContent; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const last = history.find((h) => h.kind === 'import' || h.kind === 'export');

  const onFile = async (fs: File[]) => {
    try {
      setPending({ content: await readArchive(fs[0]), file: fs[0] });
    } catch (e) {
      toastError(e);
    }
  };
  const doImport = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const s = await importSync(pending.content, pending.file.name);
      toast(`Synchronisiert: ${s.added} neu, ${s.updated} aktualisiert, ${s.conflicts} Konflikte, ${s.duplicates} Duplikate.`);
      setPending(null);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section
        title="Synchronisation zwischen Computern"
        desc={
          <>
            Ohne Server: Auf Computer A «Synchronisationsdatei erstellen», die ZIP-Datei (z. B. per USB-Stick oder Cloud-Ordner) auf Computer B übertragen und dort einlesen. Danach umgekehrt. Bestehende Daten werden <strong>zusammengeführt</strong>, nicht überschrieben. Widersprüche erscheinen unten als Konflikte.
          </>
        }
      >
        <div className="form-grid">
          <Field label="Name dieses Computers" help={`Geräte-ID ${deviceId().slice(0, 8)}…`} htmlFor="s-n">
            <input id="s-n" className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => (setDeviceName(name), toast('Gerätename gespeichert'))} />
          </Field>
          <div className="field">
            <span className="label">Letzte Synchronisation</span>
            <span>{last ? `${fmtDateTime(last.at)} (${last.kind === 'import' ? `Import von ${last.peerDeviceName}` : 'Export'})` : 'noch nie'}</span>
          </div>
        </div>
        <div className="row">
          <button className="btn primary" onClick={() => exportSync().then((r) => (download(r.blob, r.name), toast('Synchronisationsdatei erstellt'))).catch(toastError)}>
            <LuDownload /> Synchronisationsdatei erstellen
          </button>
        </div>
        <Dropzone accept=".zip" onFiles={onFile}>
          Synchronisationsdatei des anderen Computers (ZIP) hierher ziehen.
        </Dropzone>
      </Section>

      {conflicts.length > 0 && <Conflicts list={conflicts} />}

      <Section title="Synchronisationshistorie">
        {history.length ? (
          <table className="data">
            <thead>
              <tr>
                <th>Zeitpunkt</th>
                <th>Vorgang</th>
                <th>Gerät</th>
                <th className="right">Neu</th>
                <th className="right">Aktualisiert</th>
                <th className="right">Konflikte</th>
                <th className="right">Duplikate</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(0, 30).map((h) => (
                <tr key={h.id}>
                  <td className="nowrap">{fmtDateTime(h.at)}</td>
                  <td>{{ import: 'Import (Zusammenführung)', export: 'Export', backup: 'Datensicherung', restore: 'Wiederherstellung' }[h.kind]}</td>
                  <td>{h.peerDeviceName ?? 'dieser Computer'}</td>
                  <td className="right">{h.kind === 'import' ? h.added : '–'}</td>
                  <td className="right">{h.kind === 'import' ? h.updated : '–'}</td>
                  <td className="right">{h.kind === 'import' ? h.conflicts : '–'}</td>
                  <td className="right">{h.kind === 'import' ? h.duplicates : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Noch keine Vorgänge.</p>
        )}
      </Section>

      <Section title="Spätere Cloud-Synchronisation" desc="Die Datenhaltung ist bereits darauf vorbereitet (UUIDs, Zeitstempel, Grabsteine für Löschungen, Änderungsprotokoll, Drei-Wege-Abgleich). Eine automatische Synchronisation über Supabase erfordert ein Supabase-Projekt mit Anmeldung und serverseitigen Zugriffsregeln; sie ist noch nicht eingerichtet.">
        <span className="badge">nicht aktiv</span>
      </Section>

      {pending && (
        <Modal
          title="Synchronisationsdatei einlesen"
          onClose={() => !busy && setPending(null)}
          footer={
            <>
              <button className="btn" onClick={() => setPending(null)} disabled={busy}>
                Abbrechen
              </button>
              <button className="btn primary" onClick={doImport} disabled={busy || !can('import')}>
                {busy ? 'Wird zusammengeführt …' : 'Zusammenführen'}
              </button>
            </>
          }
        >
          <ArchiveSummary content={pending.content} />
          <p className="small muted">Vor der Zusammenführung wird automatisch ein Wiederherstellungspunkt angelegt. Lokale Daten werden nicht unkontrolliert überschrieben.</p>
        </Modal>
      )}
    </>
  );
}

function ArchiveSummary({ content }: { content: ArchiveContent }) {
  const m = content.manifest;
  return (
    <div className="stack small">
      <div>
        <strong>{m.kind === 'backup' ? 'Datensicherung' : 'Synchronisationsdatei'}</strong> von «{m.deviceName}», erstellt {fmtDateTime(m.createdAt)}
        {m.userName ? ` durch ${m.userName}` : ''} (App {m.appVersion}, Schema {m.schemaVersion})
      </div>
      <div className="row">
        {Object.entries(m.counts)
          .filter(([k]) => ['articles', 'contacts', 'media', 'drafts', 'users', 'files', 'changelog'].includes(k))
          .map(([k, v]) => (
            <span key={k} className="badge">
              {{ articles: 'Grundpositionen', contacts: 'Kontakte', media: 'Medien', drafts: 'Entwürfe', users: 'Benutzer', files: 'Dateien', changelog: 'Protokoll' }[k]}: {v}
            </span>
          ))}
      </div>
      {content.warnings.length > 0 && (
        <div className="alert warn">
          <LuTriangleAlert aria-hidden />
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {content.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const HIDE_FIELDS = new Set(['id', 'createdAt', 'createdBy', 'updatedBy', 'blob']);
const FIELD_LABEL: Record<string, string> = { title: 'Titel', name: 'Name', email: 'E-Mail', body: 'Text', status: 'Status', state: 'Bearbeitungsstand', group: 'Gruppe', url: 'Adresse', notes: 'Bemerkung', active: 'Aktiv', tags: 'Schlagwörter', source: 'Quelle', subject: 'Betreff', salutation: 'Anrede', closing: 'Gruss', sender: 'Absender', recipientIds: 'Empfänger', articleIds: 'Grundpositionen', limit: 'Limit', role: 'Rolle', settings: 'Einstellungen', deletedAt: 'Gelöscht', archivedAt: 'Archiviert', purgedAt: 'Endgültig gelöscht', updatedAt: 'Geändert' };
const diffKeys = (c: Conflict) =>
  [...new Set([...Object.keys(c.local ?? {}), ...Object.keys(c.remote)])]
    .filter((k) => !HIDE_FIELDS.has(k) && JSON.stringify(c.local?.[k] ?? null) !== JSON.stringify(c.remote[k] ?? null))
    .sort((a, b) => (a === 'updatedAt' ? 1 : b === 'updatedAt' ? -1 : 0));
const fmtVal = (k: string, v: unknown) => (v === undefined || v === null || v === '' ? '–' : k.endsWith('At') ? fmtDateTime(v as string) : typeof v === 'string' ? v.slice(0, 200) : JSON.stringify(v).slice(0, 200));
function Conflicts({ list }: { list: Conflict[] }) {
  const run = (c: Conflict, ch: 'lokal' | 'import' | 'beide') => resolveConflict(c, ch).then(() => toast('Konflikt gelöst')).catch(toastError);
  return (
    <Section title={`Konflikte (${list.length})`} desc="Diese Datensätze wurden auf beiden Computern unterschiedlich geändert oder sind als Duplikat erkannt worden. Bitte entscheiden Sie.">
      {list.map((c) => (
        <div key={c.id} className="card card-pad stack" style={{ boxShadow: 'none' }}>
          <div className="row">
            <strong style={{ flex: 1 }}>{String(c.remote.title ?? c.remote.name ?? c.remote.url ?? c.recordId)}</strong>
            <span className="badge warn">{c.kind === 'duplikat' ? 'Duplikat' : 'Widersprüchliche Änderung'}</span>
          </div>
          <div className="diff">
            <strong>Feld</strong>
            <strong>Dieser Computer</strong>
            <strong>Importiert ({c.peerDeviceName ?? 'anderer Computer'})</strong>
            {diffKeys(c).map((k) => (
              <div key={k} style={{ display: 'contents' }}>
                <span>{FIELD_LABEL[k] ?? k}</span>
                <span style={{ overflowWrap: 'anywhere' }}>{fmtVal(k, c.local?.[k])}</span>
                <span style={{ overflowWrap: 'anywhere' }}>{fmtVal(k, c.remote[k])}</span>
              </div>
            ))}
          </div>
          <div className="row">
            <button className="btn sm" disabled={!can('edit')} onClick={() => run(c, 'lokal')}>
              Diese Fassung behalten
            </button>
            <button className="btn sm" disabled={!can('edit')} onClick={() => run(c, 'import')}>
              Importierte übernehmen
            </button>
            {c.store !== 'users' && (
              <button className="btn sm" disabled={!can('edit')} onClick={() => run(c, 'beide')}>
                Beide behalten
              </button>
            )}
          </div>
        </div>
      ))}
    </Section>
  );
}

// ---------- Datensicherung ----------
function Backup() {
  const [last] = useSetting<string | null>('lastBackupAt', null);
  const [pending, setPending] = useState<ArchiveContent | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Section
        title="Datensicherung"
        desc="Eine Sicherung enthält sämtliche Daten und zugehörigen Dateien (Bilder) als ZIP-Datei. Bewahren Sie sie ausserhalb dieses Computers auf (USB-Stick, Cloud-Ordner). Die Wiederherstellung ersetzt den gesamten Datenbestand – im Unterschied zur Synchronisation, die zusammenführt."
      >
        <div className="row">
          <span>
            Letzte Sicherung: <strong>{last ? fmtDateTime(last) : 'noch nie'}</strong>
          </span>
        </div>
        <div className="row">
          <button className="btn primary" onClick={() => exportBackup().then((r) => (download(r.blob, r.name), toast('Datensicherung erstellt'))).catch(toastError)}>
            <LuDownload /> Datensicherung jetzt erstellen
          </button>
        </div>
      </Section>
      <Section title="Wiederherstellen / Übertragung auf neuen Computer" desc="Auf dem neuen Computer den Programmordner inkl. helper/users.json und helper/config.json kopieren, Helfer starten, anmelden und hier die Sicherung laden. Vorher wird automatisch ein Wiederherstellungspunkt angelegt.">
        <Dropzone
          accept=".zip"
          onFiles={async (fs) => {
            try {
              setPending(await readArchive(fs[0]));
            } catch (e) {
              toastError(e);
            }
          }}
        >
          Datensicherung (ZIP) hierher ziehen.
        </Dropzone>
      </Section>
      {pending && (
        <Modal
          title="Datensicherung wiederherstellen"
          onClose={() => !busy && setPending(null)}
          footer={
            <>
              <button className="btn" onClick={() => setPending(null)} disabled={busy}>
                Abbrechen
              </button>
              <button
                className="btn danger solid"
                disabled={busy || !can('restore')}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await restoreBackup(pending);
                    toast('Datensicherung wiederhergestellt');
                    setPending(null);
                    setTimeout(() => location.reload(), 600);
                  } catch (e) {
                    toastError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Alle Daten ersetzen
              </button>
            </>
          }
        >
          <ArchiveSummary content={pending} />
          <div className="alert warn small" style={{ marginTop: 12 }}>
            <LuTriangleAlert aria-hidden />
            <div>Der aktuelle Datenbestand wird ersetzt. Das Änderungsprotokoll bleibt vollständig erhalten. Sie können über Einstellungen › Datenbank zum vorherigen Stand zurückkehren.{!can('restore') && ' Nur Administratoren dürfen wiederherstellen.'}</div>
          </div>
        </Modal>
      )}
    </>
  );
}

// ---------- Datenbank ----------
function Database() {
  const points = useLive<RestorePoint>('restorePoints').data.sort((a, b) => b.at.localeCompare(a.at));
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [check, setCheck] = useState<string[] | null>(null);
  useEffect(() => {
    snapshot().then((d) => setCounts(countsOf(d)));
    storageEstimate().then(setEst);
  }, [points.length]);
  const integrity = async () => {
    const d = await snapshot();
    const issues: string[] = [];
    const ids = new Set<string>();
    for (const [k, arr] of Object.entries(d)) for (const r of arr as { id: string }[]) {
      if (ids.has(`${k}:${r.id}`)) issues.push(`Doppelte ID in ${k}: ${r.id}`);
      ids.add(`${k}:${r.id}`);
    }
    const art = new Set(d.articles.map((a) => a.id));
    const med = new Set(d.media.map((m) => m.id));
    d.drafts.filter((x) => !x.purgedAt).forEach((x) => {
      x.articleIds?.filter((a) => !art.has(a)).forEach(() => issues.push(`Entwurf «${x.title}» verweist auf einen fehlenden Artikel.`));
      if (x.mediaId && !med.has(x.mediaId)) issues.push(`Entwurf «${x.title}» verweist auf einen fehlenden Medienartikel.`);
    });
    setCheck(issues);
  };
  return (
    <>
      <Section title="Datenbank" desc="Lokale IndexedDB-Datenbank in diesem Browser. Jeder Datensatz hat eine eindeutige UUID.">
        <div className="row">
          {Object.entries(counts)
            .filter(([k]) => k !== 'settings')
            .map(([k, v]) => (
              <span key={k} className="badge">
                {k}: {v}
              </span>
            ))}
        </div>
        <div className="small muted">
          Schema-Version {SCHEMA_VERSION}
          {est ? ` · belegt ${fmtBytes(est.usage)} von ${fmtBytes(est.quota)}` : ''}
        </div>
        <div className="row">
          <button className="btn" onClick={() => integrity().catch(toastError)}>
            Integrität prüfen
          </button>
          <button className="btn" disabled={!can('restore')} onClick={() => createRestorePoint('Manuell').then(() => toast('Wiederherstellungspunkt angelegt')).catch(toastError)}>
            Wiederherstellungspunkt anlegen
          </button>
        </div>
        {check && (check.length ? <div className="alert warn small">{check.slice(0, 20).join(' · ')}</div> : <div className="alert ok small">Keine Probleme gefunden.</div>)}
      </Section>
      <Section title="Wiederherstellungspunkte" desc="Werden automatisch vor Import, Synchronisation, Wiederherstellung und endgültigem Löschen angelegt (die letzten 5).">
        {points.length ? (
          <table className="data">
            <tbody>
              {points.map((p) => (
                <tr key={p.id}>
                  <td className="nowrap">{fmtDateTime(p.at)}</td>
                  <td>{p.reason}</td>
                  <td className="small muted">{p.userName}</td>
                  <td className="right">
                    <button
                      className="btn sm"
                      disabled={!can('restore')}
                      onClick={async () => {
                        if (await confirmDialog({ title: 'Zu diesem Stand zurückkehren?', text: `Die Daten werden auf den Stand vom ${fmtDateTime(p.at)} zurückgesetzt. Der aktuelle Stand wird vorher als neuer Punkt gesichert. Das Änderungsprotokoll bleibt vollständig.`, confirm: 'Zurückkehren', danger: true })) {
                          await applyRestorePoint(p.id).catch(toastError);
                          toast('Stand wiederhergestellt');
                        }
                      }}
                    >
                      <LuRotateCcw /> Zurückkehren
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Noch keine Wiederherstellungspunkte.</p>
        )}
      </Section>
    </>
  );
}

// ---------- Datenschutz ----------
function Privacy() {
  return (
    <Section title="Datenschutz">
      <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
        <li>Alle Anwendungsdaten liegen ausschliesslich lokal in diesem Browser (IndexedDB). GitHub Pages liefert nur das Programm aus und speichert keine Daten.</li>
        <li>Es gibt keine automatischen KI-Funktionen und keine Verbindungen zu KI-Diensten. Beim halbautomatischen Chat-Weg kopieren Sie Texte selbst.</li>
        <li>Zugangsdaten für Gmail und LinkedIn liegen nur in der Konfigurationsdatei des lokalen Helfers auf Ihrem Computer – nie im Programm oder im Repository.</li>
        <li>Keine Tracking- oder Analysedienste, keine externen Schriften.</li>
        <li>Datensicherungen und Synchronisationsdateien enthalten alle Daten im Klartext. Bewahren Sie sie sicher auf.</li>
      </ul>
      <hr />
      <h3>Alle Daten auf diesem Computer löschen</h3>
      <p className="small muted">Löscht die lokale Datenbank vollständig. Bitte vorher eine Datensicherung erstellen.</p>
      <div>
        <button
          className="btn danger"
          disabled={!can('restore')}
          onClick={async () => {
            if (!(await confirmDialog({ title: 'Alle Daten löschen?', text: 'Sämtliche Daten dieses Computers werden unwiderruflich gelöscht. Haben Sie eine aktuelle Datensicherung?', confirm: 'Alles löschen', danger: true }))) return;
            if (!(await confirmDialog({ title: 'Wirklich löschen?', text: 'Letzte Bestätigung: Dieser Schritt kann nicht rückgängig gemacht werden.', confirm: 'Endgültig löschen', danger: true }))) return;
            const d = await db.openDb();
            d.close();
            indexedDB.deleteDatabase(db.DB_NAME);
            localStorage.clear();
            location.reload();
          }}
        >
          <LuTrash2 /> Alle Daten löschen
        </button>
      </div>
    </Section>
  );
}

function Info() {
  const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
  const built = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '';
  return (
    <Section title="Anwendungsversion">
      <table className="data">
        <tbody>
          <tr>
            <td>Version</td>
            <td>
              <strong>{version}</strong>
            </td>
          </tr>
          <tr>
            <td>Erstellt</td>
            <td>{fmtDateTime(built)}</td>
          </tr>
          <tr>
            <td>Datenbank-Schema</td>
            <td>{SCHEMA_VERSION}</td>
          </tr>
          <tr>
            <td>Gerät</td>
            <td>
              {deviceName()} ({deviceId().slice(0, 8)}…)
            </td>
          </tr>
        </tbody>
      </table>
      <p className="small muted">Änderungen siehe CHANGELOG.md im Projekt.</p>
    </Section>
  );
}
