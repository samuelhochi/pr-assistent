import { useMemo, useState } from 'react';
import { LuFileDown, LuFileSpreadsheet } from 'react-icons/lu';
import { BarChart, LineChart, PieChart } from '../components/Charts';
import { useLive } from '../components/hooks';
import { Progress, toastError } from '../components/ui';
import { statsPdf } from '../lib/pdfLazy';
import { isActive, isLive } from '../lib/repo';
import { articleUsage, byChannel, bySource, byStatus, byUser, filterDrafts, kpis, limitUsage, mediaDecisions, periodFilter, timeline, type StatsFilter } from '../lib/stats';
import { CHANNEL_LABEL, STATUS_LABEL, type Article, type Channel, type Draft, type DraftStatus, type MediaItem, type User } from '../lib/types';
import { download, fileStamp, fmtDate, parseDate } from '../lib/util';
import { writeXlsx } from '../lib/xlsx';

const PERIODS: { v: string; label: string; days: number | null }[] = [
  { v: '7', label: '7 Tage', days: 7 },
  { v: '30', label: '30 Tage', days: 30 },
  { v: '90', label: '90 Tage', days: 90 },
  { v: '365', label: '12 Monate', days: 365 },
  { v: 'all', label: 'Gesamt', days: null },
  { v: 'custom', label: 'Zeitraum …', days: null },
];

export function StatsPage() {
  const drafts = useLive<Draft>('drafts', isLive).data;
  const media = useLive<MediaItem>('media', isLive).data;
  const users = useLive<User>('users', isActive).data;
  const articles = useLive<Article>('articles', isActive).data;
  const [period, setPeriod] = useState('90');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [f, setF] = useState<Omit<StatsFilter, 'from' | 'to'>>({ userId: null, channel: null, status: null, source: null });

  const filter: StatsFilter = useMemo(() => {
    if (period === 'custom') {
      const t = parseDate(to);
      return { ...f, from: parseDate(from), to: t ? new Date(new Date(t).getTime() + 86399999).toISOString() : null };
    }
    return { ...f, ...periodFilter(PERIODS.find((p) => p.v === period)?.days ?? null) };
  }, [period, from, to, f]);

  const ds = useMemo(() => filterDrafts(drafts, media, filter), [drafts, media, filter]);
  const k = kpis(ds, media, filter);
  const ch = byChannel(ds);
  const st = byStatus(ds);
  const md = mediaDecisions(media, filter);
  const tl = timeline(ds, filter);
  const us = byUser(ds, users);
  const au = articleUsage(ds, articles).slice(0, 8);
  const src = bySource(media, filter).slice(0, 8);
  const lu = limitUsage(ds);
  const sources = [...new Set(media.map((m) => m.source))].sort();

  const filterText = [
    PERIODS.find((p) => p.v === period)?.label + (period === 'custom' ? ` ${from}–${to}` : ''),
    f.userId ? `Benutzer: ${users.find((u) => u.id === f.userId)?.name}` : '',
    f.channel ? `Bereich: ${CHANNEL_LABEL[f.channel]}` : '',
    f.status ? `Status: ${STATUS_LABEL[f.status]}` : '',
    f.source ? `Quelle: ${f.source}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const exportPdf = async () => {
    try {
      download(
        await statsPdf({
          title: 'Statistik – Medien- und PR-Assistent',
          filters: filterText,
          kpis: [
            { label: 'Entwürfe', value: String(k.drafts) },
            { label: 'Versendet / erledigt', value: String(k.sent) },
            { label: 'Offene Entwürfe', value: String(k.open) },
            { label: 'Medienartikel bearbeitet', value: `${k.mediaHandledPct} %` },
          ],
          charts: [
            { title: 'Entwürfe nach Bereich', data: ch },
            { title: 'Entwürfe nach Status', data: st },
            { title: 'Medienartikel: Entscheidungen', data: md },
            { title: 'Ausnutzung des Zeichenlimits (%)', data: lu },
            { title: 'Entwürfe nach Benutzer', data: us },
          ],
          tables: [
            { title: 'Zeitliche Entwicklung', head: ['Ab', 'Erstellt', 'Versendet'], rows: tl.labels.map((l, i) => [l, tl.created[i], tl.sent[i]]) },
            { title: 'Meistverwendete Grundpositionen', head: ['Grundposition', 'Entwürfe'], rows: au.map((a) => [a.label, a.value]) },
            { title: 'Medienquellen', head: ['Quelle', 'Medienartikel'], rows: src.map((s) => [s.label, s.value]) },
          ],
        }),
        `statistik-${fileStamp()}.pdf`,
      );
    } catch (e) {
      toastError(e);
    }
  };

  const exportXlsx = async () => {
    download(
      await writeXlsx([
        { name: 'Kennzahlen', rows: [['Kennzahl', 'Wert'], ['Filter', filterText], ['Entwürfe', k.drafts], ['Versendet / erledigt', k.sent], ['Offene Entwürfe', k.open], ['Medienartikel bearbeitet (%)', k.mediaHandledPct], ['Medienartikel offen', k.mediaOpen]], widths: [32, 50] },
        { name: 'Nach Bereich', rows: [['Bereich', 'Entwürfe', 'Ø Limit-Ausnutzung (%)'], ...ch.map((c, i) => [c.label, c.value, lu[i].value])], widths: [20, 12, 24] },
        { name: 'Nach Status', rows: [['Status', 'Entwürfe'], ...st.map((s) => [s.label, s.value])] },
        { name: 'Zeitverlauf', rows: [['Ab', 'Erstellt', 'Versendet'], ...tl.labels.map((l, i) => [l, tl.created[i], tl.sent[i]])] },
        { name: 'Medien', rows: [['Entscheidung', 'Anzahl'], ...md.map((m) => [m.label, m.value]), [], ['Quelle', 'Medienartikel'], ...src.map((s) => [s.label, s.value])], widths: [32, 14] },
        { name: 'Benutzer', rows: [['Benutzer', 'Entwürfe'], ...us.map((u) => [u.label, u.value])], widths: [28, 12] },
        { name: 'Grundpositionen', rows: [['Grundposition', 'Verwendet in Entwürfen'], ...au.map((a) => [a.label, a.value])], widths: [50, 22] },
        { name: 'Entwürfe', rows: [['Bereich', 'Titel', 'Status', 'Erstellt', 'Versendet'], ...ds.map((d) => [CHANNEL_LABEL[d.channel], d.title, STATUS_LABEL[d.status], fmtDate(d.createdAt), fmtDate(d.sentAt)])], widths: [14, 50, 16, 14, 14] },
      ]),
      `statistik-${fileStamp()}.xlsx`,
    );
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Statistik</h1>
          <div className="sub">Auswertung Ihrer Entwürfe, Versände und Medienartikel. {filterText}</div>
        </div>
        <div className="actions">
          <button className="btn" onClick={exportXlsx}>
            <LuFileSpreadsheet /> Excel
          </button>
          <button className="btn" onClick={exportPdf}>
            <LuFileDown /> PDF
          </button>
        </div>
      </div>

      <section className="card toolbar" style={{ marginBottom: 16, borderRadius: 8 }} aria-label="Filter">
        <div className="btn-group" role="group" aria-label="Zeitraum">
          {PERIODS.map((p) => (
            <button key={p.v} className="btn sm" aria-pressed={period === p.v} onClick={() => setPeriod(p.v)}>
              {p.label}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <>
            <input className="input" aria-label="Von (TT.MM.JJJJ)" placeholder="von TT.MM.JJJJ" value={from} onChange={(e) => setFrom(e.target.value)} style={{ minWidth: 130 }} />
            <input className="input" aria-label="Bis (TT.MM.JJJJ)" placeholder="bis TT.MM.JJJJ" value={to} onChange={(e) => setTo(e.target.value)} style={{ minWidth: 130 }} />
          </>
        )}
        <select className="select" aria-label="Benutzer" value={f.userId ?? ''} onChange={(e) => setF({ ...f, userId: e.target.value || null })}>
          <option value="">Alle Benutzer</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <select className="select" aria-label="Bereich" value={f.channel ?? ''} onChange={(e) => setF({ ...f, channel: (e.target.value || null) as Channel | null })}>
          <option value="">Alle Bereiche</option>
          {Object.entries(CHANNEL_LABEL).map(([k2, v]) => (
            <option key={k2} value={k2}>
              {v}
            </option>
          ))}
        </select>
        <select className="select" aria-label="Status" value={f.status ?? ''} onChange={(e) => setF({ ...f, status: (e.target.value || null) as DraftStatus | null })}>
          <option value="">Alle Status</option>
          {Object.entries(STATUS_LABEL).map(([k2, v]) => (
            <option key={k2} value={k2}>
              {v}
            </option>
          ))}
        </select>
        <select className="select" aria-label="Medienquelle" value={f.source ?? ''} onChange={(e) => setF({ ...f, source: e.target.value || null })}>
          <option value="">Alle Medienquellen</option>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </section>

      <div className="grid g-4" style={{ marginBottom: 16 }}>
        <div className="card kpi">
          <span className="label">Entwürfe</span>
          <span className="value">{k.drafts}</span>
          <span className="hint">im gewählten Zeitraum</span>
        </div>
        <div className="card kpi">
          <span className="label">Versendet / erledigt</span>
          <span className="value">{k.sent}</span>
          <span className="hint">{k.drafts ? Math.round((k.sent / k.drafts) * 100) : 0} % der Entwürfe</span>
        </div>
        <div className="card kpi">
          <span className="label">Offene Entwürfe</span>
          <span className="value">{k.open}</span>
          <span className="hint">Status Entwurf oder Bereit</span>
        </div>
        <div className="card kpi">
          <span className="label">Medien bearbeitet</span>
          <span className="value">{k.mediaHandledPct} %</span>
          <Progress value={k.mediaHandledPct} label="Medienartikel bearbeitet" />
        </div>
      </div>

      <div className="grid g-2">
        <section className="card card-pad span-2">
          <h2 style={{ marginBottom: 12 }}>Zeitliche Entwicklung</h2>
          <LineChart labels={tl.labels} series={[{ name: 'Erstellt', values: tl.created }, { name: 'Versendet', values: tl.sent }]} />
        </section>
        <section className="card card-pad">
          <h2 style={{ marginBottom: 12 }}>Entwürfe nach Bereich</h2>
          <BarChart data={ch} />
        </section>
        <section className="card card-pad">
          <h2 style={{ marginBottom: 12 }}>Status</h2>
          {st.length ? <PieChart data={st} /> : <p className="muted">Keine Daten im gewählten Zeitraum.</p>}
        </section>
        <section className="card card-pad">
          <h2 style={{ marginBottom: 12 }}>Medienartikel: Entscheidungen</h2>
          <PieChart data={md} donut />
          <p className="small muted">Leserbrief- und Kommentar-Entscheidungen zusammen.</p>
        </section>
        <section className="card card-pad">
          <h2 style={{ marginBottom: 12 }}>Ausnutzung des Zeichenlimits</h2>
          <div className="stack">
            {lu.map((b) => (
              <div key={b.key}>
                <div className="row small">
                  <span style={{ flex: 1 }}>{b.label}</span>
                  <strong>{b.value} %</strong>
                </div>
                <Progress value={b.value} label={`Limit-Ausnutzung ${b.label}`} />
              </div>
            ))}
          </div>
        </section>
        <section className="card card-pad">
          <h2 style={{ marginBottom: 12 }}>Vergleich nach Benutzer</h2>
          {us.length ? <BarChart data={us} horizontal /> : <p className="muted">Keine Daten.</p>}
        </section>
        <section className="card card-pad">
          <h2 style={{ marginBottom: 12 }}>Meistverwendete Grundpositionen</h2>
          {au.some((a) => a.value) ? <BarChart data={au} horizontal /> : <p className="muted">Noch keine Entwürfe mit ausgewählten Grundpositionen.</p>}
        </section>
        <section className="card card-pad span-2">
          <h2 style={{ marginBottom: 12 }}>Medienquellen</h2>
          {src.length ? <BarChart data={src} horizontal /> : <p className="muted">Noch keine Medienartikel.</p>}
        </section>
      </div>
    </div>
  );
}
