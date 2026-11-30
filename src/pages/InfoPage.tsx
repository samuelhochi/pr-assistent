import { useState } from 'react';
import { LuExternalLink, LuPencil, LuRefreshCw, LuSave, LuX } from 'react-icons/lu';
import { useLive } from '../components/hooks';
import { Empty, Modal, toast, toastError } from '../components/ui';
import * as helper from '../lib/helper';
import { renderMarkdown } from '../lib/markdown';
import { can, isLive, save } from '../lib/repo';
import type { Doc } from '../lib/types';
import { fmtDateTime } from '../lib/util';

/** Seiten der Webseite grundrechtsinitiative.ch, die übernommen werden können. */
const PAGES: { path: string; label: string }[] = [
  { path: '/', label: 'Übersicht' },
  { path: '/unterschriften', label: 'Unterschriften' },
  { path: '/schweiz-tournee', label: 'Schweizer Tournee' },
  { path: '/spenden', label: 'Spenden' },
  { path: '/kontakt', label: 'Kontakt' },
];
const keyOf = (path: string) => `info:${path}`;

export function InfoPage() {
  const docs = useLive<Doc>('documents', (d) => isLive(d) && d.key.startsWith('info:')).data;
  const [tab, setTab] = useState(PAGES[0].path);
  const [preview, setPreview] = useState<helper.SiteText | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const doc = docs.find((d) => d.key === keyOf(tab));
  const label = PAGES.find((p) => p.path === tab)!.label;

  const refresh = async () => {
    setBusy(true);
    try {
      setPreview(await helper.siteText(tab));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const accept = async (p: helper.SiteText) => {
    await save<Doc>('documents', { ...(doc ?? { key: keyOf(tab) }), title: label, body: p.markdown, sourceUrl: p.url, fetchedAt: p.fetchedAt }, { note: `Aktualisiert von ${p.url}` });
    setPreview(null);
    toast('Informationen aktualisiert');
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Grundrechtsinitiative</h1>
          <div className="sub">
            Informationen zur Initiative. Quelle:{' '}
            <a href="https://grundrechtsinitiative.ch" target="_blank" rel="noopener noreferrer">
              grundrechtsinitiative.ch <LuExternalLink style={{ width: 12, verticalAlign: -1 }} aria-label="(öffnet in neuem Fenster)" />
            </a>
          </div>
        </div>
        <div className="actions">
          <button className="btn" disabled={!can('edit')} onClick={() => setEdit(doc?.body ?? '')}>
            <LuPencil /> Bearbeiten
          </button>
          <button className="btn primary" disabled={busy || !can('edit')} onClick={refresh}>
            <LuRefreshCw /> {busy ? 'Lade …' : 'Von der Webseite aktualisieren'}
          </button>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {PAGES.map((p) => (
          <button key={p.path} role="tab" aria-selected={tab === p.path} onClick={() => setTab(p.path)}>
            {p.label}
          </button>
        ))}
      </div>
      {doc?.body ? (
        <div className="grid g-main">
          <article className="card card-pad prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(doc.body) }} />
          <aside className="card card-pad small stack">
            <h2>Stand</h2>
            <div>Zuletzt geändert: {fmtDateTime(doc.updatedAt)}</div>
            {doc.fetchedAt && <div>Von der Webseite übernommen: {fmtDateTime(doc.fetchedAt)}</div>}
            {doc.sourceUrl && (
              <a href={doc.sourceUrl} target="_blank" rel="noopener noreferrer">
                Originalseite öffnen
              </a>
            )}
            <p className="muted">«Aktualisieren» zeigt den aktuellen Webseitentext zuerst als Vorschau; übernommen wird erst nach Ihrer Bestätigung.</p>
          </aside>
        </div>
      ) : (
        <div className="card">
          <Empty title={`«${label}» noch nicht übernommen`}>
            <p>Laden Sie den aktuellen Text der Webseite (benötigt den lokalen Helfer und Internet) oder erfassen Sie ihn über «Bearbeiten».</p>
          </Empty>
        </div>
      )}

      {preview && (
        <Modal
          title={`Vorschau: ${preview.title || label}`}
          onClose={() => setPreview(null)}
          wide
          footer={
            <>
              <button className="btn" onClick={() => setPreview(null)}>
                <LuX /> Verwerfen
              </button>
              <button className="btn primary" disabled={!preview.markdown} onClick={() => accept(preview).catch(toastError)}>
                <LuSave /> Übernehmen
              </button>
            </>
          }
        >
          <div className="small muted" style={{ marginBottom: 10 }}>
            {preview.url} · geladen {fmtDateTime(preview.fetchedAt)} · {preview.markdown.length.toLocaleString('de-CH')} Zeichen
            {doc?.body ? ` (bisher ${doc.body.length.toLocaleString('de-CH')})` : ''}
          </div>
          {preview.markdown ? <div className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(preview.markdown) }} /> : <p className="muted">Auf dieser Seite wurde kein Text gefunden.</p>}
        </Modal>
      )}
      {edit !== null && (
        <Modal
          title={`«${label}» bearbeiten`}
          onClose={() => setEdit(null)}
          wide
          footer={
            <>
              <button className="btn" onClick={() => setEdit(null)}>
                Abbrechen
              </button>
              <button
                className="btn primary"
                onClick={() =>
                  save<Doc>('documents', { ...(doc ?? { key: keyOf(tab) }), title: label, body: edit.trim() })
                    .then(() => (toast('Gespeichert'), setEdit(null)))
                    .catch(toastError)
                }
              >
                Speichern
              </button>
            </>
          }
        >
          <label className="label" htmlFor="info-edit">
            Text (# Titel, ## Untertitel, - Liste, **fett**)
          </label>
          <textarea id="info-edit" className="textarea" rows={18} value={edit} onChange={(e) => setEdit(e.target.value)} />
        </Modal>
      )}
    </div>
  );
}
