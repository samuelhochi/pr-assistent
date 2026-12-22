// Unterschriften-Portal: Karte, Gemeindeverantwortliche, Gemeinden, Eingang und Auswertung.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type ReactPointerEvent = { clientX: number; clientY: number; target: EventTarget; pointerId: number };
import { LuDownload, LuInbox, LuKeyRound, LuMapPin, LuMinus, LuPencil, LuPlus, LuRefreshCw, LuRotateCcw, LuTrash2, LuUserPlus } from 'react-icons/lu';
import { GemeindePicker } from '../components/GemeindePicker';
import { useLive } from '../components/hooks';
import { confirmDialog, Empty, Field, Modal, Progress, toast, toastError } from '../components/ui';
import * as helper from '../lib/helper';
import { acceptReport, getSettings, gvByGemeinde, importReports, loadMap, rejectReport, saveCount, SETTINGS_ID, stepOf, accessMail, STEPS, total, totals, type MapData } from '../lib/portal';
import { hashCode, loadGemeinden, matchGemeinde, newCode, newSalt, REPORT_TO, type Gemeinde } from '../lib/portalformat';
import { can, isLive, save, trash } from '../lib/repo';
import type { Gemeindeverantwortlicher, PortalSettings, SignatureCount, SigReport, SigReportStatus } from '../lib/types';
import { download, fileStamp, fmtDate, fmtDateTime, fmtNumber } from '../lib/util';
import { writeXlsx } from '../lib/xlsx';

const KANTONE = ['ZH', 'BE', 'LU', 'UR', 'SZ', 'OW', 'NW', 'GL', 'ZG', 'FR', 'SO', 'BS', 'BL', 'SH', 'AR', 'AI', 'SG', 'GR', 'AG', 'TG', 'TI', 'VD', 'VS', 'NE', 'GE', 'JU'];
const n = (v: number) => fmtNumber(v);

// ---------------------------------------------------------------- gemeinsame Daten
let gemeindenCache: Gemeinde[] | null = null;
function useGemeinden() {
  const [list, setList] = useState<Gemeinde[]>(gemeindenCache ?? []);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (gemeindenCache) return;
    loadGemeinden()
      .then((l) => setList((gemeindenCache = l)))
      .catch((e) => setErr(e.message));
  }, []);
  const names = useMemo(() => new Map(list.map((g) => [g.b, g])), [list]);
  return { list, names, err };
}

function usePortal() {
  const g = useGemeinden();
  const gvs = useLive<Gemeindeverantwortlicher>('gv', isLive).data;
  const countRows = useLive<SignatureCount>('signatures', isLive).data;
  const counts = useMemo(() => new Map(countRows.map((c) => [c.bfs, c])), [countRows]);
  const byGemeinde = useMemo(() => gvByGemeinde(gvs), [gvs]);
  const settingsRow = useLive<PortalSettings>('portalSettings', isLive).data;
  const [settings, setSettings] = useState<PortalSettings | null>(null);
  useEffect(() => {
    getSettings().then(setSettings);
  }, [settingsRow]);
  return { ...g, gvs, countRows, counts, byGemeinde, settings };
}

function PageHead({ title, sub, actions }: { title: string; sub: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <div className="sub">{sub}</div>
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Gemeinde: Stand und Zuständigkeit
function GemeindeDetail({ bfs, onClose }: { bfs: number; onClose?: () => void }) {
  const { names, counts, byGemeinde, gvs } = usePortal();
  const g = names.get(bfs);
  const c = counts.get(bfs);
  const [v, setV] = useState({ gesammelt: 0, eingereicht: 0, beglaubigt: 0 });
  useEffect(() => setV({ gesammelt: c?.gesammelt ?? 0, eingereicht: c?.eingereicht ?? 0, beglaubigt: c?.beglaubigt ?? 0 }), [bfs, c]);
  const resp = byGemeinde.get(bfs) ?? [];
  const [assign, setAssign] = useState('');
  const dirty = v.gesammelt !== (c?.gesammelt ?? 0) || v.eingereicht !== (c?.eingereicht ?? 0) || v.beglaubigt !== (c?.beglaubigt ?? 0);
  const num = (k: keyof typeof v, label: string, help: string) => (
    <Field label={label} htmlFor={`gd-${k}`} help={help}>
      <input id={`gd-${k}`} className="input" type="number" min={0} step={1} inputMode="numeric" value={v[k]} disabled={!can('edit')} onChange={(e) => setV({ ...v, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
    </Field>
  );
  const saveIt = async () => {
    try {
      await saveCount(bfs, v, { gvId: resp[0]?.id ?? null, reportId: null });
      toast(`Stand für ${g?.n ?? bfs} gespeichert`);
    } catch (e) {
      toastError(e);
    }
  };
  const addGv = async () => {
    const p = gvs.find((x) => x.id === assign);
    if (!p) return;
    try {
      await save<Gemeindeverantwortlicher>('gv', { ...p, gemeinden: [...new Set([...p.gemeinden, bfs])] }, { note: `Gemeinde ${g?.n ?? bfs} zugeordnet` });
      setAssign('');
      toast(`${g?.n ?? bfs} ist jetzt ${p.name} zugeordnet`);
    } catch (e) {
      toastError(e);
    }
  };
  const removeGv = async (p: Gemeindeverantwortlicher) => {
    try {
      await save<Gemeindeverantwortlicher>('gv', { ...p, gemeinden: p.gemeinden.filter((x) => x !== bfs) }, { note: `Gemeinde ${g?.n ?? bfs} entfernt` });
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <div className="stack">
      <div>
        <h2 className="gd-title">{g?.n ?? `BFS ${bfs}`}</h2>
        <div className="small muted">
          Kanton {g?.k ?? '–'} · BFS-Nr. {bfs}
          {c && ` · Stand vom ${fmtDateTime(c.updatedAt)} (${c.source === 'meldung' ? 'Meldung' : 'von Hand'})`}
        </div>
      </div>
      <div className="gd-total">
        <span className="value">{n(total(v))}</span> <span className="muted">Unterschriften insgesamt</span>
      </div>
      <div className="form-grid">
        {num('gesammelt', 'Gesammelt', 'noch nicht eingereicht')}
        {num('eingereicht', 'Eingereicht', 'zur Bescheinigung bei der Gemeinde')}
        {num('beglaubigt', 'Beglaubigt', 'Stimmrecht bescheinigt')}
      </div>
      {can('edit') && (
        <div>
          <button className="btn primary" disabled={!dirty} onClick={saveIt}>
            Stand speichern
          </button>
        </div>
      )}
      <div>
        <h3 className="gd-sub">Gemeindeverantwortlich</h3>
        {resp.length ? (
          <ul className="gd-people">
            {resp.map((p) => (
              <li key={p.id}>
                <div>
                  <strong>{p.name}</strong>
                  <div className="small muted">
                    {p.email}
                    {p.phone ? ` · ${p.phone}` : ''}
                  </div>
                </div>
                {can('edit') && (
                  <button className="btn ghost sm" onClick={() => removeGv(p)} title="Zuordnung entfernen">
                    Entfernen
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="alert warn small">Für diese Gemeinde ist noch niemand verantwortlich.</div>
        )}
        {can('edit') && gvs.length > 0 && (
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <select className="select" aria-label="Person zuordnen" value={assign} onChange={(e) => setAssign(e.target.value)}>
              <option value="">Person zuordnen …</option>
              {gvs
                .filter((p) => !p.gemeinden.includes(bfs))
                .sort((a, b) => a.name.localeCompare(b.name, 'de'))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
            <button className="btn" disabled={!assign} onClick={addGv}>
              Zuordnen
            </button>
          </div>
        )}
      </div>
      {onClose && (
        <div>
          <button className="btn ghost" onClick={onClose}>
            Schliessen
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Karte
type Metric = 'total' | 'gesammelt' | 'eingereicht' | 'beglaubigt' | 'abdeckung';
const METRICS: { id: Metric; label: string }[] = [
  { id: 'total', label: 'Total' },
  { id: 'gesammelt', label: 'Gesammelt' },
  { id: 'eingereicht', label: 'Eingereicht' },
  { id: 'beglaubigt', label: 'Beglaubigt' },
  { id: 'abdeckung', label: 'Gemeindeverantwortliche' },
];
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function PortalMapPage() {
  const { list, names, counts, byGemeinde, gvs, countRows, err: gErr } = usePortal();
  const [map, setMap] = useState<MapData | null>(null);
  const [err, setErr] = useState('');
  const [metric, setMetric] = useState<Metric>('total');
  const [sel, setSel] = useState<number | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [hover, setHover] = useState<{ b: number; x: number; y: number } | null>(null);
  const [q, setQ] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; v: View; moved: boolean } | null>(null);

  useEffect(() => {
    loadMap()
      .then((m) => {
        setMap(m);
        setView({ x: 0, y: 0, w: m.width, h: m.height });
      })
      .catch((e) => setErr(e.message));
  }, []);

  const valueOf = (b: number) => {
    const c = counts.get(b);
    if (metric === 'abdeckung') return byGemeinde.has(b) ? 1 : 0;
    if (!c) return 0;
    return metric === 'total' ? total(c) : c[metric];
  };
  const classOf = (b: number) => (metric === 'abdeckung' ? (byGemeinde.has(b) ? 'm-cov' : 'm-nocov') : `m-s${stepOf(valueOf(b))}`);

  const paths = useMemo(
    () =>
      map?.gemeinden.map((g) => <path key={g.bfs} d={g.d} data-b={g.bfs} className={`m-g ${classOf(g.bfs)}`} />) ?? [],
    [map, counts, byGemeinde, metric], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const kantone = useMemo(() => map?.kantone.map((k) => <path key={k.kt} d={k.d} className="m-kt" />) ?? [], [map]);
  const seen = useMemo(() => map?.seen.map((d, i) => <path key={i} d={d} className="m-see" />) ?? [], [map]);

  // Zoom mit Mausrad (um den Mauszeiger)
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !map) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => {
        if (!v) return v;
        const r = el.getBoundingClientRect();
        const px = v.x + ((e.clientX - r.left) / r.width) * v.w;
        const py = v.y + ((e.clientY - r.top) / r.height) * v.h;
        const f = e.deltaY < 0 ? 1 / 1.25 : 1.25;
        const w = Math.min(map.width, Math.max(25, v.w * f));
        const h = (w / v.w) * v.h;
        return { x: px - ((px - v.x) * w) / v.w, y: py - ((py - v.y) * h) / v.h, w, h };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [map]);

  const zoomBy = (f: number) =>
    setView((v) => {
      if (!v || !map) return v;
      const w = Math.min(map.width, Math.max(25, v.w * f));
      const h = (w / v.w) * v.h;
      return { x: v.x + (v.w - w) / 2, y: v.y + (v.h - h) / 2, w, h };
    });
  const focus = (b: number) => {
    const g = map?.gemeinden.find((x) => x.bfs === b);
    setSel(b);
    if (g && map) setView({ x: g.cx - 60, y: g.cy - 40, w: 120, h: (120 * map.height) / map.width });
  };

  const onDown = (e: ReactPointerEvent) => {
    if (!view) return;
    drag.current = { x: e.clientX, y: e.clientY, v: view, moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    const el = svgRef.current;
    if (d && el) {
      const r = el.getBoundingClientRect();
      const dx = ((e.clientX - d.x) / r.width) * d.v.w;
      const dy = ((e.clientY - d.y) / r.height) * d.v.h;
      if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true;
      if (d.moved) setView({ ...d.v, x: d.v.x - dx, y: d.v.y - dy });
      return;
    }
    const b = Number((e.target as Element).getAttribute?.('data-b'));
    const box = boxRef.current?.getBoundingClientRect();
    if (b && box) setHover({ b, x: e.clientX - box.left, y: e.clientY - box.top });
    else if (hover) setHover(null);
  };
  const onUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const b = Number(el?.getAttribute('data-b'));
      setSel(b || null);
    }
  };

  const t = totals(countRows, gvs);
  const selShape = sel ? map?.gemeinden.find((g) => g.bfs === sel) : null;
  const hits = q.trim().length >= 2 ? list.filter((g) => matchGemeinde(g, q)).slice(0, 8) : [];
  const hv = hover ? names.get(hover.b) : null;
  const hc = hover ? counts.get(hover.b) : null;

  return (
    <div className="page page-wide">
      <PageHead
        title="Karte"
        sub={`Alle ${n(map?.gemeinden.length ?? 2113)} Gemeinden der Schweiz. Ein Klick auf eine Gemeinde zeigt den Stand und die verantwortliche Person; Mausrad oder + / − zoomt, Ziehen verschiebt.`}
      />
      <div className="grid g-4" style={{ marginBottom: 16 }}>
        <div className="card kpi">
          <span className="label">Unterschriften total</span>
          <span className="value">{n(t.total)}</span>
          <span className="hint">in {n(t.gemeindenMitDaten)} Gemeinden</span>
        </div>
        <div className="card kpi">
          <span className="label">Gesammelt</span>
          <span className="value">{n(t.gesammelt)}</span>
          <span className="hint">noch nicht eingereicht</span>
        </div>
        <div className="card kpi">
          <span className="label">Eingereicht · Beglaubigt</span>
          <span className="value">
            {n(t.eingereicht)} · {n(t.beglaubigt)}
          </span>
          <span className="hint">bei den Gemeinden · bescheinigt</span>
        </div>
        <div className="card kpi">
          <span className="label">Gemeinden mit Verantwortlichen</span>
          <span className="value">{n(t.gemeindenMitGv)}</span>
          <span className="hint">
            von {n(map?.gemeinden.length ?? 2113)} · {n(gvs.length)} Personen
          </span>
        </div>
      </div>
      {(err || gErr) && <div className="alert err">{err || gErr}</div>}
      <div className="map-layout">
        <div className="card map-card">
          <div className="toolbar map-toolbar">
            <div className="stepper" role="group" aria-label="Anzeige">
              {METRICS.map((m) => (
                <button key={m.id} className="chip" aria-pressed={metric === m.id} onClick={() => setMetric(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
            <span className="spacer" />
            <div className="map-search">
              <input className="input" placeholder="Gemeinde suchen …" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Gemeinde auf der Karte suchen" />
              {hits.length > 0 && (
                <ul className="gp-list">
                  {hits.map((g) => (
                    <li key={g.b}>
                      <button
                        type="button"
                        onClick={() => {
                          focus(g.b);
                          setQ('');
                        }}
                      >
                        <span>
                          {g.n} <span className="muted">({g.k})</span>
                        </span>
                        <span className="small muted">{n(total(counts.get(g.b)))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="map-box" ref={boxRef}>
            {!map && !err && <div className="map-loading muted">Karte wird geladen …</div>}
            {map && view && (
              <svg
                ref={svgRef}
                className="map-svg"
                viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label="Karte der Schweizer Gemeinden mit dem Stand der Unterschriften"
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerLeave={() => setHover(null)}
              >
                <path d={map.land} className="m-land" />
                <g>{paths}</g>
                <g>{seen}</g>
                <g>{kantone}</g>
                {selShape && <path d={selShape.d} className="m-sel" />}
              </svg>
            )}
            {hv && hover && (
              <div className="map-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
                <strong>
                  {hv.n} ({hv.k})
                </strong>
                <div>
                  {n(total(hc))} Unterschriften{hc ? ` · ${n(hc.gesammelt)} / ${n(hc.eingereicht)} / ${n(hc.beglaubigt)}` : ''}
                </div>
                <div className="muted">{byGemeinde.get(hover.b)?.map((p) => p.name).join(', ') || 'ohne Verantwortliche'}</div>
              </div>
            )}
            <div className="map-zoom">
              <button className="btn icon" onClick={() => zoomBy(1 / 1.5)} aria-label="Hineinzoomen">
                <LuPlus />
              </button>
              <button className="btn icon" onClick={() => zoomBy(1.5)} aria-label="Herauszoomen">
                <LuMinus />
              </button>
              <button className="btn icon" onClick={() => map && setView({ x: 0, y: 0, w: map.width, h: map.height })} aria-label="Ganze Schweiz">
                <LuRotateCcw />
              </button>
            </div>
          </div>
          <div className="map-legend" aria-label="Legende">
            {metric === 'abdeckung' ? (
              <>
                <span>
                  <i className="m-cov" /> mit Verantwortlichen
                </span>
                <span>
                  <i className="m-nocov" /> ohne Verantwortliche
                </span>
              </>
            ) : (
              <>
                <span>
                  <i className="m-s0" /> keine
                </span>
                {STEPS.map((s, i) => (
                  <span key={s}>
                    <i className={`m-s${i + 1}`} /> {i === STEPS.length - 1 ? `ab ${n(s)}` : `${n(s)}–${n(STEPS[i + 1] - 1)}`}
                  </span>
                ))}
              </>
            )}
            <span className="muted small" style={{ marginLeft: 'auto' }}>
              Grenzen: swisstopo / BFS, Stand 01.01.2026
            </span>
          </div>
        </div>
        <aside className="card card-pad map-side" aria-label="Ausgewählte Gemeinde">
          {sel && names.has(sel) ? (
            <GemeindeDetail key={sel} bfs={sel} onClose={() => setSel(null)} />
          ) : (
            <Empty icon={<LuMapPin />} title="Gemeinde auswählen">
              Klicken Sie auf eine Gemeinde oder suchen Sie sie oben rechts.
            </Empty>
          )}
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Gemeindeverantwortliche
function GvEditor({ init, onClose }: { init: Partial<Gemeindeverantwortlicher>; onClose: () => void }) {
  const { list, gvs } = usePortal();
  const [f, setF] = useState<Partial<Gemeindeverantwortlicher>>({ gemeinden: [], ...init });
  const [err, setErr] = useState('');
  const taken = useMemo(() => new Map(gvs.filter((g) => g.id !== f.id).flatMap((g) => g.gemeinden.map((b) => [b, g.name] as const))), [gvs, f.id]);
  const set = (k: keyof Gemeindeverantwortlicher) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    const email = (f.email ?? '').trim().toLowerCase();
    if (!f.name?.trim()) return setErr('Bitte einen Namen eingeben.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setErr('Bitte eine gültige E-Mail-Adresse eingeben.');
    if (gvs.some((g) => g.id !== f.id && g.email.toLowerCase() === email)) return setErr('Diese E-Mail-Adresse ist bereits bei einer anderen Person erfasst.');
    try {
      await save<Gemeindeverantwortlicher>('gv', { ...f, name: f.name.trim(), email, gemeinden: f.gemeinden ?? [] }, { note: f.id ? 'Angaben geändert' : 'Person erfasst' });
      toast(f.id ? 'Gespeichert' : 'Person erfasst');
      onClose();
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Modal
      title={f.id ? 'Gemeindeverantwortliche Person bearbeiten' : 'Gemeindeverantwortliche Person erfassen'}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={submit}>
            Speichern
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="form-grid">
          <Field label="Name" htmlFor="gv-name">
            <input id="gv-name" className="input" value={f.name ?? ''} onChange={set('name')} autoFocus />
          </Field>
          <Field label="E-Mail-Adresse" htmlFor="gv-email" help="Meldungen werden nur von dieser Adresse automatisch übernommen.">
            <input id="gv-email" className="input" type="email" value={f.email ?? ''} onChange={set('email')} />
          </Field>
          <Field label="Telefon" htmlFor="gv-phone">
            <input id="gv-phone" className="input" type="tel" value={f.phone ?? ''} onChange={set('phone')} />
          </Field>
          <Field label="Strasse und Nr." htmlFor="gv-street">
            <input id="gv-street" className="input" value={f.street ?? ''} onChange={set('street')} />
          </Field>
          <Field label="PLZ" htmlFor="gv-zip">
            <input id="gv-zip" className="input" inputMode="numeric" value={f.zip ?? ''} onChange={set('zip')} />
          </Field>
          <Field label="Ort" htmlFor="gv-city">
            <input id="gv-city" className="input" value={f.city ?? ''} onChange={set('city')} />
          </Field>
        </div>
        <Field label={`Zuständig für Gemeinden (${f.gemeinden?.length ?? 0})`} htmlFor="gv-gem" help="Mehrere möglich. Gemeinden, die schon jemand anderem zugeordnet sind, werden in der Liste so angezeigt.">
          <GemeindePicker id="gv-gem" all={list} value={f.gemeinden ?? []} taken={taken} onChange={(gemeinden) => setF({ ...f, gemeinden })} />
        </Field>
        <Field label="Notizen" htmlFor="gv-notes">
          <textarea id="gv-notes" className="textarea" rows={3} value={f.notes ?? ''} onChange={set('notes')} />
        </Field>
        {err && (
          <div className="alert err" role="alert">
            {err}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function PortalGvPage() {
  const { names, gvs, counts, settings } = usePortal();
  const [edit, setEdit] = useState<Partial<Gemeindeverantwortlicher> | null>(null);
  const [manual, setManual] = useState<{ p: Gemeindeverantwortlicher; code: string; text: string; why: string } | null>(null);
  const [q, setQ] = useState('');
  const rows = gvs
    .filter((g) => !q.trim() || `${g.name} ${g.email} ${g.city ?? ''} ${g.gemeinden.map((b) => names.get(b)?.n ?? '').join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));

  const sendAccess = async (p: Gemeindeverantwortlicher) => {
    const ok = await confirmDialog({
      title: 'Zugang senden',
      text: `${p.name} erhält per E-Mail (${p.email}) den Link zur Melde-Seite und einen neuen persönlichen Zugangscode.${p.codeHash ? ' Der bisherige Code gilt danach nicht mehr.' : ''}`,
      confirm: 'Zugang senden',
    });
    if (!ok) return;
    const code = newCode();
    const salt = newSalt();
    const url = settings?.reportUrl || 'https://samuelhochi.github.io/pr-assistent/melden.html';
    try {
      const saved = await save<Gemeindeverantwortlicher>('gv', { ...p, codeHash: await hashCode(code, salt), codeSalt: salt, codeIssuedAt: new Date().toISOString() }, { note: 'Zugangscode ausgestellt' });
      const m = accessMail(saved, code, url, names);
      try {
        await helper.sendMail({ draftId: `gv-zugang-${p.id}-${Date.now()}`, to: [p.email], subject: m.subject, text: m.text, html: m.html });
        toast(`Zugang an ${p.email} gesendet`);
      } catch (e) {
        setManual({ p: saved, code, text: `${m.subject}\n\n${m.text}`, why: e instanceof Error ? e.message : String(e) });
      }
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <div className="page">
      <PageHead
        title="Gemeindeverantwortliche"
        sub="Personen, die in einer oder mehreren Gemeinden Unterschriften sammeln. Mit «Zugang senden» erhalten sie den Link zur Melde-Seite und einen persönlichen Code."
        actions={
          <button className="btn primary" disabled={!can('edit')} onClick={() => setEdit({})}>
            <LuUserPlus /> Person erfassen
          </button>
        }
      />
      <div className="toolbar">
        <input className="input search" placeholder="Suchen: Name, E-Mail, Ort, Gemeinde …" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Gemeindeverantwortliche suchen" />
        <span className="muted small">
          {rows.length} von {gvs.length}
        </span>
      </div>
      {!gvs.length ? (
        <Empty icon={<LuUserPlus />} title="Noch keine Gemeindeverantwortlichen">
          Erfassen Sie die erste Person und ordnen Sie ihr Gemeinden zu.
        </Empty>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Kontakt</th>
                <th>Gemeinden</th>
                <th className="num">Unterschriften</th>
                <th>Letzte Meldung</th>
                <th>Zugang</th>
                <th aria-label="Aktionen" />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="cell-main">{p.name}</div>
                    <div className="small muted">{[p.street, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div>
                  </td>
                  <td>
                    <div>{p.email}</div>
                    <div className="small muted">{p.phone}</div>
                  </td>
                  <td style={{ maxWidth: 280 }}>
                    <span className="badge">{p.gemeinden.length}</span>{' '}
                    <span className="small">
                      {p.gemeinden
                        .slice(0, 4)
                        .map((b) => names.get(b)?.n ?? b)
                        .join(', ')}
                      {p.gemeinden.length > 4 ? ' …' : ''}
                    </span>
                  </td>
                  <td className="num">{n(p.gemeinden.reduce((s, b) => s + total(counts.get(b)), 0))}</td>
                  <td className="nowrap">{p.lastReportAt ? fmtDate(p.lastReportAt) : '–'}</td>
                  <td className="nowrap">{p.codeIssuedAt ? <span className="badge ok">seit {fmtDate(p.codeIssuedAt)}</span> : <span className="badge">kein Code</span>}</td>
                  <td className="nowrap">
                    <button className="btn ghost sm" disabled={!can('send')} onClick={() => sendAccess(p)} title="Link und neuen Zugangscode per E-Mail senden">
                      <LuKeyRound /> Zugang senden
                    </button>
                    <button className="btn ghost icon" disabled={!can('edit')} onClick={() => setEdit(p)} aria-label={`${p.name} bearbeiten`}>
                      <LuPencil />
                    </button>
                    <button
                      className="btn ghost icon"
                      disabled={!can('delete')}
                      aria-label={`${p.name} löschen`}
                      onClick={async () => {
                        if (await confirmDialog({ title: 'Person löschen', text: `${p.name} wird in den Papierkorb verschoben. Die Stände der Gemeinden bleiben erhalten.`, confirm: 'Löschen', danger: true })) await trash('gv', [p.id]);
                      }}
                    >
                      <LuTrash2 />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <GvEditor init={edit} onClose={() => setEdit(null)} />}
      {manual && (
        <Modal title="Zugang selbst übermitteln" onClose={() => setManual(null)} wide>
          <div className="stack">
            <div className="alert warn">Die E-Mail konnte nicht gesendet werden ({manual.why}). Der neue Code ist gespeichert – bitte übermitteln Sie ihn {manual.p.name} selbst. Er wird nur jetzt angezeigt.</div>
            <div>
              Zugangscode: <strong className="mono gv-code">{manual.code}</strong>
            </div>
            <textarea className="textarea mono" rows={12} readOnly value={manual.text} />
            <div>
              <button className="btn" onClick={() => navigator.clipboard.writeText(manual.text).then(() => toast('Text kopiert'))}>
                Text kopieren
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Gemeinden (Tabelle)
export function PortalGemeindenPage() {
  const { list, counts, byGemeinde } = usePortal();
  const [q, setQ] = useState('');
  const [kt, setKt] = useState('');
  const [filter, setFilter] = useState<'alle' | 'daten' | 'ohne' | 'mit'>('alle');
  const [limit, setLimit] = useState(100);
  const [sel, setSel] = useState<number | null>(null);
  const rows = list.filter((g) => {
    if (kt && g.k !== kt) return false;
    if (q && !matchGemeinde(g, q)) return false;
    if (filter === 'daten') return total(counts.get(g.b)) > 0;
    if (filter === 'ohne') return !byGemeinde.has(g.b);
    if (filter === 'mit') return byGemeinde.has(g.b);
    return true;
  });
  useEffect(() => setLimit(100), [q, kt, filter]);
  return (
    <div className="page">
      <PageHead title="Gemeinden" sub="Alle Gemeinden mit dem Stand der Unterschriften und den Verantwortlichen. Ein Klick auf eine Zeile öffnet die Gemeinde." />
      <div className="toolbar">
        <input className="input search" placeholder="Gemeinde, Kanton oder BFS-Nummer …" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Gemeinden suchen" />
        <select className="select" value={kt} onChange={(e) => setKt(e.target.value)} aria-label="Kanton">
          <option value="">Alle Kantone</option>
          {KANTONE.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select className="select" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter">
          <option value="alle">Alle Gemeinden</option>
          <option value="daten">Mit Unterschriften</option>
          <option value="mit">Mit Verantwortlichen</option>
          <option value="ohne">Ohne Verantwortliche</option>
        </select>
        <span className="muted small">{n(rows.length)} Gemeinden</span>
      </div>
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="data">
          <thead>
            <tr>
              <th>Gemeinde</th>
              <th>Kanton</th>
              <th>Verantwortlich</th>
              <th className="num">Gesammelt</th>
              <th className="num">Eingereicht</th>
              <th className="num">Beglaubigt</th>
              <th className="num">Total</th>
              <th>Stand</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((g) => {
              const c = counts.get(g.b);
              return (
                <tr key={g.b} onClick={() => setSel(g.b)} style={{ cursor: 'pointer' }}>
                  <td>
                    <span className="cell-main">{g.n}</span> <span className="small muted">BFS {g.b}</span>
                  </td>
                  <td>{g.k}</td>
                  <td>{byGemeinde.get(g.b)?.map((p) => p.name).join(', ') || <span className="muted">–</span>}</td>
                  <td className="num">{n(c?.gesammelt ?? 0)}</td>
                  <td className="num">{n(c?.eingereicht ?? 0)}</td>
                  <td className="num">{n(c?.beglaubigt ?? 0)}</td>
                  <td className="num">
                    <strong>{n(total(c))}</strong>
                  </td>
                  <td className="nowrap small muted">{c ? fmtDate(c.updatedAt) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <div style={{ marginTop: 12 }}>
          <button className="btn" onClick={() => setLimit(limit + 200)}>
            Weitere {n(Math.min(200, rows.length - limit))} anzeigen
          </button>
        </div>
      )}
      {sel !== null && (
        <Modal title="Gemeinde" onClose={() => setSel(null)}>
          <GemeindeDetail bfs={sel} />
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Eingang (Meldungen aus dem E-Mail-Postfach)
const STATUS_LABEL: Record<SigReportStatus, string> = { uebernommen: 'übernommen', 'zu-pruefen': 'zu prüfen', abgelehnt: 'abgelehnt', veraltet: 'veraltet' };
const STATUS_BADGE: Record<SigReportStatus, string> = { uebernommen: 'ok', 'zu-pruefen': 'warn', abgelehnt: 'err', veraltet: '' };

export function PortalEingangPage() {
  const { names, gvs } = usePortal();
  const reports = useLive<SigReport>('sigReports', isLive).data.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<'alle' | SigReportStatus>('alle');
  const pending = reports.filter((r) => r.status === 'zu-pruefen').length;
  const shown = reports.filter((r) => filter === 'alle' || r.status === filter);

  const fetchNow = async () => {
    setBusy(true);
    try {
      const r = await importReports(names);
      toast(
        r.neu
          ? `${r.neu} neue Meldung(en): ${r.uebernommen} übernommen${r.zuPruefen ? `, ${r.zuPruefen} zu prüfen` : ''}${r.veraltet ? `, ${r.veraltet} veraltet` : ''}${r.archiviert ? ` · ${r.archiviert} im kDrive abgelegt` : ''}`
          : 'Keine neuen Meldungen im E-Mail-Eingang.',
        r.zuPruefen ? 'info' : 'ok',
      );
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHead
        title="Eingang"
        sub={
          <>
            Meldungen der Gemeindeverantwortlichen kommen per E-Mail an {REPORT_TO} (Betreff «Unterschriften-Meldung»). «E-Mail-Eingang abrufen» liest sie, legt die Originale im kDrive unter «Unterschriften-Portal/Meldungen» ab und übernimmt sie, wenn Absender und Zugangscode zur Person passen.
          </>
        }
        actions={
          <button className="btn primary" disabled={busy || !can('edit')} onClick={fetchNow}>
            <LuRefreshCw className={busy ? 'spin' : ''} /> {busy ? 'Wird abgerufen …' : 'E-Mail-Eingang abrufen'}
          </button>
        }
      />
      {pending > 0 && <div className="alert warn">{pending} Meldung(en) müssen geprüft werden.</div>}
      <div className="toolbar">
        <div className="stepper" role="group" aria-label="Filter">
          {(['alle', 'zu-pruefen', 'uebernommen', 'veraltet', 'abgelehnt'] as const).map((s) => (
            <button key={s} className="chip" aria-pressed={filter === s} onClick={() => setFilter(s)}>
              {s === 'alle' ? 'Alle' : STATUS_LABEL[s]} ({s === 'alle' ? reports.length : reports.filter((r) => r.status === s).length})
            </button>
          ))}
        </div>
      </div>
      {!shown.length ? (
        <Empty icon={<LuInbox />} title={reports.length ? 'Keine Meldungen in dieser Ansicht' : 'Noch keine Meldungen'}>
          {reports.length ? '' : 'Sobald Gemeindeverantwortliche ihren Stand melden, erscheint er hier nach dem Abrufen.'}
        </Empty>
      ) : (
        <div className="stack">
          {shown.map((r) => {
            const gv = gvs.find((g) => g.id === r.gvId);
            const sum = r.payload?.gemeinden.reduce((s, g) => s + g.g + g.e + g.bg, 0) ?? 0;
            return (
              <div key={r.id} className="card card-pad report">
                <div className="report-head">
                  <span className={`badge ${STATUS_BADGE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                  <strong>{gv?.name ?? r.payload?.name ?? r.fromName ?? r.fromEmail}</strong>
                  <span className="muted small">
                    {r.fromEmail} · {fmtDateTime(r.receivedAt)}
                  </span>
                  <span className="spacer" />
                  {r.payload && (
                    <span className="small">
                      {r.payload.gemeinden.length} Gemeinde(n) · {n(sum)} Unterschriften
                    </span>
                  )}
                  <button className="btn ghost sm" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                    {open === r.id ? 'Weniger' : 'Details'}
                  </button>
                </div>
                {r.reasons.length > 0 && (
                  <ul className="report-reasons small">
                    {r.reasons.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                )}
                {open === r.id && r.payload && (
                  <div className="stack" style={{ marginTop: 8 }}>
                    <div className="small muted">
                      {[r.payload.phone, r.payload.street, [r.payload.zip, r.payload.city].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
                      {r.archivedAs ? ` · im kDrive: ${r.archivedAs}` : ''}
                    </div>
                    <table className="data">
                      <thead>
                        <tr>
                          <th>Gemeinde</th>
                          <th className="num">Gesammelt</th>
                          <th className="num">Eingereicht</th>
                          <th className="num">Beglaubigt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.payload.gemeinden.map((g) => (
                          <tr key={g.b}>
                            <td>
                              {names.get(g.b)?.n ?? `BFS ${g.b}`} <span className="muted">({names.get(g.b)?.k ?? '?'})</span>
                            </td>
                            <td className="num">{n(g.g)}</td>
                            <td className="num">{n(g.e)}</td>
                            <td className="num">{n(g.bg)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {r.payload.note && <div className="small">Bemerkung: {r.payload.note}</div>}
                  </div>
                )}
                {r.status === 'zu-pruefen' && can('edit') && (
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button
                      className="btn primary sm"
                      disabled={!r.payload}
                      onClick={async () => {
                        if (!(await confirmDialog({ title: 'Meldung übernehmen', text: 'Die Angaben werden übernommen, obwohl die Prüfung nicht bestanden ist. Gemeinden, die bisher anderen zugeordnet waren, wechseln zur meldenden Person.', confirm: 'Übernehmen' }))) return;
                        try {
                          await acceptReport(r);
                          toast('Meldung übernommen');
                        } catch (e) {
                          toastError(e);
                        }
                      }}
                    >
                      Trotzdem übernehmen
                    </button>
                    <button className="btn sm" onClick={() => rejectReport(r).then(() => toast('Meldung abgelehnt'), toastError)}>
                      Ablehnen
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Auswertung und Einstellungen
export function PortalAuswertungPage() {
  const { list, counts, countRows, gvs, byGemeinde, settings, names } = usePortal();
  const t = totals(countRows, gvs);
  const [f, setF] = useState<PortalSettings | null>(null);
  useEffect(() => setF(settings), [settings]);
  const goal = settings?.goal || 100000;
  const dl = settings?.deadline ? new Date(`${settings.deadline}T00:00:00`) : null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // Kalendertage bis zur Frist (0 = heute ist der letzte Tag)
  const daysLeft = dl ? Math.round((dl.getTime() - today.getTime()) / 86400000) : null;
  const perDay = daysLeft !== null && daysLeft >= 0 ? Math.ceil(Math.max(0, goal - t.total) / (daysLeft + 1)) : null;
  const byKt = KANTONE.map((k) => {
    const gs = list.filter((g) => g.k === k);
    const r = { k, gemeinden: gs.length, mitGv: 0, gesammelt: 0, eingereicht: 0, beglaubigt: 0 };
    for (const g of gs) {
      const c = counts.get(g.b);
      if (byGemeinde.has(g.b)) r.mitGv++;
      if (c) {
        r.gesammelt += c.gesammelt;
        r.eingereicht += c.eingereicht;
        r.beglaubigt += c.beglaubigt;
      }
    }
    return r;
  });

  const saveSettings = async () => {
    if (!f) return;
    if (!(f.goal > 0)) return toast('Bitte ein Ziel grösser als 0 eingeben.', 'err');
    try {
      await save<PortalSettings>('portalSettings', { ...f, id: SETTINGS_ID }, { note: 'Einstellungen des Unterschriften-Portals' });
      toast('Einstellungen gespeichert');
    } catch (e) {
      toastError(e);
    }
  };

  const exportXlsx = async () => {
    const gem = list.map((g) => {
      const c = counts.get(g.b);
      return [g.b, g.n, g.k, byGemeinde.get(g.b)?.map((p) => p.name).join(', ') ?? '', c?.gesammelt ?? 0, c?.eingereicht ?? 0, c?.beglaubigt ?? 0, total(c), c ? fmtDate(c.updatedAt) : ''];
    });
    const blob = await writeXlsx([
      { name: 'Gemeinden', rows: [['BFS-Nr.', 'Gemeinde', 'Kanton', 'Verantwortlich', 'Gesammelt', 'Eingereicht', 'Beglaubigt', 'Total', 'Stand'], ...gem], widths: [8, 28, 7, 30, 11, 11, 11, 10, 11] },
      { name: 'Kantone', rows: [['Kanton', 'Gemeinden', 'mit Verantwortlichen', 'Gesammelt', 'Eingereicht', 'Beglaubigt', 'Total'], ...byKt.map((r) => [r.k, r.gemeinden, r.mitGv, r.gesammelt, r.eingereicht, r.beglaubigt, r.gesammelt + r.eingereicht + r.beglaubigt])], widths: [8, 11, 20, 11, 11, 11, 10] },
      {
        name: 'Verantwortliche',
        rows: [['Name', 'E-Mail', 'Telefon', 'Strasse', 'PLZ', 'Ort', 'Gemeinden', 'Letzte Meldung'], ...gvs.map((p) => [p.name, p.email, p.phone ?? '', p.street ?? '', p.zip ?? '', p.city ?? '', p.gemeinden.map((b) => names.get(b)?.n ?? b).join(', '), p.lastReportAt ? fmtDate(p.lastReportAt) : ''])],
        widths: [24, 30, 16, 24, 7, 18, 40, 14],
      },
    ]);
    download(blob, `unterschriften-${fileStamp()}.xlsx`);
  };

  return (
    <div className="page">
      <PageHead
        title="Auswertung"
        sub="Stand der Unterschriften, Fortschritt zum Ziel und Verteilung nach Kantonen."
        actions={
          <button className="btn" onClick={exportXlsx}>
            <LuDownload /> Excel exportieren
          </button>
        }
      />
      <div className="grid g-4" style={{ marginBottom: 16 }}>
        <div className="card kpi">
          <span className="label">Total</span>
          <span className="value">{n(t.total)}</span>
          <span className="hint">
            {Math.round((t.total / goal) * 100)} % von {n(goal)}
          </span>
        </div>
        <div className="card kpi">
          <span className="label">Beglaubigt</span>
          <span className="value">{n(t.beglaubigt)}</span>
          <span className="hint">{Math.round((t.beglaubigt / goal) * 100)} % des Ziels</span>
        </div>
        <div className="card kpi">
          <span className="label">Sammelfrist</span>
          <span className="value">{dl ? fmtDate(dl.toISOString()) : '–'}</span>
          <span className="hint">{daysLeft === null ? 'nicht festgelegt' : daysLeft > 1 ? `noch ${n(daysLeft)} Tage` : daysLeft === 1 ? 'noch 1 Tag' : daysLeft === 0 ? 'heute ist der letzte Tag' : 'abgelaufen'}</span>
        </div>
        <div className="card kpi">
          <span className="label">Nötig pro Tag</span>
          <span className="value">{perDay === null ? '–' : n(perDay)}</span>
          <span className="hint">bis zum Ziel</span>
        </div>
      </div>
      <div className="card card-pad stack" style={{ marginBottom: 16 }}>
        <div>
          <div className="row small" style={{ justifyContent: 'space-between' }}>
            <span>Alle Unterschriften (gesammelt, eingereicht, beglaubigt)</span>
            <span>
              {n(t.total)} / {n(goal)}
            </span>
          </div>
          <Progress value={(t.total / goal) * 100} label="Fortschritt aller Unterschriften" />
        </div>
        <div>
          <div className="row small" style={{ justifyContent: 'space-between' }}>
            <span>Beglaubigt</span>
            <span>
              {n(t.beglaubigt)} / {n(goal)}
            </span>
          </div>
          <Progress value={(t.beglaubigt / goal) * 100} label="Fortschritt beglaubigte Unterschriften" />
        </div>
      </div>
      <div className="card" style={{ padding: 0, overflowX: 'auto', marginBottom: 16 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Kanton</th>
              <th className="num">Gemeinden</th>
              <th className="num">mit Verantwortlichen</th>
              <th className="num">Gesammelt</th>
              <th className="num">Eingereicht</th>
              <th className="num">Beglaubigt</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {byKt.map((r) => (
              <tr key={r.k}>
                <td>{r.k}</td>
                <td className="num">{r.gemeinden}</td>
                <td className="num">
                  {r.mitGv} <span className="muted small">({Math.round((r.mitGv / Math.max(1, r.gemeinden)) * 100)} %)</span>
                </td>
                <td className="num">{n(r.gesammelt)}</td>
                <td className="num">{n(r.eingereicht)}</td>
                <td className="num">{n(r.beglaubigt)}</td>
                <td className="num">
                  <strong>{n(r.gesammelt + r.eingereicht + r.beglaubigt)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {f && (
        <div className="card card-pad stack">
          <h2 className="gd-sub">Einstellungen</h2>
          <div className="form-grid">
            <Field label="Ziel (Unterschriften)" htmlFor="ps-goal">
              <input id="ps-goal" className="input" type="number" min={1} value={f.goal} onChange={(e) => setF({ ...f, goal: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
            </Field>
            <Field label="Sammelbeginn" htmlFor="ps-start">
              <input id="ps-start" className="input" type="date" value={f.startDate ?? ''} onChange={(e) => setF({ ...f, startDate: e.target.value || null })} />
            </Field>
            <Field label="Sammelfrist (Ende)" htmlFor="ps-end">
              <input id="ps-end" className="input" type="date" value={f.deadline ?? ''} onChange={(e) => setF({ ...f, deadline: e.target.value || null })} />
            </Field>
            <Field label="Adresse der Melde-Seite" htmlFor="ps-url" help="Link in der Zugangs-E-Mail an die Gemeindeverantwortlichen.">
              <input id="ps-url" className="input" type="url" value={f.reportUrl} onChange={(e) => setF({ ...f, reportUrl: e.target.value })} />
            </Field>
          </div>
          <div>
            <button className="btn primary" disabled={!can('edit')} onClick={saveSettings}>
              Einstellungen speichern
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

