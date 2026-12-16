import { useEffect, useState } from 'react';
import { LuCopy, LuEye, LuLink, LuPencil, LuPrinter, LuSave, LuX } from 'react-icons/lu';
import { useHotkey, useLive } from '../components/hooks';
import { confirmDialog, Empty, toast, toastError } from '../components/ui';
import { renderMarkdown } from '../lib/markdown';
import { can, isLive, save } from '../lib/repo';
import type { ChangeEntry, Doc } from '../lib/types';
import { fmtDateTime } from '../lib/util';

/** Zentral gespeicherter Text (z. B. Initiativtext: gemeinsamer Datenbestand für «Strategie» und «Initiative»). */
export function DocPage({ docKey, title, section, shared, embedded }: { docKey: string; title: string; section: string; shared?: boolean; embedded?: boolean }) {
  const docs = useLive<Doc>('documents', (d) => isLive(d) && d.key === docKey);
  const doc = [...docs.data].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  const history = useLive<ChangeEntry>('changelog', (e) => !!doc && e.recordId === doc.id).data.sort((a, b) => b.at.localeCompare(a.at));
  const [edit, setEdit] = useState(false);
  const [body, setBody] = useState('');
  const dirty = edit && body !== (doc?.body ?? '');

  useEffect(() => {
    if (!edit) setBody(doc?.body ?? '');
  }, [doc?.body, edit]);

  const store = async () => {
    await save<Doc>('documents', { ...(doc ?? { key: docKey, title }), title, body: body.trim() }, { undoLabel: `${title} geändert` });
    toast(`${title} gespeichert`);
    setEdit(false);
  };
  useHotkey('mod+s', () => dirty && store().catch(toastError), { allowInInput: true, enabled: edit });

  const Wrap = embedded ? 'section' : 'div';
  return (
    <Wrap className={embedded ? 'page-section' : 'page'} id={embedded ? `abschnitt-${docKey}` : undefined} aria-labelledby={embedded ? `h-${docKey}` : undefined}>
      <div className="page-head">
        <div>
          {!embedded && <div className="small muted">{section}</div>}
          {embedded ? <h2 id={`h-${docKey}`} className="section-title">{title}</h2> : <h1>{title}</h1>}
          <div className="sub">
            {doc ? `Zuletzt geändert ${fmtDateTime(doc.updatedAt)}` : 'Noch nicht erfasst.'}
            {shared && (
              <>
                {' · '}
                <LuLink aria-hidden style={{ verticalAlign: -2 }} /> Zentral gespeichert
              </>
            )}
          </div>
        </div>
        <div className="actions no-print">
          {!edit ? (
            <>
              <button className="btn" disabled={!doc?.body} onClick={() => navigator.clipboard.writeText(doc?.body ?? '').then(() => toast('Text kopiert'))}>
                <LuCopy /> Kopieren
              </button>
              <button className="btn" disabled={!doc?.body} onClick={() => window.print()}>
                <LuPrinter /> Drucken / PDF
              </button>
              <button className="btn primary" disabled={!can('edit')} onClick={() => setEdit(true)}>
                <LuPencil /> Bearbeiten
              </button>
            </>
          ) : (
            <>
              <button
                className="btn"
                onClick={async () => {
                  if (!dirty || (await confirmDialog({ title: 'Änderungen verwerfen?', text: 'Ihre Änderungen gehen verloren.', confirm: 'Verwerfen', danger: true }))) {
                    setBody(doc?.body ?? '');
                    setEdit(false);
                  }
                }}
              >
                <LuX /> Abbrechen
              </button>
              <button className="btn primary" disabled={!dirty} onClick={() => store().catch(toastError)}>
                <LuSave /> Speichern
              </button>
            </>
          )}
        </div>
      </div>

      {edit ? (
        <div className="grid g-2">
          <section className="card card-pad stack">
            <label htmlFor="doc-body" className="label">
              Text (einfache Formatierung: # Titel, ## Untertitel, - Liste, **fett**)
            </label>
            <textarea id="doc-body" className="textarea" style={{ minHeight: 520, fontFamily: 'inherit' }} value={body} onChange={(e) => setBody(e.target.value)} lang="de-CH" spellCheck />
            <span className="small muted">{body.length.toLocaleString('de-CH')} Zeichen · Strg+S speichert</span>
          </section>
          <section className="card card-pad">
            <h2 style={{ marginBottom: 12 }}>
              <LuEye aria-hidden style={{ verticalAlign: -2 }} /> Vorschau
            </h2>
            <div className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(body) || '<p class="muted">Noch kein Text.</p>' }} />
          </section>
        </div>
      ) : doc?.body ? (
        <div className="grid g-main">
          <article className="card card-pad prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(doc.body) }} />
          <aside className="card no-print">
            <div className="card-head">
              <h2>Versionen</h2>
            </div>
            <ul className="list small">
              {history.slice(0, 10).map((e) => (
                <li key={e.id}>
                  <div className="grow">
                    <strong>{e.action}</strong>
                    <div className="muted">
                      {fmtDateTime(e.at)} · {e.userName ?? 'System'}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="card-pad small muted">Frühere Fassungen sind im Änderungsverlauf vollständig gespeichert.</div>
          </aside>
        </div>
      ) : (
        <div className="card">
          <Empty title={`${title} noch nicht erfasst`}>
            <p>Fügen Sie den Text über «Bearbeiten» ein. Er wird zentral gespeichert.</p>
          </Empty>
        </div>
      )}
    </Wrap>
  );
}
