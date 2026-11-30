import { useState } from 'react';
import { LuCopy, LuExternalLink, LuLightbulb, LuPencil, LuPlus, LuStar, LuThumbsDown, LuThumbsUp, LuTrash2 } from 'react-icons/lu';
import { DataTable } from '../components/DataTable';
import { useLive } from '../components/hooks';
import { confirmDialog, Empty, Field, Modal, toast, toastError } from '../components/ui';
import { exportCsv, exportXlsx, type Column } from '../lib/dataio';
import { parseIdeas } from '../lib/markdown';
import { bulkPatch, can, isActive, log, save, stamp, trash } from '../lib/repo';
import * as db from '../lib/db';
import { IDEA_RATING_LABEL, type Idea, type IdeaRating } from '../lib/types';
import { download, fileStamp, fmtDate, guillemets, swissify } from '../lib/util';

const COLS: Column<Idea>[] = [
  { key: 'title', label: 'Idee', get: (i) => i.title },
  { key: 'category', label: 'Kategorie', get: (i) => i.category },
  { key: 'rating', label: 'Bewertung', get: (i) => IDEA_RATING_LABEL[i.rating] },
  { key: 'score', label: 'Sterne', get: (i) => i.score },
  { key: 'description', label: 'Beschreibung', get: (i) => i.description },
  { key: 'notes', label: 'Notizen', get: (i) => i.notes },
  { key: 'createdAt', label: 'Erfasst', get: (i) => fmtDate(i.createdAt) },
];
const ratingBadge = (r: IdeaRating) => (r === 'weiterverfolgen' ? 'ok' : r === 'verwerfen' ? 'err' : 'info');

export function buildIdeaPrompt(o: { goal: string; audience: string; channels: string; count: number; budget: string; existing: string[] }): string {
  return `Du bist Kampagnenstratege für eine eidgenössische Volksinitiative in der Schweiz: die Grundrechtsinitiative (grundrechtsinitiative.ch).
Entwickle ${o.count} innovative, umsetzbare Marketingideen.

ZIEL: ${o.goal || 'Bekanntheit steigern und Unterschriften sammeln'}
ZIELGRUPPE: ${o.audience || 'Stimmberechtigte in der ganzen Schweiz'}
KANÄLE: ${o.channels || 'frei wählbar (online und offline)'}
BUDGET: ${o.budget || 'klein, viel Eigenleistung'}

REGELN
- Schweizer Hochdeutsch («ss» statt «ß», Guillemets).
- Seriös, faktenbasiert, respektvoll; keine irreführenden Aussagen.
- Keine Wiederholung dieser bestehenden Ideen: ${o.existing.slice(0, 30).join('; ') || 'keine'}.

FORMAT (genau so, für den Import):
1. **Titel der Idee**: Beschreibung in 2–4 Sätzen (Umsetzung, Aufwand, erwartete Wirkung).
Kategorie: Social Media | Veranstaltung | Presse | Guerilla | Partnerschaft | Online | Print | Sonstiges`;
}

export function InnovationPage() {
  const ideas = useLive<Idea>('ideas', isActive).data;
  const [rating, setRating] = useState<IdeaRating | ''>('');
  const [cat, setCat] = useState('');
  const [gen, setGen] = useState(false);
  const [edit, setEdit] = useState<Partial<Idea> | null>(null);
  const cats = [...new Set(ideas.map((i) => i.category).filter(Boolean))].sort();
  const rows = ideas.filter((i) => (!rating || i.rating === rating) && (!cat || i.category === cat));
  const rate = (ids: string[], r: IdeaRating) => bulkPatch<Idea>('ideas', ids, { rating: r }, `Bewertung: ${IDEA_RATING_LABEL[r]}`).catch(toastError);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="small muted">Innovation</div>
          <h1>Innovatives Marketing</h1>
          <div className="sub">Marketingideen für die Grundrechtsinitiative entwickeln, bewerten und weiterverfolgen.</div>
        </div>
        <div className="actions">
          <button className="btn" disabled={!can('edit')} onClick={() => setEdit({ rating: 'offen', score: 0 })}>
            <LuPlus /> Idee manuell erfassen
          </button>
          <button className="btn primary" disabled={!can('edit')} onClick={() => setGen(true)}>
            <LuLightbulb /> Ideen mit ChatGPT entwickeln
          </button>
        </div>
      </div>
      <div className="grid g-3" style={{ marginBottom: 16 }}>
        {(['offen', 'weiterverfolgen', 'verwerfen'] as IdeaRating[]).map((r) => (
          <button key={r} className="card kpi kpi-link" style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', borderColor: rating === r ? 'var(--primary)' : undefined }} aria-pressed={rating === r} onClick={() => setRating(rating === r ? '' : r)}>
            <span className="label">{IDEA_RATING_LABEL[r]}</span>
            <span className="value">{ideas.filter((i) => i.rating === r).length}</span>
            <span className="hint">{r === 'offen' ? 'noch nicht bewertet' : r === 'weiterverfolgen' ? 'für die Umsetzung vorgesehen' : 'nicht weiterverfolgt'}</span>
          </button>
        ))}
      </div>
      <DataTable<Idea>
        id="ideas"
        rows={rows}
        initialSort={{ key: 'created', dir: 'desc' }}
        onOpen={(i) => setEdit(i)}
        filters={
          <>
            <select className="select" aria-label="Bewertung" value={rating} onChange={(e) => setRating(e.target.value as IdeaRating | '')}>
              <option value="">Alle Bewertungen</option>
              {Object.entries(IDEA_RATING_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select className="select" aria-label="Kategorie" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Alle Kategorien</option>
              {cats.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </>
        }
        toolbarRight={
          <>
            <button className="btn sm" onClick={() => download(exportCsv(rows, COLS), `ideen-${fileStamp()}.csv`)}>
              CSV
            </button>
            <button className="btn sm" onClick={async () => download(await exportXlsx(rows, COLS, 'Ideen'), `ideen-${fileStamp()}.xlsx`)}>
              Excel
            </button>
          </>
        }
        columns={[
          { key: 'title', label: 'Idee', sort: (i) => i.title, search: (i) => `${i.title} ${i.description} ${i.category} ${i.notes}`, render: (i) => <span className="cell-main" onClick={() => setEdit(i)}>{i.title}</span> },
          { key: 'category', label: 'Kategorie', sort: (i) => i.category, render: (i) => (i.category ? <span className="badge">{i.category}</span> : '–') },
          { key: 'rating', label: 'Bewertung', sort: (i) => i.rating, render: (i) => <span className={`badge ${ratingBadge(i.rating)}`}>{IDEA_RATING_LABEL[i.rating]}</span> },
          { key: 'score', label: 'Sterne', sort: (i) => i.score, render: (i) => <Stars value={i.score} /> },
          { key: 'created', label: 'Erfasst', sort: (i) => i.createdAt, render: (i) => <span className="small nowrap">{fmtDate(i.createdAt)}</span> },
          { key: 'origin', label: 'Herkunft', defaultHidden: true, sort: (i) => i.origin, render: (i) => (i.origin === 'chat' ? 'ChatGPT' : 'manuell') },
        ]}
        menu={(i) => [
          { label: 'Bearbeiten', icon: <LuPencil />, run: () => setEdit(i) },
          { label: 'Weiterverfolgen', icon: <LuThumbsUp />, sep: true, run: () => rate([i.id], 'weiterverfolgen'), disabled: !can('edit') },
          { label: 'Verwerfen', icon: <LuThumbsDown />, run: () => rate([i.id], 'verwerfen'), disabled: !can('edit') },
          { label: 'In den Papierkorb', icon: <LuTrash2 />, danger: true, sep: true, run: () => trash('ideas', [i.id]).catch(toastError), disabled: !can('delete') },
        ]}
        bulk={(sel, clear) => (
          <>
            <button className="btn sm" disabled={!can('edit')} onClick={() => rate(sel.map((i) => i.id), 'weiterverfolgen').then(clear)}>
              <LuThumbsUp /> Weiterverfolgen
            </button>
            <button className="btn sm" disabled={!can('edit')} onClick={() => rate(sel.map((i) => i.id), 'verwerfen').then(clear)}>
              <LuThumbsDown /> Verwerfen
            </button>
            <button
              className="btn sm"
              disabled={!can('delete')}
              onClick={async () => {
                if (await confirmDialog({ title: 'Ideen löschen?', text: `${sel.length} Ideen werden in den Papierkorb gelegt.`, confirm: 'In den Papierkorb', danger: true })) {
                  await trash('ideas', sel.map((i) => i.id)).catch(toastError);
                  clear();
                }
              }}
            >
              <LuTrash2 /> Löschen
            </button>
          </>
        )}
        empty={<Empty icon={<LuLightbulb />} title="Noch keine Ideen">Entwickeln Sie Ideen mit Ihrem ChatGPT-Konto oder erfassen Sie sie manuell.</Empty>}
      />
      {gen && <GenerateDialog existing={ideas.map((i) => i.title)} onClose={() => setGen(false)} />}
      {edit && <IdeaDialog value={edit} cats={cats} onClose={() => setEdit(null)} />}
    </div>
  );
}

function Stars({ value, onChange }: { value: number; onChange?: (n: number) => void }) {
  return (
    <span className="stars" role={onChange ? 'radiogroup' : 'img'} aria-label={`${value} von 5 Sternen`}>
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} Sterne`} className={n <= value ? 'on' : ''} onClick={() => onChange(value === n ? 0 : n)}>
            <LuStar />
          </button>
        ) : (
          <LuStar key={n} className={n <= value ? 'on' : ''} aria-hidden />
        ),
      )}
    </span>
  );
}

function GenerateDialog({ existing, onClose }: { existing: string[]; onClose: () => void }) {
  const [o, setO] = useState({ goal: '', audience: '', channels: '', count: 8, budget: '' });
  const [answer, setAnswer] = useState('');
  const parsed = answer.trim() ? parseIdeas(guillemets(swissify(answer))) : [];
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const prompt = buildIdeaPrompt({ ...o, existing });
  const store = async () => {
    const list = parsed.filter((_, i) => !skip.has(i)).map((p) => stamp<Idea>({ title: p.title, description: p.description, category: p.category, rating: 'offen', score: 0, notes: '', origin: 'chat', prompt } as Idea));
    await db.bulkPut('ideas', list);
    for (const i of list) await log('ideas', i as never, 'erstellt', undefined, undefined, 'Aus ChatGPT-Antwort übernommen');
    toast(`${list.length} Ideen gespeichert`);
    onClose();
  };
  return (
    <Modal
      title="Ideen mit ChatGPT entwickeln (manuell)"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!parsed.length || parsed.length === skip.size} onClick={() => store().catch(toastError)}>
            {parsed.length - skip.size} Ideen speichern
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Keine automatische Verbindung: Sie kopieren den Auftrag in Ihr ChatGPT-Konto und fügen die Antwort unten ein.</p>
        <div className="form-grid">
          <Field label="Ziel" htmlFor="ig-g">
            <input id="ig-g" className="input" value={o.goal} onChange={(e) => setO({ ...o, goal: e.target.value })} placeholder="z. B. 10 000 Unterschriften bis März" />
          </Field>
          <Field label="Zielgruppe" htmlFor="ig-a">
            <input id="ig-a" className="input" value={o.audience} onChange={(e) => setO({ ...o, audience: e.target.value })} placeholder="z. B. junge Erwachsene, Gewerbe" />
          </Field>
          <Field label="Kanäle" htmlFor="ig-c">
            <input id="ig-c" className="input" value={o.channels} onChange={(e) => setO({ ...o, channels: e.target.value })} placeholder="z. B. Instagram, Strassenaktionen" />
          </Field>
          <Field label="Budget" htmlFor="ig-b">
            <input id="ig-b" className="input" value={o.budget} onChange={(e) => setO({ ...o, budget: e.target.value })} placeholder="z. B. CHF 2 000" />
          </Field>
          <Field label="Anzahl Ideen" htmlFor="ig-n">
            <select id="ig-n" className="select" value={o.count} onChange={(e) => setO({ ...o, count: Number(e.target.value) })}>
              {[3, 5, 8, 10, 15].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="row">
          <strong>1.</strong>
          <button className="btn" onClick={() => navigator.clipboard.writeText(prompt).then(() => toast('Auftrag kopiert'))}>
            <LuCopy /> Auftrag kopieren
          </button>
          <a className="btn" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">
            <LuExternalLink /> ChatGPT öffnen
          </a>
        </div>
        <Field label="2. Antwort von ChatGPT hier einfügen" htmlFor="ig-ans">
          <textarea id="ig-ans" className="textarea" rows={8} value={answer} onChange={(e) => (setAnswer(e.target.value), setSkip(new Set()))} />
        </Field>
        {parsed.length > 0 && (
          <div className="stack">
            <strong className="small">3. Erkannte Ideen prüfen ({parsed.length})</strong>
            <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border-soft)', borderRadius: 4 }}>
              {parsed.map((p, i) => (
                <label key={i} className="check" style={{ display: 'flex', alignItems: 'flex-start', padding: '8px 10px', borderBottom: '1px solid var(--border-soft)' }}>
                  <input type="checkbox" checked={!skip.has(i)} onChange={() => setSkip((s) => (s.has(i) ? new Set([...s].filter((x) => x !== i)) : new Set([...s, i])))} />
                  <span>
                    <strong>{p.title}</strong> {p.category && <span className="badge">{p.category}</span>}
                    <div className="small muted">{p.description}</div>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function IdeaDialog({ value, cats, onClose }: { value: Partial<Idea>; cats: string[]; onClose: () => void }) {
  const [f, setF] = useState({ title: value.title ?? '', description: value.description ?? '', category: value.category ?? '', rating: value.rating ?? 'offen', score: value.score ?? 0, notes: value.notes ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const ro = !can('edit');
  const submit = async () => {
    if (!f.title.trim()) return setErr('Bitte einen Titel eingeben.');
    await save<Idea>('ideas', { ...value, ...f, title: f.title.trim(), description: f.description.trim(), category: f.category.trim(), notes: f.notes.trim(), origin: value.origin ?? 'manuell' });
    toast('Idee gespeichert');
    onClose();
  };
  return (
    <Modal
      title={value.id ? 'Idee bearbeiten' : 'Idee erfassen'}
      onClose={onClose}
      wide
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
      <div className="form-grid">
        <Field label="Titel" className="full" error={err ?? undefined} htmlFor="id-t">
          <input id="id-t" className="input" readOnly={ro} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <Field label="Kategorie" htmlFor="id-c">
          <input id="id-c" className="input" list="id-cats" readOnly={ro} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
          <datalist id="id-cats">
            {[...new Set([...cats, 'Social Media', 'Veranstaltung', 'Presse', 'Guerilla', 'Partnerschaft', 'Online', 'Print'])].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <div className="field">
          <span className="label">Bewertung</span>
          <div className="btn-group" role="group" aria-label="Bewertung">
            {(['weiterverfolgen', 'offen', 'verwerfen'] as IdeaRating[]).map((r) => (
              <button key={r} type="button" className="btn" disabled={ro} aria-pressed={f.rating === r} onClick={() => setF({ ...f, rating: r })}>
                {r === 'weiterverfolgen' ? <LuThumbsUp /> : r === 'verwerfen' ? <LuThumbsDown /> : null} {IDEA_RATING_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="label">Einschätzung</span>
          <Stars value={f.score} onChange={ro ? undefined : (n) => setF({ ...f, score: n })} />
        </div>
        <Field label="Beschreibung" className="full" htmlFor="id-d">
          <textarea id="id-d" className="textarea" rows={6} readOnly={ro} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <Field label="Notizen" className="full" htmlFor="id-n">
          <textarea id="id-n" className="textarea" rows={3} readOnly={ro} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
