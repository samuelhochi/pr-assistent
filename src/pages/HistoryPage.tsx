import { useMemo, useState } from 'react';
import { LuFileDown } from 'react-icons/lu';
import { useLive } from '../components/hooks';
import { Empty, Modal } from '../components/ui';
import { exportCsv } from '../lib/dataio';
import type { ChangeEntry, User } from '../lib/types';
import { download, fileStamp, fmtDateTime } from '../lib/util';

const STORE_LABEL: Record<string, string> = { drafts: 'Entwurf', articles: 'Grundposition', contacts: 'Kontakt', media: 'Medienartikel', users: 'Benutzer', files: 'Datei', newsPlans: 'News-E-Mail-Planer', socialAccounts: 'Social-Media-Account', vaultMembers: 'Passwort-Tresor', gv: 'Gemeindeverantwortliche', signatures: 'Unterschriften', sigReports: 'Unterschriften-Meldung', portalSettings: 'Unterschriften-Portal', system: 'System' };
const FIELD_LABEL: Record<string, string> = { title: 'Titel', body: 'Text', status: 'Status', name: 'Name', email: 'E-Mail', group: 'Gruppe', state: 'Bearbeitungsstand', deletedAt: 'Gelöscht', archivedAt: 'Archiviert', limit: 'Limit', recipientIds: 'Empfänger', articleIds: 'Grundpositionen', role: 'Rolle', settings: 'Einstellungen', subject: 'Betreff', salutation: 'Anrede', closing: 'Gruss', sender: 'Absender', sentAt: 'Versand', active: 'Aktiv', notes: 'Bemerkung' };

const show = (v: unknown) => (v === null || v === undefined ? '–' : typeof v === 'string' ? (v.length > 300 ? `${v.slice(0, 300)} …` : v) : JSON.stringify(v));

/** Chronologischer Änderungsverlauf mit Filter und Detailansicht (vorher/nachher). */
export function HistoryPage() {
  const log = useLive<ChangeEntry>('changelog').data;
  const users = useLive<User>('users').data;
  const [q, setQ] = useState('');
  const [store, setStore] = useState('');
  const [user, setUser] = useState('');
  const [limit, setLimit] = useState(200);
  const [detail, setDetail] = useState<ChangeEntry | null>(null);
  const rows = useMemo(
    () =>
      [...log]
        .sort((a, b) => b.at.localeCompare(a.at))
        .filter((e) => (!store || e.store === store) && (!user || e.userId === user) && (!q || `${e.recordLabel} ${e.action} ${e.note ?? ''} ${e.userName ?? ''}`.toLowerCase().includes(q.toLowerCase()))),
    [log, q, store, user],
  );
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Änderungsverlauf</h1>
          <div className="sub">Alle relevanten Änderungen mit Zeitpunkt, verantwortlicher Person sowie vorherigem und neuem Wert. Einträge werden nie gelöscht.</div>
        </div>
        <div className="actions">
          <button
            className="btn"
            onClick={() =>
              download(
                exportCsv(rows, [
                  { key: 'at', label: 'Zeitpunkt', get: (e: ChangeEntry) => fmtDateTime(e.at) },
                  { key: 'user', label: 'Benutzer', get: (e: ChangeEntry) => e.userName ?? '' },
                  { key: 'store', label: 'Bereich', get: (e: ChangeEntry) => STORE_LABEL[e.store] ?? e.store },
                  { key: 'label', label: 'Datensatz', get: (e: ChangeEntry) => e.recordLabel },
                  { key: 'action', label: 'Änderung', get: (e: ChangeEntry) => e.action },
                  { key: 'before', label: 'Vorher', get: (e: ChangeEntry) => (e.before ? JSON.stringify(e.before) : '') },
                  { key: 'after', label: 'Nachher', get: (e: ChangeEntry) => (e.after ? JSON.stringify(e.after) : '') },
                  { key: 'note', label: 'Bemerkung', get: (e: ChangeEntry) => e.note ?? '' },
                ] as never),
                `aenderungsverlauf-${fileStamp()}.csv`,
              )
            }
          >
            <LuFileDown /> CSV
          </button>
        </div>
      </div>
      <section className="card">
        <div className="toolbar">
          <input className="input search" placeholder="Suchen …" aria-label="Verlauf durchsuchen" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" aria-label="Bereich" value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="">Alle Bereiche</option>
            {Object.entries(STORE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select className="select" aria-label="Benutzer" value={user} onChange={(e) => setUser(e.target.value)}>
            <option value="">Alle Benutzer</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <span className="small muted" style={{ marginLeft: 'auto' }}>
            {rows.length} Einträge
          </span>
        </div>
        {rows.length ? (
          <div style={{ padding: '0 20px' }}>
            <ul className="timeline">
              {rows.slice(0, limit).map((e) => (
                <li key={e.id}>
                  <span className="muted nowrap">{fmtDateTime(e.at)}</span>
                  <div>
                    <button className="btn ghost sm" style={{ padding: 0, height: 'auto', fontWeight: 600 }} onClick={() => setDetail(e)}>
                      {e.recordLabel}
                    </button>{' '}
                    <span className="badge">{STORE_LABEL[e.store] ?? e.store}</span> <strong>{e.action}</strong>
                    <div className="small muted">
                      {e.userName ?? 'System'}
                      {e.note ? ` · ${e.note}` : ''}
                      {e.after && typeof e.after === 'object' && Object.keys(e.after).length ? ` · Felder: ${Object.keys(e.after as object).map((k) => FIELD_LABEL[k] ?? k).join(', ')}` : ''}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {rows.length > limit && (
              <div style={{ padding: 12 }}>
                <button className="btn sm" onClick={() => setLimit((l) => l + 300)}>
                  Weitere laden
                </button>
              </div>
            )}
          </div>
        ) : (
          <Empty title="Keine Einträge" />
        )}
      </section>
      {detail && (
        <Modal title={`${detail.recordLabel} – ${detail.action}`} onClose={() => setDetail(null)} wide>
          <div className="stack">
            <div className="small muted">
              {fmtDateTime(detail.at)} · {detail.userName ?? 'System'} · {STORE_LABEL[detail.store] ?? detail.store}
              {detail.note ? ` · ${detail.note}` : ''}
            </div>
            {detail.before || detail.after ? (
              <div className="diff">
                <strong>Feld</strong>
                <strong>Vorher</strong>
                <strong>Nachher</strong>
                {[...new Set([...Object.keys((detail.before as object) ?? {}), ...Object.keys((detail.after as object) ?? {})])].map((k) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <span>{FIELD_LABEL[k] ?? k}</span>
                    <span className="old">{show((detail.before as Record<string, unknown> | null)?.[k])}</span>
                    <span className="new">{show((detail.after as Record<string, unknown> | null)?.[k])}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">Keine Feldänderungen gespeichert.</p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
