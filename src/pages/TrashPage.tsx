import { useState } from 'react';
import { LuArchive, LuRotateCcw, LuTrash2 } from 'react-icons/lu';
import { DataTable } from '../components/DataTable';
import { useLive } from '../components/hooks';
import { confirmDialog, Empty, toast, toastError } from '../components/ui';
import type { StoreName } from '../lib/db';
import { can, labelOf, purge, restore, unarchive } from '../lib/repo';
import type { BaseRecord } from '../lib/types';
import { fmtDateTime } from '../lib/util';

const STORES: { s: StoreName; label: string }[] = [
  { s: 'drafts', label: 'Entwurf' },
  { s: 'newsPlans', label: 'Geplanter Versand' },
  { s: 'socialAccounts', label: 'Social-Media-Account' },
  { s: 'articles', label: 'Grundposition' },
  { s: 'contacts', label: 'Kontakt' },
  { s: 'media', label: 'Medienartikel' },
  { s: 'users', label: 'Benutzer' },
];

type Row = BaseRecord & { _store: StoreName; _label: string; _kind: string };

function useAll(pred: (r: BaseRecord) => boolean): Row[] {
  const lists = STORES.map(({ s, label }) => ({ s, label, data: useLive<BaseRecord>(s, pred).data })); // eslint-disable-line react-hooks/rules-of-hooks
  return lists.flatMap(({ s, label, data }) => data.map((r) => ({ ...r, _store: s, _label: labelOf(s, r as never), _kind: label })));
}

export function TrashPage() {
  const [tab, setTab] = useState<'papierkorb' | 'archiv'>('papierkorb');
  const trash = useAll((r) => !!r.deletedAt && !r.purgedAt);
  const archived = useAll((r) => !!r.archivedAt && !r.deletedAt && !r.purgedAt);
  const rows = tab === 'papierkorb' ? trash : archived;

  const group = (sel: Row[]) => {
    const m = new Map<StoreName, string[]>();
    sel.forEach((r) => m.set(r._store, [...(m.get(r._store) ?? []), r.id]));
    return m;
  };
  const doRestore = async (sel: Row[]) => {
    for (const [s, ids] of group(sel)) await (tab === 'papierkorb' ? restore(s, ids) : unarchive(s, ids));
    toast(`${sel.length} wiederhergestellt`);
  };
  const doPurge = async (sel: Row[]) => {
    if (!(await confirmDialog({ title: 'Endgültig löschen?', text: <p>{sel.length} Einträge werden endgültig gelöscht. Vorher wird automatisch ein Wiederherstellungspunkt angelegt (Einstellungen › Datenbank).</p>, confirm: 'Endgültig löschen', danger: true }))) return;
    for (const [s, ids] of group(sel)) await purge(s, ids);
    toast(`${sel.length} endgültig gelöscht`);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Archiv & Papierkorb</h1>
          <div className="sub">Archivierte Einträge sind ausgeblendet, aber vollständig erhalten. Gelöschte Einträge liegen im Papierkorb, bis Sie sie endgültig löschen.</div>
        </div>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'papierkorb'} onClick={() => setTab('papierkorb')}>
          Papierkorb ({trash.length})
        </button>
        <button role="tab" aria-selected={tab === 'archiv'} onClick={() => setTab('archiv')}>
          Archiv ({archived.length})
        </button>
      </div>
      <DataTable<Row>
        key={tab}
        id={`trash-${tab}`}
        rows={rows}
        initialSort={{ key: 'when', dir: 'desc' }}
        columns={[
          { key: 'label', label: 'Eintrag', sort: (r) => r._label, render: (r) => <strong>{r._label}</strong> },
          { key: 'kind', label: 'Art', sort: (r) => r._kind, render: (r) => <span className="badge">{r._kind}</span> },
          { key: 'when', label: tab === 'papierkorb' ? 'Gelöscht' : 'Archiviert', sort: (r) => (tab === 'papierkorb' ? r.deletedAt : r.archivedAt) ?? '', render: (r) => <span className="small nowrap">{fmtDateTime(tab === 'papierkorb' ? r.deletedAt : r.archivedAt)}</span> },
        ]}
        menu={(r) => [
          { label: tab === 'papierkorb' ? 'Wiederherstellen' : 'Aus dem Archiv holen', icon: <LuRotateCcw />, run: () => doRestore([r]).catch(toastError), disabled: !can(tab === 'papierkorb' ? 'delete' : 'edit') },
          { label: 'Endgültig löschen', icon: <LuTrash2 />, danger: true, sep: true, run: () => doPurge([r]).catch(toastError), disabled: tab !== 'papierkorb' || !can('delete') },
        ]}
        bulk={(sel, clear) => (
          <>
            <button className="btn sm" onClick={() => doRestore(sel).then(clear).catch(toastError)}>
              <LuRotateCcw /> {tab === 'papierkorb' ? 'Wiederherstellen' : 'Aus dem Archiv holen'}
            </button>
            {tab === 'papierkorb' && (
              <button className="btn sm" disabled={!can('delete')} onClick={() => doPurge(sel).then(clear).catch(toastError)}>
                <LuTrash2 /> Endgültig löschen
              </button>
            )}
          </>
        )}
        empty={<Empty icon={tab === 'papierkorb' ? <LuTrash2 /> : <LuArchive />} title={tab === 'papierkorb' ? 'Der Papierkorb ist leer' : 'Das Archiv ist leer'} />}
      />
    </div>
  );
}
