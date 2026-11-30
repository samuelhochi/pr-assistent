import { useEffect, useState } from 'react';
import { LuArchive, LuFileDown, LuFileSpreadsheet, LuPencil, LuPlus, LuRefreshCw, LuTrash2, LuUsers } from 'react-icons/lu';
import { listSources, syncContacts, type SourceList } from '../lib/sources';
import { DataTable } from '../components/DataTable';
import { useLive, useRoute } from '../components/hooks';
import { confirmDialog, Empty, Field, Modal, toast, toastError } from '../components/ui';
import * as db from '../lib/db';
import { exportCsv, exportJson, exportXlsx, EXPORT_COLUMNS } from '../lib/dataio';
import { archive, bulkPatch, can, isActive, isLive, save, trash } from '../lib/repo';
import type { Contact } from '../lib/types';
import { download, fileStamp, fmtDateTime } from '../lib/util';
import { validateContact } from '../lib/validate';

export function ContactsPage() {
  const { params } = useRoute();
  const contacts = useLive<Contact>('contacts', isActive);
  const [edit, setEdit] = useState<Partial<Contact> | null>(null);
  const [src, setSrc] = useState<SourceList | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listSources().then(setSrc).catch(() => setSrc(null));
  }, []);
  const listFile = src?.folders.kontakte.files.find((f) => f.name.toLowerCase().endsWith('.xlsx'));
  const refresh = async () => {
    setBusy(true);
    try {
      const l = await listSources();
      setSrc(l);
      const r = await syncContacts(l);
      if (!r.file) toast('Keine Excel-Datei im Ordner «E-Mail-Versand-Liste» gefunden.', 'err');
      else toast(`Versandliste «${r.file}»: ${r.added} neu, ${r.updated} geändert, ${r.unchanged} unverändert${r.removed ? `, ${r.removed} deaktiviert` : ''}.`);
      r.errors.forEach((e) => toast(e, 'info'));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const [group, setGroup] = useState('');
  const [groupDlg, setGroupDlg] = useState<Contact[] | null>(null);
  const groups = [...new Set(contacts.data.map((c) => c.group))].sort();

  useEffect(() => {
    if (params.get('neu') === '1' && can('edit')) setEdit({});
    const id = params.get('id');
    if (id && contacts.data.length) {
      const c = contacts.data.find((x) => x.id === id);
      if (c) setEdit(c);
    }
  }, [params, contacts.data.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = contacts.data.filter((c) => !group || c.group === group);
  const exp = async (r: Contact[], fmt: 'csv' | 'xlsx' | 'json') => {
    const n = `kontakte-${fileStamp()}`;
    if (fmt === 'csv') download(exportCsv(r, EXPORT_COLUMNS.contacts), `${n}.csv`);
    if (fmt === 'xlsx') download(await exportXlsx(r, EXPORT_COLUMNS.contacts, 'Kontakte'), `${n}.xlsx`);
    if (fmt === 'json') download(exportJson(r, 'contacts'), `${n}.json`);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Kontakte</h1>
          <div className="sub">E-Mail-Versandliste. Quelle ist die Excel-Liste im Quellenordner; Gruppen entsprechen Tabellenblatt und Kategorie.</div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setEdit({})} disabled={!can('edit')} title="Zusätzlicher Kontakt nur in der App (nicht in der Excel-Liste)">
            <LuPlus /> Zusätzlicher Kontakt
          </button>
          <button className="btn primary" onClick={refresh} disabled={busy || !can('edit')}>
            <LuRefreshCw /> {busy ? 'Lese Liste …' : 'Aus Versandliste aktualisieren'}
          </button>
        </div>
      </div>
      <section className="card card-pad row" style={{ marginBottom: 16 }}>
        <LuFileSpreadsheet aria-hidden />
        <span className="mono small" style={{ flex: 1, overflowWrap: 'anywhere' }}>
          {listFile ? `${src?.folders.kontakte.path}\\${listFile.name}` : src ? 'Keine Excel-Datei im Ordner «E-Mail-Versand-Liste».' : 'Quellenordner nur mit laufendem Helfer lesbar.'}
        </span>
        <span className="small muted">
          {contacts.data.filter((c) => c.sourceFile && c.active).length} aus der Liste · {contacts.data.filter((c) => !c.sourceFile).length} zusätzlich
        </span>
      </section>
      <DataTable<Contact>
        id="contacts"
        rows={rows}
        initialSort={{ key: 'name', dir: 'asc' }}
        onOpen={(c) => setEdit(c)}
        filters={
          <select className="select" aria-label="Gruppe filtern" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Alle Gruppen</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        }
        toolbarRight={
          <button className="btn sm" onClick={() => exp(rows, 'xlsx')} disabled={!rows.length}>
            <LuFileDown /> Excel
          </button>
        }
        columns={[
          { key: 'org', label: 'Organisation', defaultHidden: true, sort: (c) => c.organisation ?? '', render: (c) => <span className="small">{c.organisation || '–'}</span> },
          { key: 'src', label: 'Quelle', defaultHidden: true, sort: (c) => (c.sourceFile ? 1 : 0), render: (c) => (c.sourceFile ? <span className="badge">Versandliste</span> : <span className="badge info">nur App</span>) },
          { key: 'name', label: 'Name', sort: (c) => c.name, search: (c) => `${c.name} ${c.email} ${c.group} ${c.notes ?? ''}`, render: (c) => <span className="cell-main" onClick={() => setEdit(c)}>{c.name}</span> },
          { key: 'email', label: 'E-Mail', sort: (c) => c.email, render: (c) => <a href={`mailto:${c.email}`}>{c.email}</a> },
          { key: 'group', label: 'Gruppe', sort: (c) => c.group, render: (c) => <span className="badge">{c.group}</span> },
          { key: 'active', label: 'Aktiv', sort: (c) => (c.active ? 1 : 0), render: (c) => (c.active ? <span className="badge ok">aktiv</span> : <span className="badge">inaktiv</span>) },
          { key: 'notes', label: 'Bemerkung', defaultHidden: true, sort: (c) => c.notes ?? '', render: (c) => <span className="small truncate">{c.notes || '–'}</span> },
          { key: 'upd', label: 'Geändert', defaultHidden: true, sort: (c) => c.updatedAt, render: (c) => <span className="small nowrap">{fmtDateTime(c.updatedAt)}</span> },
        ]}
        menu={(c) => [
          { label: 'Bearbeiten', icon: <LuPencil />, run: () => setEdit(c) },
          { label: c.active ? 'Deaktivieren' : 'Aktivieren', run: () => save<Contact>('contacts', { ...c, active: !c.active }).catch(toastError), disabled: !can('edit') || !!c.sourceFile },
          { label: 'Archivieren', icon: <LuArchive />, run: () => archive('contacts', [c.id]).catch(toastError), disabled: !can('edit') || !!c.sourceFile },
          { label: 'In den Papierkorb', icon: <LuTrash2 />, danger: true, sep: true, run: () => trash('contacts', [c.id]).then(() => toast('In den Papierkorb gelegt')).catch(toastError), disabled: !can('delete') || !!c.sourceFile },
        ]}
        bulk={(sel, clear) => (
          <>
            {sel.every((c) => !c.sourceFile) && (
              <>
                <button className="btn sm" disabled={!can('edit')} onClick={() => setGroupDlg(sel)}>
                  Gruppe ändern
                </button>
                <button className="btn sm" disabled={!can('edit')} onClick={() => bulkPatch<Contact>('contacts', sel.map((c) => c.id), { active: true }).then(clear).catch(toastError)}>
                  Aktivieren
                </button>
                <button className="btn sm" disabled={!can('edit')} onClick={() => bulkPatch<Contact>('contacts', sel.map((c) => c.id), { active: false }).then(clear).catch(toastError)}>
                  Deaktivieren
                </button>
              </>
            )}
            <button className="btn sm" onClick={() => exp(sel, 'csv')}>
              CSV
            </button>
            <button className="btn sm" onClick={() => exp(sel, 'xlsx')}>
              Excel
            </button>
            <button
              className="btn sm"
              disabled={!can('delete') || sel.some((c) => !!c.sourceFile)}
              title={sel.some((c) => !!c.sourceFile) ? 'Kontakte aus der Versandliste werden in der Excel-Datei gelöscht' : undefined}
              onClick={async () => {
                if (await confirmDialog({ title: 'In den Papierkorb legen?', text: `${sel.length} Kontakte werden in den Papierkorb gelegt.`, confirm: 'In den Papierkorb', danger: true })) {
                  await trash('contacts', sel.map((c) => c.id)).catch(toastError);
                  clear();
                }
              }}
            >
              <LuTrash2 /> Löschen
            </button>
          </>
        )}
        empty={
          <Empty icon={<LuUsers />} title="Noch keine Kontakte">
            Legen Sie die Excel-Versandliste in den Ordner «Quellenordner\E-Mail-Versand-Liste» und klicken Sie «Aus Versandliste aktualisieren».
          </Empty>
        }
      />
      {edit && <ContactDialog value={edit} groups={groups} onClose={() => setEdit(null)} />}
      {groupDlg && <GroupDialog sel={groupDlg} groups={groups} onClose={() => setGroupDlg(null)} />}
    </div>
  );
}

function GroupDialog({ sel, groups, onClose }: { sel: Contact[]; groups: string[]; onClose: () => void }) {
  const [g, setG] = useState(groups[0] ?? 'Allgemein');
  return (
    <Modal
      title={`Gruppe für ${sel.length} Kontakte`}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={!g.trim()} onClick={() => bulkPatch<Contact>('contacts', sel.map((c) => c.id), { group: g.trim() }).then(() => (toast('Gruppe geändert'), onClose())).catch(toastError)}>
          Übernehmen
        </button>
      }
    >
      <Field label="Gruppe" help="Bestehende wählen oder neue eingeben" htmlFor="g-n">
        <input id="g-n" className="input" list="groups" value={g} onChange={(e) => setG(e.target.value)} />
        <datalist id="groups">
          {groups.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      </Field>
    </Modal>
  );
}

function ContactDialog({ value, groups, onClose }: { value: Partial<Contact>; groups: string[]; onClose: () => void }) {
  const [f, setF] = useState({ name: value.name ?? '', email: value.email ?? '', group: value.group ?? groups[0] ?? 'Allgemein', notes: value.notes ?? '', active: value.active ?? true });
  const [err, setErr] = useState<Record<string, string>>({});
  const ro = !can('edit') || !!value.sourceFile;
  const submit = async () => {
    const e = validateContact(f);
    if (!e.email) {
      const dup = (await db.all<Contact>('contacts')).find((c) => isLive(c) && c.id !== value.id && c.email.toLowerCase() === f.email.trim().toLowerCase());
      if (dup) e.email = `Diese Adresse gehört bereits zu «${dup.name}».`;
    }
    setErr(e);
    if (Object.keys(e).length) return;
    await save<Contact>('contacts', { ...value, name: f.name.trim(), email: f.email.trim().toLowerCase(), group: f.group.trim() || 'Allgemein', notes: f.notes.trim(), active: f.active });
    toast(value.id ? 'Kontakt gespeichert' : 'Kontakt hinzugefügt');
    onClose();
  };
  return (
    <Modal
      title={value.id ? 'Kontakt bearbeiten' : 'Kontakt hinzufügen'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {ro ? 'Schliessen' : 'Abbrechen'}
          </button>
          {!ro && (
            <button className="btn primary" onClick={() => submit().catch(toastError)}>
              Speichern
            </button>
          )}
        </>
      }
    >
      {value.sourceFile && (
        <div className="alert info small" style={{ marginBottom: 12 }}>
          Aus der Versandliste «{value.sourceFile}». Änderungen bitte in der Excel-Datei vornehmen.
        </div>
      )}
      <div className="form-grid">
        <Field label="Name" className="full" error={err.name} htmlFor="c-n">
          <input id="c-n" className="input" readOnly={ro} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-invalid={!!err.name} autoComplete="off" />
        </Field>
        <Field label="E-Mail" className="full" error={err.email} htmlFor="c-e">
          <input id="c-e" className="input" readOnly={ro} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-invalid={!!err.email} autoComplete="off" />
        </Field>
        <Field label="Gruppe" htmlFor="c-g">
          <input id="c-g" className="input" readOnly={ro} list="c-groups" value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} />
          <datalist id="c-groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </Field>
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <label className="check">
            <input type="checkbox" disabled={ro} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Aktiv (als Empfänger wählbar)
          </label>
        </div>
        <Field label="Bemerkung" className="full" htmlFor="c-b">
          <textarea id="c-b" className="textarea" readOnly={ro} rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
