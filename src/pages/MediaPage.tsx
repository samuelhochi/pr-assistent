import { useState } from 'react';
import { LuExternalLink, LuFileDown, LuPlus, LuSearch, LuTrash2, LuUpload } from 'react-icons/lu';
import { DataTable } from '../components/DataTable';
import { navigate, useLive, useSetting } from '../components/hooks';
import { ImportDialog } from '../components/ImportDialog';
import { confirmDialog, Empty, Field, Modal, toast, toastError } from '../components/ui';
import * as db from '../lib/db';
import { exportCsv, exportXlsx, EXPORT_COLUMNS } from '../lib/dataio';
import { DEFAULTS, newDraft, setMediaState, type Defaults } from '../lib/drafts';
import * as helper from '../lib/helper';
import { can, isActive, isLive, log, save, stamp, trash } from '../lib/repo';
import { MEDIA_STATE_LABEL, type MediaItem, type MediaState } from '../lib/types';
import { download, fileStamp, fmtDate, normalizeUrl, parseDate } from '../lib/util';
import { validateMedia } from '../lib/validate';
import { SWISS_MEDIA, swissMediumOf } from '../lib/swissmedia';

export function MediaPage() {
  const media = useLive<MediaItem>('media', isActive);
  const [defs] = useSetting<Partial<Defaults>>('defaults', {});
  const topics = defs.topics ?? DEFAULTS.topics;
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const [add, setAdd] = useState(false);
  const [imp, setImp] = useState(false);

  const search = async () => {
    setBusy(true);
    setReport(null);
    try {
      const existing = await db.all<MediaItem>('media');
      const known = new Set(existing.filter(isLive).map((m) => normalizeUrl(m.url)));
      const found: MediaItem[] = [];
      const errors: string[] = [];
      let foreign = 0;
      for (const q of topics) {
        const res = await helper.feeds(q);
        errors.push(...res.errors);
        for (const it of res.items) {
          // Suche in der Schweiz: nur Schweizer Medien mit Leserbrief- oder Kommentarmöglichkeit
          const medium = swissMediumOf(it);
          if (!medium) {
            foreign++;
            continue;
          }
          const k = normalizeUrl(it.url);
          if (known.has(k)) continue;
          known.add(k);
          found.push(stamp<MediaItem>({ url: it.url, title: it.title, source: medium.name, publishedAt: it.publishedAt, snippet: it.snippet, query: q, origin: it.origin, state: { leserbrief: 'offen', kommentar: 'offen' } } as MediaItem));
        }
      }
      if (found.length) {
        await db.bulkPut('media', found);
        for (const m of found) await log('media', m as never, 'erstellt', undefined, undefined, `Suche: ${m.query}`);
      }
      setReport(`${found.length} neue Medienartikel aus Schweizer Medien gefunden${foreign ? ` (${foreign} Treffer anderer Quellen nicht übernommen)` : ''}${errors.length ? `. Hinweise: ${[...new Set(errors)].join('; ')}` : '.'}`);
      toast(`${found.length} neue Medienartikel`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const setState = (ids: string[], menu: 'leserbrief' | 'kommentar', s: MediaState) => setMediaState(ids, menu, s, s === 'nicht_relevant' ? 'Nicht relevant' : s === 'offen' ? 'Für erneute Bearbeitung freigegeben' : 'Erledigt').catch(toastError);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Mediensuche</h1>
          <div className="sub">Schweizer Medienartikel zu Ihren Themen finden, auf die mit einem Leserbrief oder Kommentar geantwortet werden kann – über Nachrichten-Feeds von Bing und Google, ohne KI und ohne Kosten.</div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setImp(true)} disabled={!can('import')}>
            <LuUpload /> Importieren
          </button>
          <button className="btn" onClick={() => setAdd(true)} disabled={!can('edit')}>
            <LuPlus /> Manuell erfassen
          </button>
        </div>
      </div>

      <section className="card card-pad stack" style={{ marginBottom: 16 }}>
        <div className="row">
          <h2 style={{ flex: 1 }}>Suchbegriffe</h2>
          <a className="btn sm ghost" href="#/einstellungen?tab=standard">
            Ändern
          </a>
        </div>
        <div className="row">
          {topics.map((t) => (
            <span key={t} className="badge">
              «{t}»
            </span>
          ))}
        </div>
        <div className="alert info small" role="note">
          <div>
            <strong>Suche in der Schweiz</strong>
            <div>Übernommen werden nur Artikel aus Schweizer Zeitungen und Newsportalen, die Leserbriefe veröffentlichen oder Kommentare zulassen.</div>
            <details style={{ marginTop: 4 }}>
              <summary style={{ cursor: 'pointer' }}>{SWISS_MEDIA.length} Medien anzeigen</summary>
              <div style={{ marginTop: 6 }}>{SWISS_MEDIA.map((m) => m.name).join(' · ')}</div>
            </details>
          </div>
        </div>
        <div className="row">
          <button className="btn primary" onClick={search} disabled={busy || !can('edit')}>
            <LuSearch /> {busy ? 'Suche läuft …' : 'Suche in der Schweiz starten'}
          </button>
          <span className="small muted">Benötigt den lokalen Helfer. Bereits bekannte Artikel werden nicht doppelt aufgenommen.</span>
        </div>
        {report && <div className="alert info small">{report}</div>}
      </section>

      <DataTable<MediaItem>
        id="media"
        rows={media.data}
        initialSort={{ key: 'date', dir: 'desc' }}
        toolbarRight={
          <>
            <button className="btn sm" onClick={() => download(exportCsv(media.data, EXPORT_COLUMNS.media), `medienartikel-${fileStamp()}.csv`)}>
              CSV
            </button>
            <button className="btn sm" onClick={async () => download(await exportXlsx(media.data, EXPORT_COLUMNS.media, 'Medienartikel'), `medienartikel-${fileStamp()}.xlsx`)}>
              <LuFileDown /> Excel
            </button>
          </>
        }
        columns={[
          {
            key: 'title',
            label: 'Titel',
            sort: (m) => m.title,
            search: (m) => `${m.title} ${m.source} ${m.snippet ?? ''}`,
            render: (m) => (
              <a href={m.url} target="_blank" rel="noopener noreferrer" className="cell-main" style={{ textDecoration: 'none' }}>
                {m.title} <LuExternalLink style={{ width: 12, verticalAlign: -1 }} aria-label="(öffnet in neuem Fenster)" />
              </a>
            ),
          },
          { key: 'source', label: 'Quelle', sort: (m) => m.source, render: (m) => m.source },
          { key: 'date', label: 'Datum', sort: (m) => m.publishedAt ?? m.createdAt, render: (m) => <span className="nowrap small">{fmtDate(m.publishedAt ?? m.createdAt)}</span> },
          { key: 'lb', label: 'Leserbrief', sort: (m) => m.state.leserbrief, render: (m) => <StateBadge s={m.state.leserbrief} /> },
          { key: 'ko', label: 'Kommentar', sort: (m) => m.state.kommentar, render: (m) => <StateBadge s={m.state.kommentar} /> },
          { key: 'query', label: 'Suchbegriff', defaultHidden: true, sort: (m) => m.query ?? '', render: (m) => m.query ?? '–' },
          { key: 'origin', label: 'Herkunft', defaultHidden: true, sort: (m) => m.origin, render: (m) => m.origin },
        ]}
        menu={(m) => [
          { label: 'Leserbrief verfassen', run: () => newDraft('leserbrief', m.id).then((d) => navigate(`/entwurf/${d.id}`)).catch(toastError), disabled: !can('edit') || m.state.leserbrief !== 'offen' },
          { label: 'Kommentar verfassen', run: () => newDraft('kommentar', m.id).then((d) => navigate(`/entwurf/${d.id}`)).catch(toastError), disabled: !can('edit') || m.state.kommentar !== 'offen' },
          { label: 'Leserbrief: nicht relevant', run: () => setState([m.id], 'leserbrief', 'nicht_relevant'), disabled: !can('edit') || m.state.leserbrief !== 'offen', sep: true },
          { label: 'Kommentar: nicht relevant', run: () => setState([m.id], 'kommentar', 'nicht_relevant'), disabled: !can('edit') || m.state.kommentar !== 'offen' },
          { label: 'Beide wieder freigeben', run: () => (setState([m.id], 'leserbrief', 'offen'), setState([m.id], 'kommentar', 'offen')), disabled: !can('edit') },
          { label: 'In den Papierkorb', icon: <LuTrash2 />, danger: true, sep: true, run: () => trash('media', [m.id]).then(() => toast('In den Papierkorb gelegt')).catch(toastError), disabled: !can('delete') },
        ]}
        bulk={(sel, clear) => (
          <>
            {(['leserbrief', 'kommentar'] as const).map((menu) => (
              <select
                key={menu}
                className="select"
                value=""
                aria-label={`${menu === 'leserbrief' ? 'Leserbrief' : 'Kommentar'}-Status setzen`}
                disabled={!can('edit')}
                onChange={async (e) => {
                  if (!e.target.value) return;
                  await setState(
                    sel.map((m) => m.id),
                    menu,
                    e.target.value as MediaState,
                  );
                  toast(`${sel.length} Medienartikel aktualisiert`);
                  clear();
                }}
              >
                <option value="">{menu === 'leserbrief' ? 'Leserbrief' : 'Kommentar'}: Status …</option>
                {Object.entries(MEDIA_STATE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            ))}
            <button
              className="btn sm"
              disabled={!can('delete')}
              onClick={async () => {
                if (await confirmDialog({ title: 'In den Papierkorb legen?', text: `${sel.length} Medienartikel werden in den Papierkorb gelegt.`, confirm: 'In den Papierkorb', danger: true })) {
                  await trash('media', sel.map((m) => m.id)).catch(toastError);
                  clear();
                }
              }}
            >
              <LuTrash2 /> Löschen
            </button>
          </>
        )}
        empty={<Empty icon={<LuSearch />} title="Noch keine Medienartikel">Starten Sie die Suche oder erfassen Sie einen Artikel manuell.</Empty>}
      />
      {add && <AddMedia onClose={() => setAdd(false)} />}
      {imp && <ImportDialog table="media" onClose={() => setImp(false)} />}
    </div>
  );
}

function StateBadge({ s }: { s: MediaState }) {
  return <span className={`badge ${s === 'erledigt' ? 'ok' : s === 'nicht_relevant' ? '' : 'info'}`}>{MEDIA_STATE_LABEL[s]}</span>;
}

function AddMedia({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ title: '', url: '', source: '', date: '', redaktionEmail: '', snippet: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const submit = async () => {
    const e = validateMedia({ title: f.title, url: f.url, redaktionEmail: f.redaktionEmail || undefined });
    const pd = f.date ? parseDate(f.date) : null;
    if (f.date && !pd) e.date = 'Bitte Datum als TT.MM.JJJJ eingeben.';
    setErr(e);
    if (Object.keys(e).length) return;
    const all = await db.all<MediaItem>('media');
    if (all.some((m) => isLive(m) && normalizeUrl(m.url) === normalizeUrl(f.url))) return setErr({ url: 'Dieser Medienartikel ist bereits erfasst.' });
    let source = f.source.trim();
    if (!source) {
      try {
        source = new URL(f.url).hostname.replace(/^www\./, '');
      } catch {
        source = 'Unbekannt';
      }
    }
    await save<MediaItem>('media', { title: f.title.trim(), url: f.url.trim(), source, publishedAt: pd, snippet: f.snippet.trim(), origin: 'manuell', state: { leserbrief: 'offen', kommentar: 'offen' }, redaktionEmail: f.redaktionEmail.trim() || undefined });
    toast('Medienartikel erfasst');
    onClose();
  };
  return (
    <Modal
      title="Medienartikel erfassen"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={() => submit().catch(toastError)}>
            Speichern
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Titel" className="full" error={err.title} htmlFor="m-t">
          <input id="m-t" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-invalid={!!err.title} />
        </Field>
        <Field label="Adresse (URL)" className="full" error={err.url} htmlFor="m-u">
          <input id="m-u" className="input" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" aria-invalid={!!err.url} />
        </Field>
        <Field label="Quelle / Medium" htmlFor="m-s">
          <input id="m-s" className="input" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="z. B. NZZ" />
        </Field>
        <Field label="Datum" error={err.date} htmlFor="m-d" help="TT.MM.JJJJ">
          <input id="m-d" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} placeholder="TT.MM.JJJJ" />
        </Field>
        <Field label="E-Mail der Redaktion (optional)" className="full" error={err.redaktionEmail} htmlFor="m-r">
          <input id="m-r" className="input" type="email" value={f.redaktionEmail} onChange={(e) => setF({ ...f, redaktionEmail: e.target.value })} />
        </Field>
        <Field label="Kurzbeschreibung (optional)" className="full" htmlFor="m-n">
          <textarea id="m-n" className="textarea" rows={3} value={f.snippet} onChange={(e) => setF({ ...f, snippet: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
