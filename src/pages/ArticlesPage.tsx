import { useEffect, useState } from 'react';
import { LuBookOpen, LuFileDown, LuFolderOpen, LuRefreshCw } from 'react-icons/lu';
import { DataTable } from '../components/DataTable';
import { useLive, useRoute, useSetting } from '../components/hooks';
import { Empty, Modal, toast, toastError } from '../components/ui';
import { exportCsv, exportJson, exportXlsx, EXPORT_COLUMNS } from '../lib/dataio';
import { renderMarkdown } from '../lib/markdown';
import { can, isActive } from '../lib/repo';
import { listSources, syncGrundpositionen, type SourceList } from '../lib/sources';
import type { Article, Draft } from '../lib/types';
import { download, fileStamp, fmtBytes, fmtDateTime } from '../lib/util';
import { sentences } from '../lib/compose';

/** Grundpositionen: Grundlage für alle Kommunikation. Quelle ist der Ordner «Quellenordner\Grundpositionen». */
export function ArticlesPage() {
  const { params } = useRoute();
  const arts = useLive<Article>('articles', isActive);
  const drafts = useLive<Draft>('drafts', isActive).data;
  const [view, setView] = useState<Article | null>(null);
  const [src, setSrc] = useState<SourceList | null>(null);
  const [srcErr, setSrcErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncedAt] = useSetting<string | null>('sourcesSyncedAt', null);

  const loadList = () =>
    listSources()
      .then((l) => (setSrc(l), setSrcErr(null)))
      .catch((e) => setSrcErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => void loadList(), []);

  useEffect(() => {
    const id = params.get('id');
    if (id && arts.data.length) setView(arts.data.find((x) => x.id === id) ?? null);
  }, [params, arts.data.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = async () => {
    setBusy(true);
    try {
      const l = await listSources();
      setSrc(l);
      const r = await syncGrundpositionen(l);
      toast(`Grundpositionen aktualisiert: ${r.added} neu, ${r.updated} geändert, ${r.unchanged} unverändert${r.removed ? `, ${r.removed} entfernt (archiviert)` : ''}.`);
      r.errors.forEach((e) => toast(e, 'err'));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const used = (a: Article) => drafts.filter((d) => d.articleIds.includes(a.id)).length;
  const exp = async (rows: Article[], fmt: 'csv' | 'xlsx' | 'json') => {
    const n = `grundpositionen-${fileStamp()}`;
    if (fmt === 'csv') download(exportCsv(rows, EXPORT_COLUMNS.articles), `${n}.csv`);
    if (fmt === 'xlsx') download(await exportXlsx(rows, EXPORT_COLUMNS.articles, 'Grundpositionen'), `${n}.xlsx`);
    if (fmt === 'json') download(exportJson(rows, 'articles'), `${n}.json`);
  };
  const folder = src?.folders.grundpositionen;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Grundpositionen</h1>
          <div className="sub">Grundlage für alle Kommunikation (E-Mail, LinkedIn, Leserbriefe, Kommentare). Gepflegt werden die Dateien im Quellenordner; die App übernimmt Änderungen automatisch.</div>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={refresh} disabled={busy || !can('edit')}>
            <LuRefreshCw /> {busy ? 'Lese Dateien …' : 'Aus Quellenordner aktualisieren'}
          </button>
        </div>
      </div>

      <section className="card card-pad stack" style={{ marginBottom: 16 }}>
        <div className="row">
          <LuFolderOpen aria-hidden />
          <strong className="mono" style={{ flex: 1, overflowWrap: 'anywhere' }}>
            {folder?.path ?? 'Quellenordner\\Grundpositionen'}
          </strong>
          <span className="small muted">{syncedAt ? `Zuletzt abgeglichen ${fmtDateTime(syncedAt)}` : ''}</span>
        </div>
        {srcErr && <div className="alert warn small">{srcErr}</div>}
        {folder && !folder.exists && <div className="alert warn small">Der Ordner existiert nicht. Bitte anlegen oder den Pfad unter Admin › Zugangsdaten › Quellenordner anpassen.</div>}
        {folder?.files.length ? (
          <div className="row small">
            {folder.files.map((f) => {
              const rec = arts.data.find((a) => a.sourceFile === f.name);
              return (
                <span key={f.name} className={`badge ${rec && rec.sourceMtime === f.mtime ? 'ok' : 'warn'}`} title={`${fmtBytes(f.size)} · geändert ${fmtDateTime(new Date(f.mtime).toISOString())}`}>
                  {f.name} {rec && rec.sourceMtime === f.mtime ? '· übernommen' : '· noch nicht übernommen'}
                </span>
              );
            })}
          </div>
        ) : (
          folder?.exists && <span className="small muted">Keine Word-, PDF- oder Textdateien im Ordner.</span>
        )}
        <span className="small muted">Unterstützt: Word (.docx), PDF, Text (.txt, .md). Geänderte Dateien werden neu eingelesen, entfernte archiviert.</span>
      </section>

      <DataTable<Article>
        id="articles"
        rows={arts.data}
        initialSort={{ key: 'title', dir: 'asc' }}
        onOpen={(a) => setView(a)}
        toolbarRight={
          <button className="btn sm" onClick={() => exp(arts.data, 'xlsx')} disabled={!arts.data.length}>
            <LuFileDown /> Excel
          </button>
        }
        columns={[
          { key: 'title', label: 'Grundposition', sort: (a) => a.title, search: (a) => `${a.title} ${a.body} ${a.sourceFile ?? ''}`, render: (a) => <span className="cell-main" onClick={() => setView(a)}>{a.title}</span> },
          { key: 'file', label: 'Datei', sort: (a) => a.sourceFile ?? '', render: (a) => <span className="small mono">{a.sourceFile ?? 'in der App erfasst'}</span> },
          { key: 'len', label: 'Zeichen', align: 'right', sort: (a) => a.body.length, render: (a) => a.body.length.toLocaleString('de-CH') },
          { key: 'sent', label: 'Nutzbare Sätze', align: 'right', sort: (a) => sentences(a.body).length, render: (a) => sentences(a.body).length },
          { key: 'used', label: 'Verwendet', align: 'right', sort: used, render: (a) => used(a) },
          { key: 'upd', label: 'Stand', sort: (a) => a.updatedAt, render: (a) => <span className="small nowrap">{fmtDateTime(a.updatedAt)}</span> },
        ]}
        menu={(a) => [{ label: 'Anzeigen', icon: <LuBookOpen />, run: () => setView(a) }]}
        bulk={(sel) => (
          <>
            <button className="btn sm" onClick={() => exp(sel, 'csv')}>
              CSV
            </button>
            <button className="btn sm" onClick={() => exp(sel, 'xlsx')}>
              Excel
            </button>
            <button className="btn sm" onClick={() => exp(sel, 'json')}>
              JSON
            </button>
          </>
        )}
        empty={
          <Empty icon={<LuBookOpen />} title="Noch keine Grundpositionen">
            Legen Sie Word- oder PDF-Dateien in den Quellenordner und klicken Sie «Aus Quellenordner aktualisieren».
          </Empty>
        }
      />
      {view && (
        <Modal title={view.title} onClose={() => setView(null)} wide footer={<button className="btn" onClick={() => setView(null)}>Schliessen</button>}>
          <div className="stack">
            <div className="small muted">
              {view.sourceFile ? <>Quelle: <span className="mono">{view.sourceFile}</span> · Änderungen bitte in der Datei vornehmen.</> : 'In der App erfasst.'} · {sentences(view.body).length} nutzbare Sätze für Vorlagen
            </div>
            <div className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(view.body) }} />
          </div>
        </Modal>
      )}
    </div>
  );
}
