import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LuArrowDown, LuArrowUp, LuColumns3, LuSearch } from 'react-icons/lu';
import { session } from '../lib/repo';
import { save } from '../lib/repo';
import type { User } from '../lib/types';
import { Modal, openContextMenu, type MenuItem } from './ui';

export interface Col<T> {
  key: string;
  label: string;
  render: (r: T) => ReactNode;
  sort?: (r: T) => string | number;
  search?: (r: T) => string;
  width?: number | string;
  defaultHidden?: boolean;
  align?: 'right';
}

export interface DataTableProps<T extends { id: string }> {
  id: string; // für gespeicherte Spaltenauswahl
  rows: T[];
  columns: Col<T>[];
  filters?: ReactNode;
  toolbarRight?: ReactNode;
  bulk?: (sel: T[], clear: () => void) => ReactNode;
  menu?: (r: T) => MenuItem[];
  onOpen?: (r: T) => void;
  empty?: ReactNode;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  pageSize?: number;
}

/** Tabelle mit Suche, Sortierung, Mehrfachauswahl, Kontextmenü und anpassbaren Spalten. */
export function DataTable<T extends { id: string }>(p: DataTableProps<T>) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(p.initialSort ?? { key: p.columns[0].key, dir: 'asc' as const });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(p.pageSize ?? 100);
  const [colDlg, setColDlg] = useState(false);
  const stored = session.user?.settings.columns?.[p.id];
  const [visible, setVisible] = useState<string[]>(stored ?? p.columns.filter((c) => !c.defaultHidden).map((c) => c.key));
  const lastClicked = useRef<number | null>(null);

  useEffect(() => {
    // Auswahl bereinigen, wenn Zeilen verschwinden
    setSel((s) => new Set([...s].filter((id) => p.rows.some((r) => r.id === id))));
  }, [p.rows]);

  const cols = p.columns.filter((c) => visible.includes(c.key));
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let rows = p.rows;
    if (needle) {
      rows = rows.filter((r) =>
        p.columns.some((c) => {
          const v = c.search ? c.search(r) : c.sort ? String(c.sort(r)) : '';
          return v.toLowerCase().includes(needle);
        }),
      );
    }
    const col = p.columns.find((c) => c.key === sort.key);
    if (col?.sort) {
      const f = col.sort;
      rows = [...rows].sort((a, b) => {
        const x = f(a);
        const y = f(b);
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'de-CH', { numeric: true });
        return sort.dir === 'asc' ? r : -r;
      });
    }
    return rows;
  }, [p.rows, p.columns, q, sort]);

  const shown = filtered.slice(0, limit);
  const selRows = filtered.filter((r) => sel.has(r.id));
  const allSel = shown.length > 0 && shown.every((r) => sel.has(r.id));
  const clear = () => setSel(new Set());

  const toggle = (id: string, idx: number, shift: boolean) => {
    setSel((s) => {
      const n = new Set(s);
      if (shift && lastClicked.current !== null) {
        const [a, b] = [lastClicked.current, idx].sort((x, y) => x - y);
        shown.slice(a, b + 1).forEach((r) => n.add(r.id));
      } else if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    lastClicked.current = idx;
  };

  const saveCols = async (v: string[]) => {
    setVisible(v);
    const u = session.user;
    if (u) {
      const next: User = { ...u, settings: { ...u.settings, columns: { ...(u.settings.columns ?? {}), [p.id]: v } } };
      session.setUser(next);
      try {
        await save<User>('users', next, { perm: 'edit', note: 'Spaltenansicht' });
      } catch {
        /* Leserechte: Ansicht nur für diese Sitzung */
      }
    }
  };

  return (
    <div className="card">
      <div className="toolbar">
        <label className="sr-only" htmlFor={`${p.id}-q`}>
          Tabelle durchsuchen
        </label>
        <div style={{ position: 'relative' }} className="search">
          <LuSearch style={{ position: 'absolute', left: 10, top: 10, color: 'var(--muted)' }} aria-hidden />
          <input id={`${p.id}-q`} className="input" style={{ paddingLeft: 32, width: '100%' }} placeholder="Suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {p.filters}
        <div style={{ marginLeft: 'auto' }} className="row">
          {p.toolbarRight}
          <button className="btn sm" onClick={() => setColDlg(true)} title="Spalten anpassen">
            <LuColumns3 /> Spalten
          </button>
        </div>
      </div>
      {p.bulk && selRows.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Aktionen für Auswahl">
          <strong>{selRows.length} ausgewählt</strong>
          {p.bulk(selRows, clear)}
          <button className="btn sm" onClick={clear} style={{ marginLeft: 'auto' }}>
            Auswahl aufheben
          </button>
        </div>
      )}
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              {p.bulk && (
                <th className="check-col">
                  <input
                    type="checkbox"
                    aria-label="Alle sichtbaren auswählen"
                    checked={allSel}
                    onChange={() => setSel(allSel ? new Set() : new Set(shown.map((r) => r.id)))}
                  />
                </th>
              )}
              {cols.map((c) => (
                <th key={c.key} style={{ width: c.width, textAlign: c.align }} aria-sort={sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sort ? (
                    <button onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === 'asc' ? 'desc' : 'asc' }))}>
                      {c.label}
                      {sort.key === c.key && (sort.dir === 'asc' ? <LuArrowUp aria-hidden /> : <LuArrowDown aria-hidden />)}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr
                key={r.id}
                aria-selected={sel.has(r.id)}
                onContextMenu={p.menu ? (e) => openContextMenu(e, p.menu!(r)) : undefined}
                onDoubleClick={p.onOpen ? () => p.onOpen!(r) : undefined}
              >
                {p.bulk && (
                  <td className="check-col">
                    <input type="checkbox" aria-label="Zeile auswählen" checked={sel.has(r.id)} onChange={() => undefined} onClick={(e) => toggle(r.id, i, e.shiftKey)} />
                  </td>
                )}
                {cols.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align }}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && <div>{p.empty ?? <div className="empty">Keine Einträge gefunden.</div>}</div>}
      </div>
      <div className="table-foot">
        <span>
          {filtered.length === p.rows.length ? `${p.rows.length} Einträge` : `${filtered.length} von ${p.rows.length} Einträgen`}
          {p.menu && ' · Rechtsklick für Aktionen'}
        </span>
        {filtered.length > limit && (
          <button className="btn sm" onClick={() => setLimit((l) => l + 200)}>
            Weitere anzeigen
          </button>
        )}
      </div>
      {colDlg && (
        <Modal title="Spalten anpassen" onClose={() => setColDlg(false)} footer={<button className="btn primary" onClick={() => setColDlg(false)}>Fertig</button>}>
          <div className="stack">
            {p.columns.map((c) => (
              <label className="check" key={c.key}>
                <input
                  type="checkbox"
                  checked={visible.includes(c.key)}
                  disabled={visible.length === 1 && visible.includes(c.key)}
                  onChange={(e) => saveCols(e.target.checked ? p.columns.filter((x) => x.key === c.key || visible.includes(x.key)).map((x) => x.key) : visible.filter((k) => k !== c.key))}
                />
                {c.label}
              </label>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
