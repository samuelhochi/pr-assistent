import { useEffect, useState } from 'react';
import { LuFileDown, LuInbox, LuMail, LuPencil, LuPlus, LuRefreshCw, LuTrash2 } from 'react-icons/lu';
import { DataTable } from '../components/DataTable';
import { useLive, useRoute, useSetting } from '../components/hooks';
import { confirmDialog, Empty, Field, Modal, toast, toastError } from '../components/ui';
import { exportCsv, exportXlsx, type Column } from '../lib/dataio';
import { importFromInbox, isOverdue } from '../lib/requests';
import { archive, bulkPatch, can, isActive, save, trash } from '../lib/repo';
import { REQUEST_STATUS_LABEL, type MediaRequest, type RequestStatus, type User } from '../lib/types';
import { download, fileStamp, fmtDate, fmtDateTime, parseDate } from '../lib/util';
import { isEmail } from '../lib/validate';

const COLS: Column<MediaRequest>[] = [
  { key: 'receivedAt', label: 'Eingang', get: (r) => fmtDateTime(r.receivedAt) },
  { key: 'medium', label: 'Medium', get: (r) => r.medium },
  { key: 'journalist', label: 'Journalist/in', get: (r) => r.journalist },
  { key: 'email', label: 'E-Mail', get: (r) => r.email },
  { key: 'phone', label: 'Telefon', get: (r) => r.phone },
  { key: 'subject', label: 'Thema', get: (r) => r.subject },
  { key: 'deadline', label: 'Frist', get: (r) => fmtDate(r.deadline) },
  { key: 'status', label: 'Status', get: (r) => REQUEST_STATUS_LABEL[r.status] },
  { key: 'notes', label: 'Notizen', get: (r) => r.notes },
  { key: 'message', label: 'Nachricht', get: (r) => r.message },
];
const badge = (s: RequestStatus) => (s === 'neu' ? 'info' : s === 'in_bearbeitung' ? 'warn' : s === 'beantwortet' ? 'ok' : '');

export function RequestsPage() {
  const { params } = useRoute();
  const reqs = useLive<MediaRequest>('mediaRequests', isActive).data;
  const users = useLive<User>('users', isActive).data;
  const [status, setStatus] = useState<RequestStatus | ''>('');
  const [edit, setEdit] = useState<Partial<MediaRequest> | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkedAt] = useSetting<string | null>('requestsCheckedAt', null);
  const rows = reqs.filter((r) => !status || r.status === status);
  const userName = (id?: string | null) => users.find((u) => u.id === id)?.name ?? '–';

  useEffect(() => {
    const id = params.get('id');
    if (id) {
      const r = reqs.find((x) => x.id === id);
      if (r) setEdit(r);
    }
  }, [params, reqs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchMail = async () => {
    setBusy(true);
    try {
      const r = await importFromInbox(30);
      toast(r.added ? `${r.added} neue Medienanfrage(n) aus dem Postfach erfasst.` : `Keine neuen Medienanfragen (${r.checked} passende E-Mails bereits erfasst).`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Medienanfragen</h1>
          <div className="sub">Zentrale Liste aller Anfragen von Medien. Neue Anfragen werden alle 15 Minuten automatisch aus dem verbundenen E-Mail-Konto übernommen{checkedAt ? ` (zuletzt ${fmtDateTime(checkedAt)})` : ''}.</div>
        </div>
        <div className="actions">
          <button className="btn" disabled={busy || !can('edit')} onClick={fetchMail}>
            <LuRefreshCw /> {busy ? 'Postfach wird geprüft …' : 'Jetzt E-Mails abrufen'}
          </button>
          <button className="btn primary" disabled={!can('edit')} onClick={() => setEdit({})}>
            <LuPlus /> Anfrage erfassen
          </button>
        </div>
      </div>
      <div className="grid g-4" style={{ marginBottom: 16 }}>
        {(Object.keys(REQUEST_STATUS_LABEL) as RequestStatus[]).map((s) => (
          <button key={s} className="card kpi kpi-link" style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', borderColor: status === s ? 'var(--primary)' : undefined }} aria-pressed={status === s} onClick={() => setStatus(status === s ? '' : s)}>
            <span className="label">{REQUEST_STATUS_LABEL[s]}</span>
            <span className="value">{reqs.filter((r) => r.status === s).length}</span>
            <span className="hint">{s === 'neu' || s === 'in_bearbeitung' ? `${reqs.filter((r) => r.status === s && isOverdue(r)).length} mit überschrittener Frist` : ' '}</span>
          </button>
        ))}
      </div>
      <DataTable<MediaRequest>
        id="requests"
        rows={rows}
        initialSort={{ key: 'received', dir: 'desc' }}
        onOpen={(r) => setEdit(r)}
        filters={
          <select className="select" aria-label="Status filtern" value={status} onChange={(e) => setStatus(e.target.value as RequestStatus | '')}>
            <option value="">Alle Status</option>
            {Object.entries(REQUEST_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        }
        toolbarRight={
          <>
            <button className="btn sm" onClick={() => download(exportCsv(rows, COLS), `medienanfragen-${fileStamp()}.csv`)}>
              CSV
            </button>
            <button className="btn sm" onClick={async () => download(await exportXlsx(rows, COLS, 'Medienanfragen'), `medienanfragen-${fileStamp()}.xlsx`)}>
              <LuFileDown /> Excel
            </button>
          </>
        }
        columns={[
          { key: 'received', label: 'Eingang', sort: (r) => r.receivedAt ?? r.createdAt, render: (r) => <span className="small nowrap">{fmtDateTime(r.receivedAt)}</span> },
          { key: 'medium', label: 'Medium', sort: (r) => r.medium, search: (r) => `${r.medium} ${r.journalist} ${r.subject} ${r.email} ${r.notes} ${r.message}`, render: (r) => <strong>{r.medium || '–'}</strong> },
          { key: 'journalist', label: 'Journalist/in', sort: (r) => r.journalist, render: (r) => r.journalist },
          { key: 'subject', label: 'Thema', sort: (r) => r.subject, render: (r) => <span className="cell-main truncate" style={{ maxWidth: 360, display: 'inline-block' }} onClick={() => setEdit(r)}>{r.subject || '(ohne Betreff)'}</span> },
          { key: 'deadline', label: 'Frist', sort: (r) => r.deadline ?? '9', render: (r) => <span className={isOverdue(r) ? 'badge err' : 'small'}>{fmtDate(r.deadline)}</span> },
          { key: 'status', label: 'Status', sort: (r) => r.status, render: (r) => <span className={`badge ${badge(r.status)}`}>{REQUEST_STATUS_LABEL[r.status]}</span> },
          { key: 'assignee', label: 'Zuständig', sort: (r) => userName(r.assigneeId), render: (r) => <span className="small">{userName(r.assigneeId)}</span> },
          { key: 'origin', label: 'Quelle', defaultHidden: true, sort: (r) => r.origin, render: (r) => (r.origin === 'email' ? <span className="badge"><LuMail aria-hidden /> E-Mail</span> : <span className="badge">manuell</span>) },
          { key: 'email', label: 'E-Mail', defaultHidden: true, sort: (r) => r.email, render: (r) => (r.email ? <a href={`mailto:${r.email}`}>{r.email}</a> : '–') },
          { key: 'phone', label: 'Telefon', defaultHidden: true, sort: (r) => r.phone, render: (r) => r.phone || '–' },
        ]}
        menu={(r) => [
          { label: 'Bearbeiten', icon: <LuPencil />, run: () => setEdit(r) },
          ...(Object.keys(REQUEST_STATUS_LABEL) as RequestStatus[])
            .filter((s) => s !== r.status)
            .map((s, i) => ({ label: `Status: ${REQUEST_STATUS_LABEL[s]}`, sep: i === 0, run: () => bulkPatch<MediaRequest>('mediaRequests', [r.id], { status: s }).catch(toastError), disabled: !can('edit') })),
          { label: 'Antworten per E-Mail', icon: <LuMail />, run: () => (location.href = `mailto:${r.email}?subject=${encodeURIComponent(`Re: ${r.subject}`)}`), disabled: !r.email, sep: true },
          { label: 'In den Papierkorb', icon: <LuTrash2 />, danger: true, sep: true, run: () => trash('mediaRequests', [r.id]).then(() => toast('In den Papierkorb gelegt')).catch(toastError), disabled: !can('delete') },
        ]}
        bulk={(sel, clear) => (
          <>
            <select
              className="select"
              value=""
              aria-label="Status setzen"
              disabled={!can('edit')}
              onChange={async (e) => {
                if (!e.target.value) return;
                await bulkPatch<MediaRequest>('mediaRequests', sel.map((r) => r.id), { status: e.target.value as RequestStatus }).catch(toastError);
                clear();
              }}
            >
              <option value="">Status setzen …</option>
              {Object.entries(REQUEST_STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button className="btn sm" disabled={!can('edit')} onClick={() => archive('mediaRequests', sel.map((r) => r.id)).then(clear).catch(toastError)}>
              Archivieren
            </button>
            <button
              className="btn sm"
              disabled={!can('delete')}
              onClick={async () => {
                if (await confirmDialog({ title: 'In den Papierkorb legen?', text: `${sel.length} Medienanfragen werden in den Papierkorb gelegt.`, confirm: 'In den Papierkorb', danger: true })) {
                  await trash('mediaRequests', sel.map((r) => r.id)).catch(toastError);
                  clear();
                }
              }}
            >
              <LuTrash2 /> Löschen
            </button>
          </>
        )}
        empty={
          <Empty icon={<LuInbox />} title="Keine Medienanfragen">
            Verbinden Sie das E-Mail-Konto unter Admin › Kontoverknüpfungen oder erfassen Sie Anfragen manuell.
          </Empty>
        }
      />
      {edit && <RequestDialog value={edit} users={users} onClose={() => setEdit(null)} />}
    </div>
  );
}

function RequestDialog({ value, users, onClose }: { value: Partial<MediaRequest>; users: User[]; onClose: () => void }) {
  const [f, setF] = useState({
    medium: value.medium ?? '',
    journalist: value.journalist ?? '',
    email: value.email ?? '',
    phone: value.phone ?? '',
    subject: value.subject ?? '',
    message: value.message ?? '',
    received: value.receivedAt ? fmtDateTime(value.receivedAt) : fmtDateTime(new Date().toISOString()),
    deadline: value.deadline ? fmtDate(value.deadline) : '',
    status: (value.status ?? 'neu') as RequestStatus,
    assigneeId: value.assigneeId ?? '',
    notes: value.notes ?? '',
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const ro = !can('edit');
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.medium.trim() && !f.journalist.trim()) e.medium = 'Bitte Medium oder Person angeben.';
    if (f.email && !isEmail(f.email)) e.email = 'Ungültige E-Mail-Adresse.';
    const received = parseDate(f.received);
    if (!received) e.received = 'Bitte als TT.MM.JJJJ HH:MM eingeben.';
    const deadline = f.deadline ? parseDate(f.deadline) : null;
    if (f.deadline && !deadline) e.deadline = 'Bitte als TT.MM.JJJJ eingeben.';
    setErr(e);
    if (Object.keys(e).length) return;
    await save<MediaRequest>('mediaRequests', {
      ...value,
      medium: f.medium.trim(),
      journalist: f.journalist.trim(),
      email: f.email.trim().toLowerCase(),
      phone: f.phone.trim(),
      subject: f.subject.trim(),
      message: f.message.trim(),
      receivedAt: received,
      deadline: deadline ? new Date(new Date(deadline).getTime() + 86399000).toISOString() : null,
      status: f.status,
      assigneeId: f.assigneeId || null,
      notes: f.notes.trim(),
      origin: value.origin ?? 'manuell',
    });
    toast(value.id ? 'Medienanfrage gespeichert' : 'Medienanfrage erfasst');
    onClose();
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title={value.id ? 'Medienanfrage bearbeiten' : 'Medienanfrage erfassen'}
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
        <Field label="Medium" error={err.medium} htmlFor="rq-m">
          <input id="rq-m" className="input" readOnly={ro} value={f.medium} onChange={set('medium')} placeholder="z. B. SRF, NZZ" />
        </Field>
        <Field label="Journalist/in" htmlFor="rq-j">
          <input id="rq-j" className="input" readOnly={ro} value={f.journalist} onChange={set('journalist')} />
        </Field>
        <Field label="E-Mail" error={err.email} htmlFor="rq-e">
          <input id="rq-e" className="input" type="email" readOnly={ro} value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Telefon" htmlFor="rq-p">
          <input id="rq-p" className="input" type="tel" readOnly={ro} value={f.phone} onChange={set('phone')} />
        </Field>
        <Field label="Thema / Betreff" className="full" htmlFor="rq-s">
          <input id="rq-s" className="input" readOnly={ro} value={f.subject} onChange={set('subject')} />
        </Field>
        <Field label="Eingang" error={err.received} help="TT.MM.JJJJ HH:MM" htmlFor="rq-r">
          <input id="rq-r" className="input" readOnly={ro} value={f.received} onChange={set('received')} />
        </Field>
        <Field label="Frist" error={err.deadline} help="TT.MM.JJJJ (optional)" htmlFor="rq-d">
          <input id="rq-d" className="input" readOnly={ro} value={f.deadline} onChange={set('deadline')} placeholder="TT.MM.JJJJ" />
        </Field>
        <Field label="Status" htmlFor="rq-st">
          <select id="rq-st" className="select" disabled={ro} value={f.status} onChange={set('status')}>
            {Object.entries(REQUEST_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Zuständig" htmlFor="rq-a">
          <select id="rq-a" className="select" disabled={ro} value={f.assigneeId} onChange={set('assigneeId')}>
            <option value="">– niemand –</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nachricht" className="full" htmlFor="rq-msg">
          <textarea id="rq-msg" className="textarea" rows={6} readOnly={ro} value={f.message} onChange={set('message')} />
        </Field>
        <Field label="Notizen" className="full" htmlFor="rq-n">
          <textarea id="rq-n" className="textarea" rows={3} readOnly={ro} value={f.notes} onChange={set('notes')} />
        </Field>
      </div>
    </Modal>
  );
}
