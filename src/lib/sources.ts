// Quellenordner (über den lokalen Helfer): Grundpositionen (Word/PDF/Text), E-Mail-Versandliste (Excel), Bilder.
// Die Dateien bleiben die massgebliche Quelle; die App übernimmt sie in ihre Datenbank und gleicht Änderungen ab.
import JSZip from 'jszip';
import * as db from './db';
import { helperConfig, sessionToken, HelperError } from './helper';
import { can, isLive, log, session, setSetting, stamp } from './repo';
import type { Article, Contact } from './types';
import { isEmail } from './validate';
import { nowIso, swissify } from './util';

export type SourceFolder = 'grundpositionen' | 'kontakte' | 'bilder';
export interface SourceFile {
  name: string;
  size: number;
  mtime: number;
}
export interface SourceList {
  root: string;
  folders: Record<SourceFolder, { path: string; exists: boolean; files: SourceFile[] }>;
}

async function req(path: string, init: RequestInit = {}): Promise<Response> {
  const cfg = await helperConfig();
  let r: Response;
  try {
    r = await fetch(`${cfg.url}${path}`, { ...init, headers: { 'Content-Type': 'application/json', 'X-Helper-Key': cfg.key, 'X-Session': sessionToken(), ...(init.headers ?? {}) } });
  } catch {
    throw new HelperError('Der lokale Helfer ist nicht erreichbar. Der Quellenordner kann nur mit laufendem Helfer gelesen werden.', true);
  }
  if (!r.ok) {
    let msg = `Fehler ${r.status}`;
    try {
      msg = ((await r.json()) as { error?: string }).error ?? msg;
    } catch {
      /* leer */
    }
    throw new HelperError(msg, false, r.status);
  }
  return r;
}

export const listSources = async () => (await req('/api/sources')).json() as Promise<SourceList>;
export const sourceFile = async (folder: SourceFolder, name: string) => (await req(`/api/sources/file?folder=${folder}&name=${encodeURIComponent(name)}`)).blob();
export const saveImageToFolder = async (name: string, b64: string) => (await req('/api/sources/bilder', { method: 'POST', body: JSON.stringify({ name, b64 }) })).json() as Promise<SourceFile>;
export const removeImageFromFolder = async (name: string) => (await req('/api/sources/bilder/remove', { method: 'POST', body: JSON.stringify({ name }) })).json() as Promise<{ movedTo: string }>;

// ---------------------------------------------------------------- Word (DOCX)
/** Wandelt eine Word-Datei in einfaches Markdown (Titel, Überschriften, Absätze, Listen). */
export async function docxToMarkdown(data: Blob | ArrayBuffer): Promise<{ title: string; markdown: string }> {
  const zip = await JSZip.loadAsync(data);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) throw new Error('Die Word-Datei ist beschädigt (word/document.xml fehlt).');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const out: string[] = [];
  let title = '';
  for (const p of Array.from(doc.getElementsByTagNameNS(W, 'p'))) {
    const style = p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') ?? p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttribute('w:val') ?? '';
    const isList = p.getElementsByTagNameNS(W, 'numPr').length > 0;
    let text = '';
    for (const node of Array.from(p.getElementsByTagNameNS(W, '*'))) {
      if (node.localName === 't') text += node.textContent ?? '';
      else if (node.localName === 'tab') text += ' ';
      else if (node.localName === 'br') text += ' ';
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/^Title$/i.test(style)) {
      title ||= text;
      out.push(`# ${text}`);
    } else if (/^(Heading|berschrift)1$/i.test(style.replace(/^Ü/, ''))) out.push(`## ${text}`);
    else if (/^(Heading|berschrift)[2-9]$/i.test(style.replace(/^Ü/, ''))) out.push(`### ${text}`);
    else if (isList || /List/i.test(style)) out.push(`- ${text}`);
    else out.push(text);
  }
  return { title, markdown: swissify(out.join('\n\n')) };
}

// ---------------------------------------------------------------- PDF
/** Liest den Text einer PDF (pdf.js, wird bei Bedarf geladen). Kopf- und Fusszeilen gedruckter Webseiten werden entfernt. */
export async function pdfToMarkdown(data: ArrayBuffer): Promise<{ title: string; markdown: string; pages: number }> {
  const pdfjs = await import('pdfjs-dist/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', document.baseURI).href;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  const pages: string[][] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const lines: string[] = [];
    let cur = '';
    let lastY: number | null = null;
    for (const it of tc.items as { str: string; transform: number[]; hasEOL?: boolean }[]) {
      const y = it.transform?.[5] ?? 0;
      if (lastY !== null && Math.abs(y - lastY) > 2 && cur.trim()) {
        lines.push(cur.trim());
        cur = '';
      }
      cur += it.str;
      if (it.hasEOL) {
        if (cur.trim()) lines.push(cur.trim());
        cur = '';
      }
      lastY = y;
    }
    if (cur.trim()) lines.push(cur.trim());
    pages.push(lines);
  }
  return { ...cleanPdfLines(pages, (await pdf.getMetadata().catch(() => null))?.info as { Title?: string } | undefined), pages: pdf.numPages };
}

/** Entfernt Kopf-/Fusszeilen (wiederkehrend, Seitenzahlen, Zeitstempel, Adressen) und fügt Zeilen zu Absätzen zusammen. */
export function cleanPdfLines(pages: string[][], info?: { Title?: string }): { title: string; markdown: string } {
  const count = new Map<string, number>();
  pages.forEach((lines) => new Set(lines).forEach((l) => count.set(l, (count.get(l) ?? 0) + 1)));
  const repeated = (l: string) => pages.length > 2 && (count.get(l) ?? 0) >= Math.ceil(pages.length * 0.6);
  // Seitenzahl, Druckdatum/-zeit und Adressen dürfen auch kombiniert in einer Zeile stehen («1 von 7 30.11.2026, 10:22»)
  const noise = (l: string) =>
    !l
      .replace(/\b\d+\s*(von|\/|of)\s*\d+\b/gi, '')
      .replace(/\b\d{1,2}\.\d{1,2}\.\d{2,4},?(\s+\d{1,2}:\d{2}(:\d{2})?)?/g, '')
      .replace(/\bhttps?:\/\/\S+/g, '')
      .replace(/^\d+$/, '')
      .trim();
  const paras: string[] = [];
  let buf = '';
  const flush = () => {
    if (buf.trim()) paras.push(buf.trim());
    buf = '';
  };
  for (const lines of pages) {
    for (const raw of lines) {
      const l = raw.replace(/\s+/g, ' ').trim();
      if (!l || repeated(l) || noise(l)) continue;
      if (/^[•▪◦·-]\s*/.test(l)) {
        flush();
        buf = `- ${l.replace(/^[•▪◦·-]\s*/, '')}`;
        continue;
      }
      if (buf && !/[.!?:»;]$/.test(buf) && /^[a-zäöüß(«"]/.test(l)) buf += ` ${l}`;
      else if (buf && !/[.!?:»]$/.test(buf) && l.length > 30) buf += ` ${l}`;
      else {
        flush();
        buf = l;
      }
    }
  }
  flush();
  const title = (info?.Title || pages.flat().find((l) => repeated(l) && !noise(l.trim()) && /[a-zäöü]{3}/i.test(l) && l.length > 10) || '').replace(/\s*https?:\/\/\S+/g, '').trim();
  return { title, markdown: swissify(paras.join('\n\n')) };
}

// ---------------------------------------------------------------- Excel-Versandliste
export interface ListContact {
  name: string;
  email: string;
  group: string;
  organisation: string;
  notes: string;
}
/** Liest alle Tabellenblätter mit einer Spalte «E-Mail». Gruppe = Blattname + Kategorie. */
export async function readContactList(data: Blob | ArrayBuffer): Promise<{ contacts: ListContact[]; sheets: string[]; skipped: number }> {
  const zip = await JSZip.loadAsync(data);
  const parser = new DOMParser();
  const shared: string[] = [];
  const ss = await zip.file('xl/sharedStrings.xml')?.async('string');
  if (ss) parser.parseFromString(ss, 'application/xml').querySelectorAll('si').forEach((si) => shared.push([...si.querySelectorAll('t')].map((t) => t.textContent ?? '').join('')));
  const wb = parser.parseFromString((await zip.file('xl/workbook.xml')?.async('string')) ?? '', 'application/xml');
  const rels = parser.parseFromString((await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '', 'application/xml');
  const target = (rid: string) => [...rels.querySelectorAll('Relationship')].find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') ?? '';
  const contacts: ListContact[] = [];
  const sheets: string[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const sh of Array.from(wb.getElementsByTagName('sheet'))) {
    const name = sh.getAttribute('name') ?? '';
    const rid = sh.getAttribute('r:id') ?? sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '';
    const path = 'xl/' + target(rid).replace(/^\/?xl\//, '').replace(/^\//, '');
    const xml = await zip.file(path)?.async('string');
    if (!xml) continue;
    const rows: string[][] = [];
    parser
      .parseFromString(xml, 'application/xml')
      .querySelectorAll('sheetData > row')
      .forEach((row) => {
        const r: string[] = [];
        row.querySelectorAll('c').forEach((c) => {
          const ref = c.getAttribute('r') ?? '';
          const col = ref.replace(/\d+/g, '').split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
          const t = c.getAttribute('t');
          const v = t === 's' ? (shared[Number(c.querySelector('v')?.textContent ?? -1)] ?? '') : t === 'inlineStr' ? [...c.querySelectorAll('is t')].map((x) => x.textContent ?? '').join('') : (c.querySelector('v')?.textContent ?? '');
          r[col >= 0 ? col : r.length] = v;
        });
        rows.push(Array.from(r, (x) => (x ?? '').trim()));
      });
    const headIdx = rows.findIndex((r) => r.some((c) => /^e-?mail/i.test(c)));
    if (headIdx < 0) continue;
    const head = rows[headIdx].map((h) => h.toLowerCase());
    const col = (re: RegExp) => head.findIndex((h) => re.test(h));
    const cEmail = col(/^e-?mail/);
    const cOrg = col(/organisation|medium|firma/);
    const cName = col(/^name|kontakt/);
    const cCat = col(/kategorie/);
    const extra = [col(/ebene/), col(/ort|kanton/), col(/fraktion/), col(/status/)].filter((i) => i >= 0);
    sheets.push(name);
    for (const r of rows.slice(headIdx + 1)) {
      const email = (r[cEmail] ?? '').toLowerCase();
      if (!email) continue;
      if (!isEmail(email) || seen.has(email)) {
        skipped++;
        continue;
      }
      seen.add(email);
      const org = cOrg >= 0 ? r[cOrg] : '';
      const person = cName >= 0 ? r[cName] : '';
      const cat = cCat >= 0 ? r[cCat] : '';
      contacts.push({
        email,
        organisation: org,
        name: person || org || email,
        group: cat ? `${name} – ${cat}` : name,
        notes: extra.map((i) => `${rows[headIdx][i]}: ${r[i] ?? ''}`).filter((x) => !/:\s*$/.test(x)).join(' · '),
      });
    }
  }
  return { contacts, sheets, skipped };
}

// ---------------------------------------------------------------- Abgleich mit der Datenbank
export interface SyncReport {
  added: number;
  updated: number;
  removed: number;
  unchanged: number;
  errors: string[];
}

/** Bei Verbesserungen am Einlesen erhöhen: dann werden alle Dateien neu gelesen. */
export const PARSER_VERSION = 2;

/** Grundpositionen aus dem Ordner übernehmen. Neue/geänderte Dateien werden eingelesen, entfernte archiviert. */
export async function syncGrundpositionen(list?: SourceList): Promise<SyncReport> {
  const src = list ?? (await listSources());
  const files = src.folders.grundpositionen.files;
  const all = await db.all<Article>('articles');
  const rep: SyncReport = { added: 0, updated: 0, removed: 0, unchanged: 0, errors: [] };
  const writable = can('edit');
  for (const f of files) {
    const cur = all.find((a) => a.sourceFile === f.name && !a.purgedAt);
    if (cur && cur.sourceMtime === f.mtime && cur.sourceParser === PARSER_VERSION && !cur.deletedAt && !cur.archivedAt) {
      rep.unchanged++;
      continue;
    }
    if (!writable) continue;
    try {
      const blob = await sourceFile('grundpositionen', f.name);
      const ext = f.name.toLowerCase().split('.').pop();
      let title = '';
      let markdown = '';
      if (ext === 'docx') ({ title, markdown } = await docxToMarkdown(blob));
      else if (ext === 'pdf') ({ title, markdown } = await pdfToMarkdown(await blob.arrayBuffer()));
      else markdown = swissify(await blob.text());
      const name = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
      void title;
      const rec = stamp<Article>({
        ...(cur ?? {}),
        title: name,
        body: markdown,
        tags: ['Grundposition', ext?.toUpperCase() ?? ''],
        sourceFile: f.name,
        sourceMtime: f.mtime,
        sourceParser: PARSER_VERSION,
        publishedAt: new Date(f.mtime).toISOString(),
        deletedAt: null,
        archivedAt: null,
      } as Article);
      await db.put('articles', rec);
      await log('articles', rec as never, cur ? 'geändert' : 'importiert', cur ? { body: '(vorherige Fassung)' } : undefined, cur ? { body: '(neue Fassung aus Datei)' } : undefined, `Quellenordner: ${f.name}`);
      cur ? rep.updated++ : rep.added++;
    } catch (e) {
      rep.errors.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (writable) {
    for (const a of all.filter((x) => x.sourceFile && isLive(x) && !x.archivedAt && !files.some((f) => f.name === x.sourceFile))) {
      const next = { ...a, archivedAt: nowIso(), updatedAt: nowIso(), updatedBy: session.user?.id };
      await db.put('articles', next);
      await log('articles', next as never, 'archiviert', undefined, undefined, `Datei «${a.sourceFile}» nicht mehr im Quellenordner`);
      rep.removed++;
    }
  }
  await setSetting('sourcesSyncedAt', nowIso());
  return rep;
}

/** E-Mail-Versandliste (Excel) als Kontakte übernehmen. Nicht mehr enthaltene Adressen werden deaktiviert. */
export async function syncContacts(list?: SourceList): Promise<SyncReport & { file: string | null }> {
  const src = list ?? (await listSources());
  const file = src.folders.kontakte.files.find((f) => f.name.toLowerCase().endsWith('.xlsx')) ?? null;
  const rep = { added: 0, updated: 0, removed: 0, unchanged: 0, errors: [] as string[], file: file?.name ?? null };
  if (!file || !can('edit')) return rep;
  const { contacts, skipped } = await readContactList(await sourceFile('kontakte', file.name));
  if (skipped) rep.errors.push(`${skipped} Zeilen ohne gültige oder mit doppelter E-Mail-Adresse übersprungen.`);
  const all = await db.all<Contact>('contacts');
  const byEmail = new Map(all.filter((c) => !c.purgedAt).map((c) => [c.email.toLowerCase(), c]));
  const changed: Contact[] = [];
  const now = nowIso();
  for (const c of contacts) {
    const cur = byEmail.get(c.email);
    const next = { name: c.name, email: c.email, group: c.group, organisation: c.organisation, notes: c.notes, active: true, sourceFile: file.name, deletedAt: null, archivedAt: null };
    if (cur && Object.entries(next).every(([k, v]) => JSON.stringify((cur as unknown as Record<string, unknown>)[k] ?? null) === JSON.stringify(v ?? null))) {
      rep.unchanged++;
      continue;
    }
    changed.push(stamp<Contact>({ ...(cur ?? {}), ...next } as Contact));
    cur ? rep.updated++ : rep.added++;
  }
  const inList = new Set(contacts.map((c) => c.email));
  for (const c of all.filter((x) => x.sourceFile && x.active && isLive(x) && !inList.has(x.email.toLowerCase()))) {
    changed.push({ ...c, active: false, notes: `${c.notes ?? ''} · nicht mehr in der Versandliste`.replace(/^ · /, ''), updatedAt: now, updatedBy: session.user?.id });
    rep.removed++;
  }
  if (changed.length) {
    await db.bulkPut('contacts', changed);
    await log('contacts', { id: 'versandliste', title: `E-Mail-Versandliste ${file.name}` }, 'importiert', undefined, undefined, `${rep.added} neu, ${rep.updated} geändert, ${rep.removed} deaktiviert`);
  }
  return rep;
}

/** Abgleich beider Ordner im Hintergrund (beim Start und alle 10 Minuten). */
export async function syncAllSources(): Promise<{ g: SyncReport; k: SyncReport } | null> {
  try {
    const list = await listSources();
    return { g: await syncGrundpositionen(list), k: await syncContacts(list) };
  } catch {
    return null;
  }
}
