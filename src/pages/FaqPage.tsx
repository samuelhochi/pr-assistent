import { useMemo, useState } from 'react';
import { LuArrowDown, LuArrowUp, LuGripVertical, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu';
import { useLive } from '../components/hooks';
import { confirmDialog, Empty, Field, Modal, toast, toastError } from '../components/ui';
import { renderMarkdown } from '../lib/markdown';
import { bulkPatch, can, isActive, save, trash } from '../lib/repo';
import type { Faq } from '../lib/types';

/** Strategie › Antworten auf wichtige Fragen: zentral gespeicherte Fragen und Antworten mit Kategorien. */
export function FaqPage({ embedded }: { embedded?: boolean } = {}) {
  const faqs = useLive<Faq>('faqs', isActive).data;
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [edit, setEdit] = useState<Partial<Faq> | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const sorted = useMemo(() => [...faqs].sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)), [faqs]);
  const cats = [...new Set(faqs.map((f) => f.category).filter(Boolean))].sort();
  const rows = sorted.filter((f) => (!cat || f.category === cat) && (!q || `${f.question} ${f.answer}`.toLowerCase().includes(q.toLowerCase())));

  const reorder = async (ids: string[]) => {
    for (let i = 0; i < ids.length; i++) {
      const f = faqs.find((x) => x.id === ids[i]);
      if (f && f.order !== i) await bulkPatch<Faq>('faqs', [f.id], { order: i }, 'Reihenfolge');
    }
  };
  const move = (id: string, dir: -1 | 1) => {
    const ids = sorted.map((f) => f.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorder(ids).catch(toastError);
  };
  const drop = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const ids = sorted.map((f) => f.id).filter((x) => x !== dragId);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    reorder(ids).catch(toastError);
    setDragId(null);
  };

  const Wrap = embedded ? 'section' : 'div';
  return (
    <Wrap className={embedded ? 'page-section' : 'page'} id={embedded ? 'abschnitt-fragen' : undefined} aria-labelledby={embedded ? 'h-fragen' : undefined}>
      <div className="page-head">
        <div>
          {!embedded && <div className="small muted">Strategie</div>}
          {embedded ? <h2 id="h-fragen" className="section-title">Antworten auf wichtige Fragen</h2> : <h1>Antworten auf wichtige Fragen</h1>}
          <div className="sub">Abgestimmte Antworten für Gespräche, Medien und Veranstaltungen.</div>
        </div>
        <div className="actions">
          <button className="btn primary" disabled={!can('edit')} onClick={() => setEdit({ category: cat })}>
            <LuPlus /> Frage hinzufügen
          </button>
        </div>
      </div>
      <section className="card">
        <div className="toolbar">
          <input className="input search" placeholder="Fragen und Antworten durchsuchen …" aria-label="Fragen durchsuchen" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" aria-label="Kategorie" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Alle Kategorien</option>
            {cats.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <span className="small muted" style={{ marginLeft: 'auto' }}>
            {rows.length} Fragen · Reihenfolge per Ziehen oder Pfeilen
          </span>
        </div>
        {rows.length ? (
          <ul className="list">
            {rows.map((f) => (
              <li key={f.id} draggable={can('edit') && !q && !cat} onDragStart={() => setDragId(f.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(f.id)} style={{ opacity: dragId === f.id ? 0.5 : 1 }}>
                {can('edit') && !q && !cat && <LuGripVertical aria-hidden style={{ color: 'var(--muted)', marginTop: 4, cursor: 'grab' }} />}
                <details className="grow faq">
                  <summary>
                    <strong>{f.question}</strong> {f.category && <span className="badge">{f.category}</span>}
                  </summary>
                  <div className="prose small" style={{ marginTop: 8 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(f.answer) }} />
                </details>
                {can('edit') && (
                  <div className="row" style={{ flex: 'none' }}>
                    <button className="btn ghost icon sm" aria-label="Nach oben" onClick={() => move(f.id, -1)}>
                      <LuArrowUp />
                    </button>
                    <button className="btn ghost icon sm" aria-label="Nach unten" onClick={() => move(f.id, 1)}>
                      <LuArrowDown />
                    </button>
                    <button className="btn ghost icon sm" aria-label="Bearbeiten" onClick={() => setEdit(f)}>
                      <LuPencil />
                    </button>
                    <button
                      className="btn ghost icon sm"
                      aria-label="In den Papierkorb"
                      onClick={async () => {
                        if (await confirmDialog({ title: 'Frage löschen?', text: 'Die Frage wird in den Papierkorb gelegt.', confirm: 'In den Papierkorb', danger: true })) trash('faqs', [f.id]).catch(toastError);
                      }}
                    >
                      <LuTrash2 />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Noch keine Fragen erfasst">Erfassen Sie häufige Fragen und die abgestimmten Antworten.</Empty>
        )}
      </section>
      {edit && <FaqDialog value={edit} cats={cats} next={faqs.length} onClose={() => setEdit(null)} />}
    </Wrap>
  );
}

function FaqDialog({ value, cats, next, onClose }: { value: Partial<Faq>; cats: string[]; next: number; onClose: () => void }) {
  const [f, setF] = useState({ question: value.question ?? '', answer: value.answer ?? '', category: value.category ?? '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.question.trim()) e.question = 'Bitte die Frage eingeben.';
    if (!f.answer.trim()) e.answer = 'Bitte die Antwort eingeben.';
    setErr(e);
    if (Object.keys(e).length) return;
    await save<Faq>('faqs', { ...value, question: f.question.trim(), answer: f.answer.trim(), category: f.category.trim(), order: value.order ?? next });
    toast('Gespeichert');
    onClose();
  };
  return (
    <Modal
      title={value.id ? 'Frage bearbeiten' : 'Frage hinzufügen'}
      onClose={onClose}
      wide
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
        <Field label="Frage" className="full" error={err.question} htmlFor="fq-q">
          <input id="fq-q" className="input" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} />
        </Field>
        <Field label="Kategorie" htmlFor="fq-c" help="Bestehende wählen oder neue eingeben">
          <input id="fq-c" className="input" list="fq-cats" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
          <datalist id="fq-cats">
            {cats.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Antwort" className="full" error={err.answer} htmlFor="fq-a" help="- Liste, **fett** möglich">
          <textarea id="fq-a" className="textarea" rows={10} value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
