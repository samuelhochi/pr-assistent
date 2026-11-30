import { useMemo, useState } from 'react';
import { LuCalendarPlus, LuChevronLeft, LuChevronRight, LuDownload, LuMapPin, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu';
import { DataTable } from '../components/DataTable';
import { useLive } from '../components/hooks';
import { confirmDialog, Empty, Field, Modal, toast, toastError } from '../components/ui';
import { can, isActive, save, trash } from '../lib/repo';
import { EVENT_STATUS_LABEL, type Partner, type TourEvent } from '../lib/types';
import { download, fileStamp, fmtDate } from '../lib/util';
import { toIcs } from '../lib/ics';
import { isEmail } from '../lib/validate';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtYmd = (s: string) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '–');

export function TourPage() {
  const events = useLive<TourEvent>('events', isActive).data;
  const partners = useLive<Partner>('partners', isActive).data;
  const [tab, setTab] = useState<'kalender' | 'liste' | 'partner'>('kalender');
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [edit, setEdit] = useState<Partial<TourEvent> | null>(null);
  const [editPartner, setEditPartner] = useState<Partial<Partner> | null>(null);
  const today = ymd(new Date());
  const upcoming = events.filter((e) => e.date >= today && e.status !== 'abgesagt').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  const cells = useMemo(() => {
    const first = new Date(month);
    const offset = (first.getDay() + 6) % 7; // Montag zuerst
    const start = new Date(first);
    start.setDate(1 - offset);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [month]);
  const partnerNames = (e: TourEvent) => e.partnerIds.map((id) => partners.find((p) => p.id === id)?.organisation).filter(Boolean).join(', ');

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Schweizer Tournee</h1>
          <div className="sub">Veranstaltungen der Grundrechtsinitiative und ihre Partner. {upcoming.length ? `Nächster Termin: ${upcoming[0].name}, ${fmtYmd(upcoming[0].date)}.` : ''}</div>
        </div>
        <div className="actions">
          <button className="btn" disabled={!events.length} onClick={() => download(new Blob([toIcs(events, partners)], { type: 'text/calendar' }), `tournee-${fileStamp()}.ics`)}>
            <LuDownload /> Kalenderdatei (.ics)
          </button>
          <button className="btn" disabled={!can('edit')} onClick={() => setEditPartner({})}>
            <LuPlus /> Partner erfassen
          </button>
          <button className="btn primary" disabled={!can('edit')} onClick={() => setEdit({ date: today })}>
            <LuCalendarPlus /> Neuen Event erfassen
          </button>
        </div>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'kalender'} onClick={() => setTab('kalender')}>
          Kalender
        </button>
        <button role="tab" aria-selected={tab === 'liste'} onClick={() => setTab('liste')}>
          Veranstaltungen ({events.length})
        </button>
        <button role="tab" aria-selected={tab === 'partner'} onClick={() => setTab('partner')}>
          Veranstaltungspartner ({partners.length})
        </button>
      </div>

      {tab === 'kalender' && (
        <section className="card">
          <div className="card-head">
            <button className="btn ghost icon sm" aria-label="Vorheriger Monat" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
              <LuChevronLeft />
            </button>
            <h2 style={{ minWidth: 160, textAlign: 'center' }} aria-live="polite">
              {MONTHS[month.getMonth()]} {month.getFullYear()}
            </h2>
            <button className="btn ghost icon sm" aria-label="Nächster Monat" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
              <LuChevronRight />
            </button>
            <button className="btn sm" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
              Heute
            </button>
          </div>
          <div className="calendar" role="grid" aria-label={`Kalender ${MONTHS[month.getMonth()]} ${month.getFullYear()}`}>
            {DAYS.map((d) => (
              <div key={d} className="cal-head" role="columnheader">
                {d}
              </div>
            ))}
            {cells.map((d) => {
              const key = ymd(d);
              const evs = events.filter((e) => e.date === key).sort((a, b) => a.time.localeCompare(b.time));
              const other = d.getMonth() !== month.getMonth();
              return (
                <div key={key} role="gridcell" className={`cal-cell ${other ? 'other' : ''} ${key === today ? 'today' : ''}`} onDoubleClick={() => can('edit') && setEdit({ date: key })}>
                  <div className="cal-day">{d.getDate()}</div>
                  {evs.map((e) => (
                    <button key={e.id} className={`cal-event ${e.status}`} onClick={() => setEdit(e)} title={`${e.time} ${e.name} – ${e.location}`}>
                      {e.time && <strong>{e.time}</strong>} {e.name}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
          <div className="table-foot">Doppelklick auf einen Tag erfasst einen neuen Event an diesem Datum.</div>
        </section>
      )}

      {tab === 'liste' && (
        <DataTable<TourEvent>
          id="events"
          rows={events}
          initialSort={{ key: 'date', dir: 'asc' }}
          onOpen={(e) => setEdit(e)}
          columns={[
            { key: 'date', label: 'Datum', sort: (e) => e.date + e.time, render: (e) => <span className="nowrap">{fmtYmd(e.date)}</span> },
            { key: 'time', label: 'Zeit', sort: (e) => e.time, render: (e) => e.time || '–' },
            { key: 'name', label: 'Veranstaltung', sort: (e) => e.name, search: (e) => `${e.name} ${e.location} ${partnerNames(e)} ${e.notes}`, render: (e) => <span className="cell-main" onClick={() => setEdit(e)}>{e.name}</span> },
            { key: 'location', label: 'Ort', sort: (e) => e.location, render: (e) => e.location },
            { key: 'partner', label: 'Partner', sort: partnerNames, render: (e) => <span className="small">{partnerNames(e) || '–'}</span> },
            { key: 'status', label: 'Status', sort: (e) => e.status, render: (e) => <span className={`badge ${e.status === 'bestaetigt' ? 'ok' : e.status === 'abgesagt' ? 'err' : e.status === 'durchgefuehrt' ? '' : 'info'}`}>{EVENT_STATUS_LABEL[e.status]}</span> },
          ]}
          menu={(e) => [
            { label: 'Bearbeiten', icon: <LuPencil />, run: () => setEdit(e) },
            { label: 'Löschen', icon: <LuTrash2 />, danger: true, sep: true, disabled: !can('delete'), run: () => trash('events', [e.id]).then(() => toast('In den Papierkorb gelegt')).catch(toastError) },
          ]}
          bulk={(sel, clear) => (
            <button
              className="btn sm"
              disabled={!can('delete')}
              onClick={async () => {
                if (await confirmDialog({ title: 'Veranstaltungen löschen?', text: `${sel.length} Veranstaltungen werden in den Papierkorb gelegt.`, confirm: 'In den Papierkorb', danger: true })) {
                  await trash('events', sel.map((e) => e.id)).catch(toastError);
                  clear();
                }
              }}
            >
              <LuTrash2 /> Löschen
            </button>
          )}
          empty={<Empty icon={<LuMapPin />} title="Noch keine Veranstaltungen" />}
        />
      )}

      {tab === 'partner' && (
        <DataTable<Partner>
          id="partners"
          rows={partners}
          initialSort={{ key: 'org', dir: 'asc' }}
          onOpen={(p) => setEditPartner(p)}
          columns={[
            { key: 'org', label: 'Organisation', sort: (p) => p.organisation, search: (p) => `${p.organisation} ${p.contactPerson} ${p.email} ${p.address} ${p.info}`, render: (p) => <span className="cell-main" onClick={() => setEditPartner(p)}>{p.organisation}</span> },
            { key: 'contact', label: 'Kontaktperson', sort: (p) => p.contactPerson, render: (p) => p.contactPerson || '–' },
            { key: 'phone', label: 'Telefon', sort: (p) => p.phone, render: (p) => (p.phone ? <a href={`tel:${p.phone.replace(/\s/g, '')}`}>{p.phone}</a> : '–') },
            { key: 'email', label: 'E-Mail', sort: (p) => p.email, render: (p) => (p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : '–') },
            { key: 'web', label: 'Webseite', defaultHidden: true, sort: (p) => p.website, render: (p) => (p.website ? <a href={p.website} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, '')}</a> : '–') },
            { key: 'events', label: 'Veranstaltungen', align: 'right', sort: (p) => events.filter((e) => e.partnerIds.includes(p.id)).length, render: (p) => events.filter((e) => e.partnerIds.includes(p.id)).length },
          ]}
          menu={(p) => [
            { label: 'Bearbeiten', icon: <LuPencil />, run: () => setEditPartner(p) },
            { label: 'Löschen', icon: <LuTrash2 />, danger: true, sep: true, disabled: !can('delete'), run: () => trash('partners', [p.id]).then(() => toast('In den Papierkorb gelegt')).catch(toastError) },
          ]}
          empty={<Empty title="Noch keine Veranstaltungspartner" />}
        />
      )}

      {edit && <EventDialog value={edit} partners={partners} onClose={() => setEdit(null)} onNewPartner={() => setEditPartner({})} />}
      {editPartner && <PartnerDialog value={editPartner} onClose={() => setEditPartner(null)} />}
    </div>
  );
}

function EventDialog({ value, partners, onClose, onNewPartner }: { value: Partial<TourEvent>; partners: Partner[]; onClose: () => void; onNewPartner: () => void }) {
  const [f, setF] = useState({ name: value.name ?? '', location: value.location ?? '', date: value.date ?? '', time: value.time ?? '', partnerIds: value.partnerIds ?? [], notes: value.notes ?? '', status: value.status ?? 'geplant' });
  const [err, setErr] = useState<Record<string, string>>({});
  const ro = !can('edit');
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = 'Bitte einen Veranstaltungsnamen eingeben.';
    if (!f.location.trim()) e.location = 'Bitte den Ort eingeben.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) e.date = 'Bitte ein Datum wählen.';
    if (f.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.time)) e.time = 'Bitte als HH:MM (24 Stunden) eingeben.';
    setErr(e);
    if (Object.keys(e).length) return;
    await save<TourEvent>('events', { ...value, ...f, name: f.name.trim(), location: f.location.trim(), notes: f.notes.trim(), status: f.status as TourEvent['status'] });
    toast(value.id ? 'Veranstaltung gespeichert' : 'Veranstaltung erfasst');
    onClose();
  };
  return (
    <Modal
      title={value.id ? 'Veranstaltung bearbeiten' : 'Neuen Event erfassen'}
      onClose={onClose}
      wide
      footer={
        <>
          {value.id && can('delete') && (
            <button
              className="btn danger"
              style={{ marginRight: 'auto' }}
              onClick={async () => {
                if (await confirmDialog({ title: 'Veranstaltung löschen?', text: 'Die Veranstaltung wird in den Papierkorb gelegt.', confirm: 'In den Papierkorb', danger: true })) {
                  await trash('events', [value.id!]);
                  onClose();
                }
              }}
            >
              <LuTrash2 /> Löschen
            </button>
          )}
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
        <Field label="Veranstaltungsname" className="full" error={err.name} htmlFor="ev-n">
          <input id="ev-n" className="input" readOnly={ro} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Veranstaltungsort" className="full" error={err.location} htmlFor="ev-o" help="Lokal, Adresse, Ort">
          <input id="ev-o" className="input" readOnly={ro} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
        </Field>
        <Field label="Datum" error={err.date} htmlFor="ev-d" help={f.date ? fmtYmd(f.date) : 'TT.MM.JJJJ'}>
          <input id="ev-d" className="input" type="date" lang="de-CH" readOnly={ro} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Uhrzeit" error={err.time} htmlFor="ev-t" help="24 Stunden, z. B. 19:30">
          <input id="ev-t" className="input" inputMode="numeric" placeholder="HH:MM" readOnly={ro} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value.trim() })} />
        </Field>
        <Field label="Status" htmlFor="ev-s">
          <select id="ev-s" className="select" disabled={ro} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as TourEvent['status'] })}>
            {Object.entries(EVENT_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <div className="field full">
          <span className="label">Veranstaltungspartner</span>
          <div className="row" role="group" aria-label="Partner zuordnen">
            {partners.map((p) => (
              <button
                key={p.id}
                type="button"
                className="chip"
                disabled={ro}
                aria-pressed={f.partnerIds.includes(p.id)}
                onClick={() => setF({ ...f, partnerIds: f.partnerIds.includes(p.id) ? f.partnerIds.filter((x) => x !== p.id) : [...f.partnerIds, p.id] })}
              >
                {p.organisation}
              </button>
            ))}
            {!ro && (
              <button type="button" className="chip" onClick={onNewPartner}>
                + Neuer Partner
              </button>
            )}
          </div>
          {f.partnerIds.length > 0 && (
            <div className="partner-block small">
              {f.partnerIds.map((id) => {
                const p = partners.find((x) => x.id === id);
                return p ? (
                  <div key={id}>
                    <strong>{p.organisation}</strong>
                    {p.contactPerson ? ` · ${p.contactPerson}` : ''}
                    {p.phone ? ` · ${p.phone}` : ''}
                    {p.email ? ` · ${p.email}` : ''}
                  </div>
                ) : null;
              })}
            </div>
          )}
        </div>
        <Field label="Notizen" className="full" htmlFor="ev-no">
          <textarea id="ev-no" className="textarea" rows={3} readOnly={ro} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function PartnerDialog({ value, onClose }: { value: Partial<Partner>; onClose: () => void }) {
  const [f, setF] = useState({ organisation: value.organisation ?? '', contactPerson: value.contactPerson ?? '', address: value.address ?? '', phone: value.phone ?? '', email: value.email ?? '', website: value.website ?? '', info: value.info ?? '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const ro = !can('edit');
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.organisation.trim()) e.organisation = 'Bitte den Namen der Organisation eingeben.';
    if (f.email && !isEmail(f.email)) e.email = 'Ungültige E-Mail-Adresse.';
    if (f.website && !/^https?:\/\/\S+\.\S+/.test(f.website)) e.website = 'Bitte mit https:// beginnen.';
    setErr(e);
    if (Object.keys(e).length) return;
    await save<Partner>('partners', { ...value, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])) });
    toast(value.id ? 'Partner gespeichert' : 'Partner erfasst');
    onClose();
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title={value.id ? 'Veranstaltungspartner bearbeiten' : 'Veranstaltungspartner erfassen'}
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
        <Field label="Name der Organisation" className="full" error={err.organisation} htmlFor="pa-o">
          <input id="pa-o" className="input" readOnly={ro} value={f.organisation} onChange={set('organisation')} />
        </Field>
        <Field label="Kontaktperson" htmlFor="pa-k">
          <input id="pa-k" className="input" readOnly={ro} value={f.contactPerson} onChange={set('contactPerson')} />
        </Field>
        <Field label="Telefonnummer" htmlFor="pa-t">
          <input id="pa-t" className="input" type="tel" readOnly={ro} value={f.phone} onChange={set('phone')} placeholder="+41 …" />
        </Field>
        <Field label="E-Mail-Adresse" error={err.email} htmlFor="pa-e">
          <input id="pa-e" className="input" type="email" readOnly={ro} value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Webseite" error={err.website} htmlFor="pa-w">
          <input id="pa-w" className="input" readOnly={ro} value={f.website} onChange={set('website')} placeholder="https://" />
        </Field>
        <Field label="Adresse" className="full" htmlFor="pa-a">
          <textarea id="pa-a" className="textarea" rows={2} readOnly={ro} value={f.address} onChange={set('address')} />
        </Field>
        <Field label="Weitere relevante Informationen" className="full" htmlFor="pa-i">
          <textarea id="pa-i" className="textarea" rows={4} readOnly={ro} value={f.info} onChange={set('info')} />
        </Field>
      </div>
    </Modal>
  );
}

export { fmtDate };
