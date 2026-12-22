import { useEffect, useState } from 'react';
import { LuArchive, LuBan, LuCopy, LuExternalLink, LuFileDown, LuPencil, LuPlus, LuRotateCcw, LuSearch, LuTrash2 } from 'react-icons/lu';
import { DataTable } from '../components/DataTable';
import { NewsPlanner } from '../components/NewsPlanner';
import { navigate, useLive, useRoute } from '../components/hooks';
import { confirmDialog, Empty, toast, toastError } from '../components/ui';
import { stripMarkup, countChars } from '../lib/compose';
import { exportCsv, exportJson, exportXlsx, EXPORT_COLUMNS } from '../lib/dataio';
import { newDraft, setMediaState } from '../lib/drafts';
import { draftsPdf } from '../lib/pdfLazy';
import { archive, bulkPatch, can, isActive, save, trash } from '../lib/repo';
import { CHANNEL_LABEL, MEDIA_STATE_LABEL, STATUS_LABEL, type Channel, type Draft, type DraftStatus, type MediaItem } from '../lib/types';
import { download, fileStamp, fmtDate, fmtDateTime, uuid } from '../lib/util';

const INTRO: Record<Channel, string> = {
  email: 'Entwürfe aus den Grundpositionen, Versand über medien@grundrechtsinitiative.ch an die E-Mail-Versandliste.',
  linkedin: 'Kurze Beiträge mit optionalem Bild, Veröffentlichung über Ihr LinkedIn-Profil.',
  leserbrief: 'Leserbriefe zu gefundenen Medienartikeln – Versand per E-Mail oder als PDF-Brief.',
  kommentar: 'Kurztexte zu Medienartikeln. Sie fügen den Text selbst auf der Artikelseite ein.',
};

export function ChannelPage({ channel }: { channel: Channel | null }) {
  const { params } = useRoute();
  const drafts = useLive<Draft>('drafts', (d) => isActive(d) && (!channel || d.channel === channel));
  const media = useLive<MediaItem>('media', isActive);
  const isMedia = channel === 'leserbrief' || channel === 'kommentar';
  const [tab, setTab] = useState<'medien' | 'entwuerfe'>(isMedia ? 'medien' : 'entwuerfe');
  const [status, setStatus] = useState<DraftStatus | ''>('');
  const [mstate, setMstate] = useState<'offen' | 'nicht_relevant' | 'erledigt' | ''>('offen');

  const create = async (mediaId?: string) => {
    if (!channel) return;
    try {
      const d = await newDraft(channel, mediaId);
      navigate(`/entwurf/${d.id}`);
    } catch (e) {
      toastError(e);
    }
  };

  useEffect(() => {
    if (params.get('neu') === '1' && channel && !isMedia) create();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = drafts.data.filter((d) => !status || d.status === status);
  const mediaById = new Map(media.data.map((m) => [m.id, m]));

  const duplicate = async (d: Draft) => {
    const copy = await save<Draft>('drafts', { ...d, id: uuid(), title: `${d.title || 'Entwurf'} (Kopie)`, status: 'entwurf', sentAt: null, sentTo: [], mediaId: null, createdAt: undefined });
    toast('Kopie erstellt', 'ok', { label: 'Öffnen', run: () => navigate(`/entwurf/${copy.id}`) });
  };

  const exportDrafts = async (sel: Draft[], fmt: 'pdf' | 'xlsx' | 'csv' | 'json') => {
    const name = `entwuerfe-${fileStamp()}`;
    if (fmt === 'pdf') download(await draftsPdf(sel.map((d) => ({ title: d.title || '(ohne Titel)', meta: `${CHANNEL_LABEL[d.channel]} · ${STATUS_LABEL[d.status]} · ${fmtDateTime(d.updatedAt)}`, text: [d.salutation, d.body, d.closing, d.sender].filter(Boolean).join('\n\n') })), 'Entwürfe'), `${name}.pdf`);
    if (fmt === 'xlsx') download(await exportXlsx(sel, EXPORT_COLUMNS.drafts, 'Entwürfe'), `${name}.xlsx`);
    if (fmt === 'csv') download(exportCsv(sel, EXPORT_COLUMNS.drafts), `${name}.csv`);
    if (fmt === 'json') download(exportJson(sel, 'drafts'), `${name}.json`);
  };

  const draftTable = (
    <DataTable<Draft>
      id={`drafts-${channel ?? 'alle'}`}
      rows={rows}
      initialSort={{ key: 'updated', dir: 'desc' }}
      onOpen={(d) => navigate(`/entwurf/${d.id}`)}
      filters={
        <select className="select" aria-label="Status filtern" value={status} onChange={(e) => setStatus(e.target.value as DraftStatus | '')}>
          <option value="">Alle Status</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      }
      toolbarRight={
        <button className="btn sm" onClick={() => exportDrafts(rows, 'xlsx')} disabled={!rows.length}>
          <LuFileDown /> Excel
        </button>
      }
      columns={[
        {
          key: 'title',
          label: 'Titel',
          sort: (d) => d.title,
          search: (d) => `${d.title} ${d.body}`,
          render: (d) => (
            <a className="cell-main" href={`#/entwurf/${d.id}`} style={{ textDecoration: 'none' }}>
              {d.title || stripMarkup(d.body).slice(0, 60) || '(ohne Titel)'}
            </a>
          ),
        },
        ...(channel ? [] : [{ key: 'channel', label: 'Bereich', sort: (d: Draft) => d.channel, render: (d: Draft) => CHANNEL_LABEL[d.channel] }]),
        { key: 'status', label: 'Status', sort: (d) => d.status, render: (d) => <span className={`badge ${d.status === 'entwurf' ? '' : d.status === 'bereit' ? 'info' : 'ok'}`}>{STATUS_LABEL[d.status]}</span> },
        { key: 'chars', label: 'Zeichen', align: 'right', sort: (d) => countChars(d), render: (d) => <span className={countChars(d) > d.limit ? 'badge err' : 'muted'}>{`${countChars(d)} / ${d.limit}`}</span> },
        { key: 'media', label: 'Medienartikel', defaultHidden: !isMedia, sort: (d) => mediaById.get(d.mediaId ?? '')?.title ?? '', render: (d) => <span className="truncate small">{mediaById.get(d.mediaId ?? '')?.source ?? '–'}</span> },
        { key: 'updated', label: 'Geändert', sort: (d) => d.updatedAt, render: (d) => <span className="nowrap small">{fmtDateTime(d.updatedAt)}</span> },
        { key: 'sent', label: 'Versand', defaultHidden: true, sort: (d) => d.sentAt ?? '', render: (d) => <span className="nowrap small">{fmtDateTime(d.sentAt)}</span> },
        { key: 'created', label: 'Erstellt', defaultHidden: true, sort: (d) => d.createdAt, render: (d) => <span className="nowrap small">{fmtDate(d.createdAt)}</span> },
      ]}
      menu={(d) => [
        { label: 'Öffnen', icon: <LuPencil />, run: () => navigate(`/entwurf/${d.id}`) },
        { label: 'Duplizieren', icon: <LuCopy />, run: () => duplicate(d).catch(toastError), disabled: !can('edit') },
        { label: 'Als PDF exportieren', icon: <LuFileDown />, run: () => exportDrafts([d], 'pdf') },
        { label: 'Archivieren', icon: <LuArchive />, run: () => archive('drafts', [d.id]).then(() => toast('Archiviert')).catch(toastError), disabled: !can('edit'), sep: true },
        { label: 'In den Papierkorb', icon: <LuTrash2 />, danger: true, run: () => trash('drafts', [d.id]).then(() => toast('In den Papierkorb gelegt', 'ok', { label: 'Rückgängig', run: () => import('../lib/repo').then((r) => r.restore('drafts', [d.id])) })).catch(toastError), disabled: !can('delete') },
      ]}
      bulk={(sel, clear) => (
        <>
          <select
            className="select"
            aria-label="Status für Auswahl setzen"
            value=""
            disabled={!can('edit')}
            onChange={async (e) => {
              if (!e.target.value) return;
              await bulkPatch<Draft>('drafts', sel.map((d) => d.id), { status: e.target.value as DraftStatus }).catch(toastError);
              toast(`Status für ${sel.length} Entwürfe geändert`);
              clear();
            }}
          >
            <option value="">Status setzen …</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="btn sm" onClick={() => exportDrafts(sel, 'pdf')}>
            PDF
          </button>
          <button className="btn sm" onClick={() => exportDrafts(sel, 'xlsx')}>
            Excel
          </button>
          <button className="btn sm" onClick={() => exportDrafts(sel, 'csv')}>
            CSV
          </button>
          <button className="btn sm" onClick={() => exportDrafts(sel, 'json')}>
            JSON
          </button>
          <button className="btn sm" disabled={!can('edit')} onClick={() => archive('drafts', sel.map((d) => d.id)).then(() => (toast(`${sel.length} archiviert`), clear())).catch(toastError)}>
            <LuArchive /> Archivieren
          </button>
          <button
            className="btn sm"
            disabled={!can('delete')}
            onClick={async () => {
              if (await confirmDialog({ title: 'In den Papierkorb legen?', text: `${sel.length} Entwürfe werden in den Papierkorb gelegt. Sie können dort wiederhergestellt werden.`, confirm: 'In den Papierkorb', danger: true })) {
                await trash('drafts', sel.map((d) => d.id)).catch(toastError);
                toast(`${sel.length} Entwürfe im Papierkorb`);
                clear();
              }
            }}
          >
            <LuTrash2 /> Löschen
          </button>
        </>
      )}
      empty={<Empty title="Keine Entwürfe">{channel && !isMedia ? 'Erstellen Sie Ihren ersten Entwurf.' : ''}</Empty>}
    />
  );

  const menu = channel as 'leserbrief' | 'kommentar';
  const mediaRows = media.data.filter((m) => !mstate || m.state[menu] === mstate).sort((a, b) => (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt));
  const draftFor = (m: MediaItem) => drafts.data.find((d) => d.mediaId === m.id);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{channel ? (isMedia ? `${CHANNEL_LABEL[channel]}e` : CHANNEL_LABEL[channel]) : 'Alle Entwürfe'}</h1>
          <div className="sub">{channel ? INTRO[channel] : 'Sämtliche Entwürfe aus allen Bereichen.'}</div>
        </div>
        <div className="actions">
          {isMedia && (
            <a className="btn" href="#/medien">
              <LuSearch /> Medien suchen
            </a>
          )}
          {channel && !isMedia && (
            <button className="btn primary" onClick={() => create()} disabled={!can('edit')}>
              <LuPlus /> Neuer Entwurf
            </button>
          )}
        </div>
      </div>
      {isMedia ? (
        <>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'medien'} onClick={() => setTab('medien')}>
              Medienartikel ({media.data.filter((m) => m.state[menu] === 'offen').length} offen)
            </button>
            <button role="tab" aria-selected={tab === 'entwuerfe'} onClick={() => setTab('entwuerfe')}>
              Entwürfe ({drafts.data.length})
            </button>
          </div>
          {tab === 'entwuerfe' ? (
            draftTable
          ) : (
            <section className="card">
              <div className="toolbar">
                <div className="btn-group" role="group" aria-label="Medienartikel filtern">
                  {(['offen', 'erledigt', 'nicht_relevant', ''] as const).map((s) => (
                    <button key={s || 'alle'} className="btn sm" aria-pressed={mstate === s} onClick={() => setMstate(s)}>
                      {s ? MEDIA_STATE_LABEL[s] : 'Alle'}
                    </button>
                  ))}
                </div>
                <span className="muted small" style={{ marginLeft: 'auto' }}>
                  «Nicht relevant» gilt nur im Menü {CHANNEL_LABEL[channel]}.
                </span>
              </div>
              {mediaRows.length ? (
                <ul className="list">
                  {mediaRows.map((m) => {
                    const d = draftFor(m);
                    return (
                      <li key={m.id} className="media-item">
                        <div className="grow">
                          <h4>
                            <a href={m.url} target="_blank" rel="noopener noreferrer">
                              {m.title} <LuExternalLink aria-label="(öffnet in neuem Fenster)" style={{ verticalAlign: -2, width: 13 }} />
                            </a>
                          </h4>
                          <div className="small muted">
                            {m.source} · {fmtDate(m.publishedAt ?? m.createdAt)}
                            {m.snippet ? ` · ${m.snippet.slice(0, 160)}` : ''}
                          </div>
                        </div>
                        <div className="row" style={{ flex: 'none' }}>
                          {m.state[menu] === 'offen' ? (
                            <>
                              <button className="btn sm primary" disabled={!can('edit')} onClick={() => create(m.id)}>
                                <LuPencil /> {d ? 'Entwurf öffnen' : `${CHANNEL_LABEL[channel]} verfassen`}
                              </button>
                              <button
                                className="btn sm"
                                disabled={!can('edit')}
                                onClick={() =>
                                  setMediaState([m.id], menu, 'nicht_relevant', 'Nicht relevant')
                                    .then(() => toast('Als nicht relevant markiert', 'ok', { label: 'Rückgängig', run: () => setMediaState([m.id], menu, 'offen', 'Für erneute Bearbeitung freigegeben') }))
                                    .catch(toastError)
                                }
                              >
                                <LuBan /> Nicht relevant
                              </button>
                            </>
                          ) : (
                            <>
                              <span className={`badge ${m.state[menu] === 'erledigt' ? 'ok' : ''}`}>{MEDIA_STATE_LABEL[m.state[menu]]}</span>
                              {d && (
                                <a className="btn sm" href={`#/entwurf/${d.id}`}>
                                  Entwurf
                                </a>
                              )}
                              <button className="btn sm" disabled={!can('edit')} onClick={() => setMediaState([m.id], menu, 'offen', 'Für erneute Bearbeitung freigegeben').then(() => toast('Wieder freigegeben')).catch(toastError)}>
                                <LuRotateCcw /> Für erneute Bearbeitung freigeben
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty icon={<LuSearch />} title={mstate === 'offen' ? 'Keine offenen Medienartikel' : 'Keine Einträge'}>
                  <p>Neue Artikel finden Sie über die Mediensuche.</p>
                  <a className="btn" href="#/medien">
                    Zur Mediensuche
                  </a>
                </Empty>
              )}
            </section>
          )}
        </>
      ) : channel === 'email' ? (
        <>
          <NewsPlanner />
          <section className="page-section" id="abschnitt-entwuerfe" aria-labelledby="h-entwuerfe">
            <div className="page-head">
              <div>
                <h2 id="h-entwuerfe" className="section-title">Entwürfe</h2>
              </div>
            </div>
            {draftTable}
          </section>
        </>
      ) : (
        draftTable
      )}
    </div>
  );
}
