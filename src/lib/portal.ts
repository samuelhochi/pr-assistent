// Unterschriften-Portal: Kartendaten, Stände je Gemeinde, Auswertung und Übernahme der Meldungen aus dem E-Mail-Eingang.
import * as db from './db';
import * as helper from './helper';
import { decodeReport, DEFAULT_REPORT_URL, hashCode, REPORT_TO, type Gemeinde } from './portalformat';
import { isLive, save, session } from './repo';
import type { Gemeindeverantwortlicher, PortalSettings, ReportData, SignatureCount, SigReport } from './types';
import { hash, nowIso } from './util';

export const SETTINGS_ID = '5164a000-0000-4000-8000-000000000000';
/** Feste ID je Gemeinde: zwei Computer legen für dieselbe Gemeinde nie zwei Datensätze an. */
export const sigId = (bfs: number) => `5164a000-0000-4000-8000-${String(bfs).padStart(12, '0')}`;
/** Feste ID je E-Mail: dieselbe Meldung wird nie doppelt übernommen. */
export function reportId(messageId: string): string {
  const hx = [1, 2, 3].map((seed) => parseInt(hash(messageId, seed), 36).toString(16).padStart(14, '0')).join('').slice(0, 32);
  return `${hx.slice(0, 8)}-${hx.slice(8, 12)}-4${hx.slice(13, 16)}-8${hx.slice(17, 20)}-${hx.slice(20, 32)}`;
}

export const DEFAULT_SETTINGS: Omit<PortalSettings, keyof import('./types').BaseRecord> = { goal: 100000, deadline: null, startDate: null, reportUrl: DEFAULT_REPORT_URL };

export const total = (s?: Pick<SignatureCount, 'gesammelt' | 'eingereicht' | 'beglaubigt'> | null) => (s ? s.gesammelt + s.eingereicht + s.beglaubigt : 0);

// ---------------------------------------------------------------- Karte (TopoJSON → SVG-Pfade)
export interface MapShape {
  bfs: number;
  name: string;
  kt: string;
  d: string;
  /** Mittelpunkt (für Beschriftung/Zoom) */
  cx: number;
  cy: number;
}
export interface MapData {
  width: number;
  height: number;
  gemeinden: MapShape[];
  kantone: { kt: string; d: string; cx: number; cy: number }[];
  seen: string[];
  land: string;
}

interface Topo {
  transform: { scale: [number, number]; translate: [number, number] };
  arcs: number[][][];
  objects: Record<string, { geometries: { type: string; arcs: unknown; id?: number | string; properties?: Record<string, string> }[] }>;
}

let mapPromise: Promise<MapData> | null = null;

/** Lädt die Gemeindegrenzen (swisstopo/BFS 2026) und rechnet sie in SVG-Pfade um. */
export function loadMap(): Promise<MapData> {
  mapPromise ??= fetch('data/ch-2026.json')
    .then((r) => {
      if (!r.ok) throw new Error('Die Karte der Gemeinden konnte nicht geladen werden.');
      return r.json();
    })
    .then((t: Topo) => buildMap(t))
    .catch((e) => {
      mapPromise = null;
      throw e;
    });
  return mapPromise;
}

export function buildMap(t: Topo): MapData {
  const [sx, sy] = t.transform.scale;
  const [tx, ty] = t.transform.translate;
  // Bögen dekodieren (Delta-Kodierung) und flächentreu genug für die Schweiz projizieren
  const lat0 = 46.8;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const minLon = 5.95;
  const maxLat = 47.82;
  const W = 1000;
  const scale = W / ((10.5 - minLon) * k);
  const arcs = t.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      const lon = x * sx + tx;
      const lat = y * sy + ty;
      return [(lon - minLon) * k * scale, (maxLat - lat) * scale] as [number, number];
    });
  });
  const ring = (ids: number[]) => {
    const pts: [number, number][] = [];
    for (const i of ids) {
      const a = i >= 0 ? arcs[i] : [...arcs[~i]].reverse();
      pts.push(...(pts.length ? a.slice(1) : a));
    }
    return pts;
  };
  const pathOf = (g: { type: string; arcs: unknown }) => {
    const polys = (g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? (g.arcs as unknown[]) : []) as number[][][];
    let d = '';
    let ax = 0;
    let ay = 0;
    let n = 0;
    let best = 0;
    for (const poly of polys) {
      poly.forEach((ids, ri) => {
        const pts = ring(ids);
        if (pts.length < 3) return;
        d += 'M' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L') + 'Z';
        if (ri === 0) {
          // Mittelpunkt des grössten Teils (für Zoom auf eine Gemeinde)
          let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity; // prettier-ignore
          for (const [x, y] of pts) {
            minx = Math.min(minx, x);
            maxx = Math.max(maxx, x);
            miny = Math.min(miny, y);
            maxy = Math.max(maxy, y);
          }
          const area = (maxx - minx) * (maxy - miny);
          if (area >= best) {
            best = area;
            ax = (minx + maxx) / 2;
            ay = (miny + maxy) / 2;
          }
          n++;
        }
      });
    }
    return { d, cx: n ? ax : 0, cy: n ? ay : 0 };
  };
  const gemeinden = t.objects.municipalities.geometries.map((g) => ({ bfs: Number(g.id), name: g.properties?.n ?? String(g.id), kt: g.properties?.k ?? '', ...pathOf(g) }));
  const kantone = t.objects.cantons.geometries.map((g) => ({ kt: g.properties?.k ?? '', ...pathOf(g) }));
  const seen = (t.objects.lakes?.geometries ?? []).map((g) => pathOf(g).d);
  const land = (t.objects.country?.geometries ?? []).map((g) => pathOf(g).d).join('');
  const height = Math.ceil((maxLat - 45.8) * scale);
  return { width: W, height, gemeinden, kantone, seen, land };
}

/** Farbstufen der Karte (Anzahl Unterschriften). */
export const STEPS = [1, 25, 100, 250, 500, 1000];
export const stepOf = (n: number) => (n <= 0 ? 0 : STEPS.filter((s) => n >= s).length);

// ---------------------------------------------------------------- Auswertung
export interface Totals {
  gesammelt: number;
  eingereicht: number;
  beglaubigt: number;
  total: number;
  gemeindenMitDaten: number;
  gemeindenMitGv: number;
}

export function totals(counts: SignatureCount[], gvs: Gemeindeverantwortlicher[]): Totals {
  const t = { gesammelt: 0, eingereicht: 0, beglaubigt: 0, total: 0, gemeindenMitDaten: 0, gemeindenMitGv: 0 };
  for (const c of counts) {
    t.gesammelt += c.gesammelt;
    t.eingereicht += c.eingereicht;
    t.beglaubigt += c.beglaubigt;
    if (total(c) > 0) t.gemeindenMitDaten++;
  }
  t.total = t.gesammelt + t.eingereicht + t.beglaubigt;
  t.gemeindenMitGv = new Set(gvs.flatMap((g) => g.gemeinden)).size;
  return t;
}

/** Zuständigkeit je Gemeinde (BFS → Personen). */
export function gvByGemeinde(gvs: Gemeindeverantwortlicher[]): Map<number, Gemeindeverantwortlicher[]> {
  const m = new Map<number, Gemeindeverantwortlicher[]>();
  for (const g of gvs) for (const b of g.gemeinden) m.set(b, [...(m.get(b) ?? []), g]);
  return m;
}

// ---------------------------------------------------------------- Speichern
export async function saveCount(bfs: number, v: { gesammelt: number; eingereicht: number; beglaubigt: number }, extra: Partial<SignatureCount> = {}) {
  const id = sigId(bfs);
  const before = await db.get<SignatureCount>('signatures', id);
  return save<SignatureCount>('signatures', { ...(before ?? {}), id, bfs, ...v, source: 'manuell', ...extra }, { note: extra.source === 'meldung' ? 'Meldung übernommen' : 'Stand von Hand angepasst' });
}

export async function getSettings(): Promise<PortalSettings> {
  const s = await db.get<PortalSettings>('portalSettings', SETTINGS_ID);
  return { ...DEFAULT_SETTINGS, ...(s ?? {}), id: SETTINGS_ID } as PortalSettings;
}

// ---------------------------------------------------------------- Meldungen aus dem E-Mail-Eingang
export interface ImportResult {
  neu: number;
  uebernommen: number;
  zuPruefen: number;
  veraltet: number;
  archiviert: number;
}

/** Prüft eine Meldung gegen die Datenbank. Liefert die Gründe, warum sie nicht automatisch übernommen werden darf. */
export async function checkReport(env: { email: string; code: string; gemeinden: ReportData['gemeinden'] }, fromEmail: string, gvs: Gemeindeverantwortlicher[], names: Map<number, Gemeinde>) {
  const reasons: string[] = [];
  const gv = gvs.find((g) => g.email.toLowerCase() === env.email.toLowerCase());
  if (!gv) {
    reasons.push(`Keine gemeindeverantwortliche Person mit der Adresse ${env.email} erfasst.`);
    return { gv: null, reasons };
  }
  if (fromEmail.toLowerCase() !== gv.email.toLowerCase()) reasons.push(`Absender ${fromEmail || '(unbekannt)'} passt nicht zur erfassten Adresse ${gv.email}.`);
  if (!gv.codeHash || !gv.codeSalt) reasons.push('Für diese Person wurde noch kein Zugangscode ausgestellt.');
  else if ((await hashCode(env.code, gv.codeSalt)) !== gv.codeHash) reasons.push('Der Zugangscode stimmt nicht (falsch oder durch einen neuen ersetzt).');
  const unknown = env.gemeinden.filter((g) => !names.has(g.b));
  if (unknown.length) reasons.push(`Unbekannte Gemeindenummer(n): ${unknown.map((g) => g.b).join(', ')}.`);
  for (const g of env.gemeinden) {
    const other = gvs.find((x) => x.id !== gv.id && x.gemeinden.includes(g.b));
    if (other) reasons.push(`${names.get(g.b)?.n ?? g.b} ist bereits ${other.name} zugeordnet.`);
  }
  return { gv, reasons };
}

/** Übernimmt eine Meldung: Angaben der Person, Zuständigkeit und Stände der gemeldeten Gemeinden. */
export async function applyReport(rep: SigReport, gv: Gemeindeverantwortlicher, p: ReportData) {
  const nextGv: Gemeindeverantwortlicher = {
    ...gv,
    name: p.name || gv.name,
    phone: p.phone || gv.phone,
    street: p.street || gv.street,
    zip: p.zip || gv.zip,
    city: p.city || gv.city,
    gemeinden: p.gemeinden.map((g) => g.b),
    lastReportAt: p.at,
  };
  await save<Gemeindeverantwortlicher>('gv', nextGv, { note: 'Angaben aus Meldung übernommen' });
  for (const g of p.gemeinden) await saveCount(g.b, { gesammelt: g.g, eingereicht: g.e, beglaubigt: g.bg }, { source: 'meldung', gvId: gv.id, reportId: rep.id });
}

/** «E-Mail-Eingang abrufen»: neue Meldungen lesen, prüfen, übernehmen oder zur Prüfung ablegen. */
export async function importReports(names: Map<number, Gemeinde>, days = 60): Promise<ImportResult> {
  const res = await helper.sigFetch(days);
  const known = new Set((await db.all<SigReport>('sigReports')).map((r) => r.id));
  const out: ImportResult = { neu: 0, uebernommen: 0, zuPruefen: 0, veraltet: 0, archiviert: res.archived };
  // älteste zuerst: eine spätere Meldung derselben Person gewinnt
  const items = [...res.items].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  for (const it of items) {
    const id = reportId(it.messageId);
    if (known.has(id)) continue;
    known.add(id);
    out.neu++;
    const env = decodeReport(it.body);
    const base: Partial<SigReport> = { id, messageId: it.messageId, receivedAt: it.receivedAt, fromEmail: it.fromEmail, fromName: it.fromName, subject: it.subject, archivedAs: it.archivedAs ?? null };
    if (!env) {
      await save<SigReport>('sigReports', { ...base, status: 'zu-pruefen', reasons: ['Die Meldung ist nicht lesbar (Text unvollständig oder verändert).'], payload: null }, { note: 'Meldung eingegangen' });
      out.zuPruefen++;
      continue;
    }
    const { code: _code, v: _v, ...payload } = env;
    void _code;
    void _v;
    const gvs = (await db.all<Gemeindeverantwortlicher>('gv')).filter(isLive);
    const { gv, reasons } = await checkReport(env, it.fromEmail, gvs, names);
    if (gv && !reasons.length && gv.lastReportAt && gv.lastReportAt >= payload.at) {
      await save<SigReport>('sigReports', { ...base, status: 'veraltet', reasons: ['Es liegt bereits eine neuere Meldung dieser Person vor.'], gvId: gv.id, payload }, { note: 'Meldung eingegangen' });
      out.veraltet++;
      continue;
    }
    const rep = await save<SigReport>('sigReports', { ...base, status: reasons.length || !gv ? 'zu-pruefen' : 'uebernommen', reasons, gvId: gv?.id ?? null, payload }, { note: 'Meldung eingegangen' });
    if (gv && !reasons.length) {
      await applyReport(rep, gv, payload);
      out.uebernommen++;
    } else out.zuPruefen++;
  }
  return out;
}

/** Meldung nach Prüfung von Hand übernehmen (auch wenn Absender, Code oder Zuordnung nicht passen). */
export async function acceptReport(rep: SigReport) {
  if (!rep.payload) throw new Error('Diese Meldung ist nicht lesbar und kann nicht übernommen werden.');
  const gvs = (await db.all<Gemeindeverantwortlicher>('gv')).filter(isLive);
  let gv = gvs.find((g) => g.id === rep.gvId) ?? gvs.find((g) => g.email.toLowerCase() === rep.payload!.email.toLowerCase());
  if (!gv) gv = await save<Gemeindeverantwortlicher>('gv', { name: rep.payload.name || rep.payload.email, email: rep.payload.email, gemeinden: [] }, { note: 'Aus Meldung angelegt' });
  // Gemeinden, die bisher anderen zugeordnet waren, wechseln zur meldenden Person
  for (const other of gvs.filter((x) => x.id !== gv!.id)) {
    const rest = other.gemeinden.filter((b) => !rep.payload!.gemeinden.some((g) => g.b === b));
    if (rest.length !== other.gemeinden.length) await save<Gemeindeverantwortlicher>('gv', { ...other, gemeinden: rest }, { note: `Gemeinde(n) an ${gv.name} übergeben` });
  }
  await applyReport(rep, gv, rep.payload);
  await save<SigReport>('sigReports', { ...rep, status: 'uebernommen', gvId: gv.id, reasons: [...rep.reasons, `Von Hand übernommen durch ${session.user?.name ?? '–'} am ${new Date().toLocaleDateString('de-CH')}.`] }, { note: 'Meldung von Hand übernommen' });
}

export const rejectReport = (rep: SigReport) => save<SigReport>('sigReports', { ...rep, status: 'abgelehnt' }, { note: 'Meldung abgelehnt' });

// ---------------------------------------------------------------- Zugangs-E-Mail
/** Text- und HTML-Fassung der Zugangs-E-Mail an eine gemeindeverantwortliche Person. */
export function accessMail(p: Gemeindeverantwortlicher, code: string, url: string, names: Map<number, Gemeinde>) {
  const gem = p.gemeinden.map((b) => names.get(b)?.n ?? `BFS ${b}`).join(', ');
  const text = [
    `Guten Tag ${p.name}`,
    '',
    `Vielen Dank, dass Sie als Gemeindeverantwortliche/r Unterschriften für die Grundrechtsinitiative sammeln${gem ? ` (${gem})` : ''}.`,
    '',
    'Den aktuellen Stand Ihrer Unterschriften melden Sie auf dieser Seite:',
    url,
    '',
    `E-Mail-Adresse: ${p.email}`,
    `Ihr persönlicher Zugangscode: ${code}`,
    '',
    'So geht es:',
    '1. Seite öffnen, E-Mail-Adresse und Zugangscode eingeben.',
    '2. Ihre Gemeinden wählen und je Gemeinde eintragen, wie viele Unterschriften sich gerade in welchem Stadium befinden:',
    '   Gesammelt = bei Ihnen, noch nicht eingereicht · Eingereicht = bei der Gemeinde zur Stimmrechtsbescheinigung · Beglaubigt = bescheinigt.',
    `3. «Meldung senden» öffnet Ihr E-Mail-Programm mit einer fertigen Nachricht an ${REPORT_TO}. Bitte von ${p.email} aus senden.`,
    '',
    'Bitte geben Sie den Zugangscode nicht weiter. Ein neuer Code ersetzt diesen.',
    '',
    'Freundliche Grüsse',
    'Grundrechtsinitiative',
  ].join('\n');
  // HTML-Fassung: Knopf «Zur Melde-Seite» statt der Adresse (die Textfassung behält die Adresse für E-Mail-Programme ohne HTML)
  const esc = (l: string) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const button = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:12px 0 0"><tr><td style="background:#292929"><a href="${esc(url)}" style="display:inline-block;padding:12px 22px;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">Zur Melde-Seite</a></td></tr></table>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#383838">${text
    .split('\n')
    .map((l) => (l === url ? button : l === 'Den aktuellen Stand Ihrer Unterschriften melden Sie auf dieser Seite:' ? 'Den aktuellen Stand Ihrer Unterschriften melden Sie auf der Melde-Seite:' : esc(l)))
    .join('<br>')
    .replace(/<br>(<table)/, '$1')
    .replace(/(<\/table>)<br>/, '$1')}</div>`;
  return { subject: 'Ihr Zugang zur Unterschriften-Meldung der Grundrechtsinitiative', text, html };
}


export { nowIso };
