import { useMemo, useState } from 'react';
import { LuCalendarPlus, LuCalendarRange, LuFileDown, LuPencil, LuPlus, LuRepeat, LuSend, LuTrash2 } from 'react-icons/lu';
import { DataTable } from './DataTable';
import { navigate, useLive } from './hooks';
import { Empty, Field, Modal, toast, toastError } from './ui';
import { exportXlsx } from '../lib/dataio';
import { newDraft } from '../lib/drafts';
import { defaultDue, groupLabel, groupOptions, INTERVAL_LABEL, isOpen, planAlerts, plansToIcs, recipientsFor, seriesDates, STATUS_ORDER, type Interval } from '../lib/newsplan';
import { can, isActive, isLive, save, session, trash } from '../lib/repo';
import { PLAN_STATUS_LABEL, type Article, type Contact, type Draft, type NewsPlan, type PlanStatus, type TourEvent, type User } from '../lib/types';
import { download, fileStamp } from '../lib/util';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ch = (iso: string) => (iso ? iso.split('-').reverse().join('.') : '–');
const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'][m - 1]} ${y}`;
};
const BADGE: Record<PlanStatus, string> = { idee: '', geplant: 'info', in_arbeit: 'warn', bereit: 'ok', versendet: 'ok', verschoben: '', abgesagt: '' };

/** News-E-Mail-Planer: geplante Versände in einer Tabelle, direkt auf der Seite «News-E-Mail». */
export function NewsPlanner() {
  const plans = useLive<NewsPlan>('newsPlans', isActive).data;
  const drafts = useLive<Draft>('drafts', isLive).data;
  const articles = useLive<Article>('articles', isActive).data;
  const contacts = useLive<Contact>('contacts', isActive).data;
  const events = useLive<TourEvent>('events', isActive).data;
  const users = useLive<User>('users', isLive).data;
  const [status, setStatus] = useState<PlanStatus | ''>('');
  const [month, setMonth] = useState('');
  const [owner, setOwner] = useState('');
  const [past, setPast] = useState(false);
  const [edit, setEdit] = useState<Partial<NewsPlan> | null>(null);
  const [series, setSeries] = useState(false);
  const t = today();
  const draftOf = (p: NewsPlan) => (p.draftId ? drafts.find((d) => d.id === p.draftId) : undefined);

  const months = useMemo(() => [...new Set(plans.map((p) => p.date.slice(0, 7)))].sort(), [plans]);
  const owners = useMemo(() => [...new Set(plans.map((p) => p.owner).filter(Boolean))].sort(), [plans]);
  const rows = plans.filter((p) => (past || p.date >= t || isOpen(p)) && (!status || p.status === status) && (!month || p.date.startsWith(month)) && (!owner || p.owner === owner));
  const hiddenPast = plans.filter((p) => p.date < t && !isOpen(p)).length;
  const artTitle = (id: string) => articles.find((a) => a.id === id)?.title ?? 'entfernt';

  const startDraft = async (p: NewsPlan) => {
    const existing = draftOf(p);
    if (existing && !existing.deletedAt) return navigate(`/entwurf/${existing.id}`);
    try {
      const d = await newDraft('email');
      const recips = recipientsFor(contacts, p.groups);
      await save<Draft>('drafts', { ...d, title: p.topic || `News-E-Mail ${ch(p.date)}`, subject: p.topic, articleIds: p.articleIds, recipientIds: recips.map((c) => c.id) });
      await save<NewsPlan>('newsPlans', { ...p, draftId: d.id, status: p.status === 'idee' || p.status === 'geplant' ? 'in_arbeit' : p.status }, { note: 'Entwurf erstellt' });
      toast(`Entwurf erstellt: ${recips.length} Empfänger, ${p.articleIds.length} Grundposition(en) übernommen`);
      navigate(`/entwurf/${d.id}`);
    } catch (e) {
      toastError(e);
    }
  };

  const exportExcel = async () => {
    const cols = [
      { key: 'date', label: 'Versanddatum', get: (p: NewsPlan) => ch(p.date) },
      { key: 'time', label: 'Uhrzeit', get: (p: NewsPlan) => p.time },
      { key: 'topic', label: 'Themenschwerpunkt', get: (p: NewsPlan) => p.topic },
      { key: 'articles', label: 'Grundpositionen', get: (p: NewsPlan) => p.articleIds.map(artTitle).join('; ') },
      { key: 'groups', label: 'Zielgruppe', get: (p: NewsPlan) => p.groups.map((g) => groupLabel(g, contacts)).join('; ') },
      { key: 'count', label: 'Adressen', get: (p: NewsPlan) => String(p.sentCount ?? recipientsFor(contacts, p.groups).length) },
      { key: 'occasion', label: 'Anlass', get: (p: NewsPlan) => [p.occasion, events.find((e) => e.id === p.eventId)?.name].filter(Boolean).join(' · ') },
      { key: 'owner', label: 'Verantwortlich', get: (p: NewsPlan) => p.owner },
      { key: 'due', label: 'Entwurf bis', get: (p: NewsPlan) => ch(p.draftDue) },
      { key: 'status', label: 'Status', get: (p: NewsPlan) => PLAN_STATUS_LABEL[p.status] },
      { key: 'notes', label: 'Notizen', get: (p: NewsPlan) => p.notes },
    ];
    download(await exportXlsx([...rows].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)), cols, 'News-E-Mail-Planer'), `news-email-planer-${fileStamp()}.xlsx`);
  };

  return (
    <section className="page-section" id="abschnitt-planer" aria-labelledby="h-planer">
      <div className="page-head">
        <div>
          <h2 id="h-planer" className="section-title">News-E-Mail-Planer</h2>
          <div className="sub">Geplante Versände mit Thema, Grundpositionen und Zielgruppe. Der Planer erinnert; versendet wird wie gewohnt über den Entwurf.</div>
        </div>
        <div className="actions">
          <button className="btn" disabled={!can('edit')} onClick={() => setSeries(true)}>
            <LuRepeat /> Rhythmus anlegen
          </button>
          <button className="btn primary" disabled={!can('edit')} onClick={() => setEdit({})}>
            <LuCalendarPlus /> Versand planen
          </button>
        </div>
      </div>
      <DataTable<NewsPlan>
        id="news-planer"
        rows={rows}
        initialSort={{ key: 'date', dir: 'asc' }}
        onOpen={(p) => setEdit(p)}
        filters={
          <>
            <select className="select" aria-label="Status filtern" value={status} onChange={(e) => setStatus(e.target.value as PlanStatus | '')}>
              <option value="">Alle Status</option>
              {STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {PLAN_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <select className="select" aria-label="Monat filtern" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="">Alle Monate</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            {owners.length > 0 && (
              <select className="select" aria-label="Verantwortliche filtern" value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">Alle Verantwortlichen</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            )}
            <label className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} /> Vergangene anzeigen{hiddenPast ? ` (${hiddenPast})` : ''}
            </label>
          </>
        }
        toolbarRight={
          <>
            <button className="btn sm" disabled={!rows.length} onClick={() => exportExcel().catch(toastError)}>
              <LuFileDown /> Excel
            </button>
            <button className="btn sm" disabled={!rows.length} onClick={() => download(new Blob([plansToIcs(rows)], { type: 'text/calendar' }), `news-email-planer-${fileStamp()}.ics`)}>
              <LuCalendarRange /> Kalender (.ics)
            </button>
          </>
        }
        columns={[
          {
            key: 'date',
            label: 'Versanddatum',
            sort: (p) => `${p.date} ${p.time}`,
            render: (p) => (
              <span className="nowrap">
                <strong>{ch(p.date)}</strong> {p.time}
              </span>
            ),
          },
          {
            key: 'topic',
            label: 'Themenschwerpunkt',
            sort: (p) => p.topic,
            search: (p) => `${p.topic} ${p.occasion} ${p.notes} ${p.owner}`,
            render: (p) => (
              <div>
                <span className="cell-main" onClick={() => setEdit(p)}>
                  {p.topic || <span className="muted">Thema offen</span>}
                </span>
                {planAlerts(p, t, draftOf(p)).map((a) => (
                  <span key={a.kind} className={`badge ${a.kind === 'ohne_entwurf' ? 'warn' : 'err'}`} style={{ marginLeft: 6 }}>
                    {a.text}
                  </span>
                ))}
              </div>
            ),
          },
          { key: 'articles', label: 'Grundpositionen', render: (p) => <span className="small">{p.articleIds.length ? p.articleIds.map(artTitle).join(', ') : '–'}</span> },
          {
            key: 'groups',
            label: 'Zielgruppe',
            render: (p) => (
              <span className="small">
                {p.groups.length ? p.groups.map((g) => groupLabel(g, contacts)).join(', ') : '–'}
                {p.groups.length > 0 && <span className="muted"> · {p.sentCount ?? recipientsFor(contacts, p.groups).length} Adr.</span>}
              </span>
            ),
          },
          { key: 'occasion', label: 'Anlass', render: (p) => <span className="small">{[p.occasion, events.find((e) => e.id === p.eventId)?.name].filter(Boolean).join(' · ') || '–'}</span> },
          { key: 'owner', label: 'Verantwortlich', sort: (p) => p.owner, render: (p) => <span className="small">{p.owner || '–'}</span> },
          { key: 'due', label: 'Entwurf bis', sort: (p) => p.draftDue, render: (p) => <span className="small nowrap">{ch(p.draftDue)}</span> },
          { key: 'status', label: 'Status', sort: (p) => STATUS_ORDER.indexOf(p.status), render: (p) => <span className={`badge ${BADGE[p.status]}`}>{PLAN_STATUS_LABEL[p.status]}</span> },
          {
            key: 'draft',
            label: 'Entwurf',
            render: (p) =>
              draftOf(p) && !draftOf(p)?.deletedAt ? (
                <a className="btn sm" href={`#/entwurf/${p.draftId}`}>
                  Öffnen
                </a>
              ) : isOpen(p) ? (
                <button className="btn sm" disabled={!can('edit')} onClick={() => startDraft(p)}>
                  <LuPlus /> Erstellen
                </button>
              ) : (
                <span className="muted small">–</span>
              ),
          },
          { key: 'notes', label: 'Notizen', defaultHidden: true, render: (p) => <span className="small">{p.notes || '–'}</span> },
        ]}
        menu={(p) => [
          { label: 'Bearbeiten', icon: <LuPencil />, run: () => setEdit(p), disabled: !can('edit') },
          { label: p.draftId ? 'Entwurf öffnen' : 'Entwurf erstellen', icon: <LuSend />, run: () => startDraft(p), disabled: !can('edit') },
          { label: 'In den Papierkorb', icon: <LuTrash2 />, danger: true, sep: true, run: () => trash('newsPlans', [p.id]).then(() => toast('Geplanter Versand im Papierkorb')).catch(toastError), disabled: !can('delete') },
        ]}
        empty={
          <Empty icon={<LuCalendarPlus />} title="Noch keine Versände geplant">
            Planen Sie einen einzelnen Versand oder legen Sie einen Rhythmus an, zum Beispiel alle 2 Wochen dienstags.
          </Empty>
        }
      />
      {edit && <PlanDialog value={edit} onClose={() => setEdit(null)} articles={articles} contacts={contacts} events={events} users={users} onDraft={(p) => (setEdit(null), startDraft(p))} />}
      {series && <SeriesDialog onClose={() => setSeries(false)} users={users} contacts={contacts} />}
    </section>
  );
}

function PlanDialog({ value, onClose, articles, contacts, events, users, onDraft }: { value: Partial<NewsPlan>; onClose: () => void; articles: Article[]; contacts: Contact[]; events: TourEvent[]; users: User[]; onDraft: (p: NewsPlan) => void }) {
  const isNew = !value.id;
  const [f, setF] = useState<Partial<NewsPlan>>({
    date: '',
    time: '08:00',
    topic: '',
    articleIds: [],
    groups: [],
    occasion: '',
    eventId: null,
    owner: session.user?.name ?? '',
    draftDue: '',
    status: 'geplant',
    notes: '',
    ...value,
  });
  const [dueTouched, setDueTouched] = useState(!isNew);
  const [err, setErr] = useState<string | null>(null);
  const ro = !can('edit');
  const opts = groupOptions(contacts);
  const count = recipientsFor(contacts, f.groups ?? []).length;
  const toggle = (k: 'articleIds' | 'groups', v: string) => setF({ ...f, [k]: (f[k] ?? []).includes(v) ? (f[k] ?? []).filter((x) => x !== v) : [...(f[k] ?? []), v] });
  const upcomingEvents = events.filter((e) => e.date >= today() || e.id === f.eventId).sort((a, b) => a.date.localeCompare(b.date));

  const submit = async (thenDraft = false) => {
    if (!f.date || !/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return setErr('Bitte ein Versanddatum wählen.');
    if (f.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.time)) return setErr('Bitte eine Uhrzeit im Format HH:MM (24 Stunden) eingeben.');
    if (f.draftDue && f.draftDue > f.date) return setErr('Die Entwurfsfrist darf nicht nach dem Versanddatum liegen.');
    if (!f.topic?.trim() && f.status !== 'idee' && f.status !== 'geplant') return setErr('Bitte einen Themenschwerpunkt eingeben.');
    try {
      const saved = await save<NewsPlan>('newsPlans', { ...(f as NewsPlan), topic: (f.topic ?? '').trim(), owner: (f.owner ?? '').trim(), draftDue: f.draftDue || defaultDue(f.date) }, { note: isNew ? 'Versand geplant' : undefined });
      toast(isNew ? 'Versand geplant' : 'Gespeichert');
      if (thenDraft) onDraft(saved);
      else onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal
      title={isNew ? 'News-E-Mail planen' : 'Geplanten Versand bearbeiten'}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          {!ro && !f.draftId && f.status !== 'versendet' && f.status !== 'abgesagt' && (
            <button className="btn" onClick={() => submit(true)}>
              <LuSend /> Speichern und Entwurf erstellen
            </button>
          )}
          <button className="btn primary" disabled={ro} onClick={() => submit()}>
            Speichern
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Versanddatum" htmlFor="np-d">
          <input
            id="np-d"
            className="input"
            type="date"
            value={f.date}
            readOnly={ro}
            onChange={(e) => setF({ ...f, date: e.target.value, draftDue: dueTouched ? f.draftDue : e.target.value ? defaultDue(e.target.value) : '' })}
          />
        </Field>
        <Field label="Uhrzeit" htmlFor="np-t" help="24 Stunden, z. B. 08:00">
          <input id="np-t" className="input" value={f.time} readOnly={ro} placeholder="08:00" onChange={(e) => setF({ ...f, time: e.target.value })} />
        </Field>
        <Field label="Themenschwerpunkt" className="full" htmlFor="np-topic">
          <input id="np-topic" className="input" value={f.topic} readOnly={ro} placeholder="z. B. Verfassungsgerichtsbarkeit: Art. 190" onChange={(e) => setF({ ...f, topic: e.target.value })} />
        </Field>
        <Field label="Grundpositionen" className="full" help="Textgrundlage für den Entwurf">
          <div className="row" role="group" aria-label="Grundpositionen">
            {articles.length ? (
              articles.map((a) => (
                <button key={a.id} type="button" className="chip" aria-pressed={(f.articleIds ?? []).includes(a.id)} disabled={ro} onClick={() => toggle('articleIds', a.id)}>
                  {a.title}
                </button>
              ))
            ) : (
              <span className="small muted">Noch keine Grundpositionen geladen.</span>
            )}
          </div>
        </Field>
        <Field label="Zielgruppe" className="full" help={f.groups?.length ? `${count} aktive Adressen` : 'Gruppen aus der E-Mail-Versandliste'}>
          <div className="row" role="group" aria-label="Zielgruppe">
            {opts.length ? (
              opts.map((o) => (
                <button key={o.value} type="button" className="chip" aria-pressed={(f.groups ?? []).includes(o.value)} disabled={ro} onClick={() => toggle('groups', o.value)}>
                  {o.label}
                </button>
              ))
            ) : (
              <span className="small muted">Noch keine Kontakte geladen.</span>
            )}
          </div>
        </Field>
        <Field label="Anlass" htmlFor="np-occ" help="Bezug, z. B. Abstimmung oder Medienbericht">
          <input id="np-occ" className="input" value={f.occasion} readOnly={ro} onChange={(e) => setF({ ...f, occasion: e.target.value })} />
        </Field>
        <Field label="Tournee-Termin" htmlFor="np-ev">
          <select id="np-ev" className="select" value={f.eventId ?? ''} disabled={ro} onChange={(e) => setF({ ...f, eventId: e.target.value || null })}>
            <option value="">Kein Tournee-Termin</option>
            {upcomingEvents.map((e) => (
              <option key={e.id} value={e.id}>
                {ch(e.date)} · {e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Verantwortlich" htmlFor="np-own">
          <input id="np-own" className="input" list="np-users" value={f.owner} readOnly={ro} onChange={(e) => setF({ ...f, owner: e.target.value })} />
          <datalist id="np-users">
            {[...new Set(users.map((u) => u.name))].map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </Field>
        <Field label="Entwurf bis" htmlFor="np-due" help="Standard: 2 Tage vor dem Versand">
          <input id="np-due" className="input" type="date" value={f.draftDue} readOnly={ro} onChange={(e) => (setDueTouched(true), setF({ ...f, draftDue: e.target.value }))} />
        </Field>
        <Field label="Status" htmlFor="np-st">
          <select id="np-st" className="select" value={f.status} disabled={ro} onChange={(e) => setF({ ...f, status: e.target.value as PlanStatus })}>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {PLAN_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Notizen" className="full" htmlFor="np-notes">
          <textarea id="np-notes" className="textarea" rows={3} value={f.notes} readOnly={ro} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        {f.status === 'versendet' && f.sentAt && (
          <div className="alert info small full">
            Versendet am {new Date(f.sentAt).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })}
            {f.sentCount != null ? ` an ${f.sentCount} Empfänger` : ''}.
          </div>
        )}
        {err && (
          <div className="alert err small full" role="alert">
            {err}
          </div>
        )}
      </div>
    </Modal>
  );
}

function SeriesDialog({ onClose, users, contacts }: { onClose: () => void; users: User[]; contacts: Contact[] }) {
  const [f, setF] = useState({ start: '', time: '08:00', interval: '2wochen' as Interval, until: '', owner: session.user?.name ?? '', groups: [] as string[] });
  const [err, setErr] = useState<string | null>(null);
  const dates = f.start && f.until && f.until >= f.start ? seriesDates(f.start, f.interval, f.until) : [];
  const opts = groupOptions(contacts);
  const submit = async () => {
    if (!f.start) return setErr('Bitte das erste Versanddatum wählen.');
    if (!f.until || f.until < f.start) return setErr('Bitte ein Enddatum nach dem ersten Versand wählen.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.time)) return setErr('Bitte eine Uhrzeit im Format HH:MM (24 Stunden) eingeben.');
    try {
      for (const d of dates) {
        await save<NewsPlan>('newsPlans', { date: d, time: f.time, topic: '', articleIds: [], groups: f.groups, occasion: '', eventId: null, owner: f.owner.trim(), draftDue: defaultDue(d), status: 'geplant', notes: '' } as unknown as NewsPlan, { note: 'Rhythmus angelegt' });
      }
      toast(`${dates.length} Versände geplant. Tragen Sie nun die Themen ein.`);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Modal
      title="Rhythmus anlegen"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!dates.length} onClick={submit}>
            {dates.length ? `${dates.length} Versände anlegen` : 'Versände anlegen'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Erster Versand" htmlFor="sr-s">
          <input id="sr-s" className="input" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
        </Field>
        <Field label="Uhrzeit" htmlFor="sr-t">
          <input id="sr-t" className="input" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
        </Field>
        <Field label="Wiederholung" htmlFor="sr-i">
          <select id="sr-i" className="select" value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value as Interval })}>
            {(Object.keys(INTERVAL_LABEL) as Interval[]).map((k) => (
              <option key={k} value={k}>
                {INTERVAL_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Bis" htmlFor="sr-u">
          <input id="sr-u" className="input" type="date" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} />
        </Field>
        <Field label="Verantwortlich" htmlFor="sr-o">
          <input id="sr-o" className="input" list="sr-users" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} />
          <datalist id="sr-users">
            {[...new Set(users.map((u) => u.name))].map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </Field>
        <Field label="Zielgruppe (optional)" className="full">
          <div className="row" role="group" aria-label="Zielgruppe für alle Termine">
            {opts.map((o) => (
              <button key={o.value} type="button" className="chip" aria-pressed={f.groups.includes(o.value)} onClick={() => setF({ ...f, groups: f.groups.includes(o.value) ? f.groups.filter((x) => x !== o.value) : [...f.groups, o.value] })}>
                {o.label}
              </button>
            ))}
          </div>
        </Field>
        <div className="full small">
          {dates.length ? (
            <>
              <strong>{dates.length} Termine:</strong> {dates.slice(0, 8).map(ch).join(', ')}
              {dates.length > 8 ? ' …' : ''}
            </>
          ) : (
            <span className="muted">Wählen Sie erstes Datum und Enddatum, um die Termine zu sehen.</span>
          )}
        </div>
        {err && (
          <div className="alert err small full" role="alert">
            {err}
          </div>
        )}
      </div>
    </Modal>
  );
}
