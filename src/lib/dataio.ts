// Import und Export einzelner Tabellen (JSON, CSV, Excel) mit Prüfung und Duplikaterkennung.
import * as db from './db';
import { parseCsv, rowsToObjects, toCsv } from './csv';
import { readXlsx, writeXlsx, type Cell } from './xlsx';
import { createRestorePoint, log, stamp, can } from './repo';
import type { Article, BaseRecord, Contact, Draft, MediaItem } from './types';
import { CHANNEL_LABEL, MEDIA_STATE_LABEL, STATUS_LABEL } from './types';
import { isEmail, isUuid } from './validate';
import { fmtDate, fmtDateTime, normalizeUrl, parseDate } from './util';
import { stripMarkup } from './compose';

export type ImportTable = 'contacts' | 'articles' | 'media';

export interface Column<T> {
  key: string;
  label: string;
  get: (r: T) => Cell;
}

export const EXPORT_COLUMNS = {
  contacts: [
    { key: 'name', label: 'Name', get: (r: Contact) => r.name },
    { key: 'email', label: 'E-Mail', get: (r: Contact) => r.email },
    { key: 'group', label: 'Gruppe', get: (r: Contact) => r.group },
    { key: 'active', label: 'Aktiv', get: (r: Contact) => (r.active ? 'ja' : 'nein') },
    { key: 'notes', label: 'Bemerkung', get: (r: Contact) => r.notes ?? '' },
    { key: 'id', label: 'ID', get: (r: Contact) => r.id },
  ] as Column<Contact>[],
  articles: [
    { key: 'title', label: 'Titel', get: (r: Article) => r.title },
    { key: 'publishedAt', label: 'Datum', get: (r: Article) => fmtDate(r.publishedAt) },
    { key: 'url', label: 'Adresse', get: (r: Article) => r.url ?? '' },
    { key: 'tags', label: 'Schlagwörter', get: (r: Article) => r.tags.join(', ') },
    { key: 'body', label: 'Text', get: (r: Article) => r.body },
    { key: 'id', label: 'ID', get: (r: Article) => r.id },
  ] as Column<Article>[],
  media: [
    { key: 'title', label: 'Titel', get: (r: MediaItem) => r.title },
    { key: 'source', label: 'Quelle', get: (r: MediaItem) => r.source },
    { key: 'publishedAt', label: 'Datum', get: (r: MediaItem) => fmtDate(r.publishedAt) },
    { key: 'url', label: 'Adresse', get: (r: MediaItem) => r.url },
    { key: 'leserbrief', label: 'Leserbrief', get: (r: MediaItem) => MEDIA_STATE_LABEL[r.state.leserbrief] },
    { key: 'kommentar', label: 'Kommentar', get: (r: MediaItem) => MEDIA_STATE_LABEL[r.state.kommentar] },
    { key: 'redaktionEmail', label: 'Redaktion E-Mail', get: (r: MediaItem) => r.redaktionEmail ?? '' },
    { key: 'id', label: 'ID', get: (r: MediaItem) => r.id },
  ] as Column<MediaItem>[],
  drafts: [
    { key: 'channel', label: 'Bereich', get: (r: Draft) => CHANNEL_LABEL[r.channel] },
    { key: 'title', label: 'Titel', get: (r: Draft) => r.title },
    { key: 'status', label: 'Status', get: (r: Draft) => STATUS_LABEL[r.status] },
    { key: 'updatedAt', label: 'Geändert', get: (r: Draft) => fmtDateTime(r.updatedAt) },
    { key: 'sentAt', label: 'Gesendet', get: (r: Draft) => fmtDateTime(r.sentAt) },
    { key: 'limit', label: 'Limit', get: (r: Draft) => r.limit },
    { key: 'body', label: 'Text', get: (r: Draft) => stripMarkup(r.body) },
    { key: 'id', label: 'ID', get: (r: Draft) => r.id },
  ] as Column<Draft>[],
};

export function exportCsv<T>(rows: T[], cols: Column<T>[]): Blob {
  const objs = rows.map((r) => Object.fromEntries(cols.map((c) => [c.key, c.get(r)])));
  return new Blob([toCsv(objs, cols)], { type: 'text/csv;charset=utf-8' });
}

export function exportXlsx<T>(rows: T[], cols: Column<T>[], name: string): Promise<Blob> {
  return writeXlsx([{ name, rows: [cols.map((c) => c.label), ...rows.map((r) => cols.map((c) => c.get(r)))], widths: cols.map((c) => (c.key === 'body' ? 80 : c.key === 'id' ? 38 : 24)) }]);
}

export function exportJson(rows: unknown[], table: string): Blob {
  return new Blob([JSON.stringify({ app: 'heimat-und-werte-assistent', table, exportedAt: new Date().toISOString(), items: rows }, null, 2)], { type: 'application/json' });
}

const MAP: Record<ImportTable, Record<string, string[]>> = {
  contacts: { name: ['name', 'vorname name', 'kontakt'], email: ['e-mail', 'email', 'mail', 'e-mail-adresse'], group: ['gruppe', 'group', 'liste'], notes: ['bemerkung', 'notiz', 'notes'], id: ['id'] },
  articles: { title: ['titel', 'title'], body: ['text', 'body', 'inhalt'], url: ['adresse', 'url', 'link'], publishedAt: ['datum', 'date'], tags: ['schlagwörter', 'tags'], id: ['id'] },
  media: { title: ['titel', 'title'], url: ['adresse', 'url', 'link'], source: ['quelle', 'source', 'medium'], publishedAt: ['datum', 'date'], redaktionEmail: ['redaktion e-mail', 'redaktion'], id: ['id'] },
};
const REQUIRED: Record<ImportTable, string[]> = { contacts: ['name', 'email'], articles: ['title', 'body'], media: ['title', 'url'] };

export interface ImportPreview {
  table: ImportTable;
  valid: BaseRecord[];
  errors: string[];
  duplicates: number;
  fileName: string;
}

/** Liest eine Datei und prüft sie, ohne etwas zu speichern. */
export async function previewImport(file: File, table: ImportTable): Promise<ImportPreview> {
  const name = file.name.toLowerCase();
  let objs: Record<string, unknown>[] = [];
  const errors: string[] = [];
  if (name.endsWith('.json')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error('Die JSON-Datei ist fehlerhaft und kann nicht gelesen werden.');
    }
    const p = parsed as Record<string, unknown>;
    objs = (Array.isArray(parsed) ? parsed : Array.isArray(p.items) ? p.items : Array.isArray(p[table]) ? p[table] : []) as Record<string, unknown>[];
    if (!objs.length) throw new Error(`In der JSON-Datei wurden keine Einträge für «${table}» gefunden.`);
  } else if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.xlsx')) {
    const rows = name.endsWith('.xlsx') ? await readXlsx(await file.arrayBuffer()) : parseCsv(await file.text());
    const { items, missing } = rowsToObjects(rows, MAP[table]);
    const missReq = missing.filter((m) => REQUIRED[table].includes(m));
    if (missReq.length) throw new Error(`Pflichtspalten fehlen: ${missReq.join(', ')}. Erwartet z. B.: ${REQUIRED[table].map((k) => MAP[table][k][0]).join(', ')}.`);
    objs = items;
  } else {
    throw new Error('Nicht unterstütztes Dateiformat. Erlaubt sind JSON, CSV und XLSX.');
  }

  const existing = await db.all<BaseRecord & Record<string, unknown>>(table);
  const keyOf = (r: Record<string, unknown>) =>
    table === 'contacts' ? String(r.email ?? '').trim().toLowerCase() : table === 'media' ? normalizeUrl(String(r.url ?? '')) : String(r.title ?? '').trim().toLowerCase();
  const seen = new Set(existing.filter((r) => !r.deletedAt && !r.purgedAt).map(keyOf));
  const ids = new Set(existing.map((r) => r.id));
  const valid: BaseRecord[] = [];
  let duplicates = 0;
  objs.forEach((o, i) => {
    const line = `Zeile ${i + 2}`;
    const rec = normalize(table, o);
    const err = REQUIRED[table].find((k) => !String((rec as unknown as Record<string, unknown>)[k] ?? '').trim());
    if (err) return void errors.push(`${line}: «${err}» fehlt.`);
    if (table === 'contacts' && !isEmail((rec as Contact).email)) return void errors.push(`${line}: ungültige E-Mail «${(rec as Contact).email}».`);
    if (table === 'media' && !/^https?:\/\//i.test((rec as MediaItem).url)) return void errors.push(`${line}: ungültige Adresse.`);
    const k = keyOf(rec as unknown as Record<string, unknown>);
    if (seen.has(k) || ids.has(rec.id)) return void duplicates++;
    seen.add(k);
    valid.push(rec);
  });
  return { table, valid, errors, duplicates, fileName: file.name };
}

function normalize(table: ImportTable, o: Record<string, unknown>): BaseRecord {
  const s = (k: string) => (o[k] === undefined || o[k] === null ? '' : String(o[k])).trim();
  const id = isUuid(o.id) ? String(o.id) : undefined;
  const date = (k: string) => (s(k) ? parseDate(s(k)) : null);
  if (table === 'contacts') return stamp<Partial<Contact>>({ id, name: s('name'), email: s('email').toLowerCase(), group: s('group') || 'Allgemein', notes: s('notes'), active: true });
  if (table === 'articles')
    return stamp<Partial<Article>>({ id, title: s('title'), body: s('body'), url: s('url') || undefined, publishedAt: date('publishedAt'), tags: Array.isArray(o.tags) ? (o.tags as string[]) : s('tags').split(/[,;]/).map((t) => t.trim()).filter(Boolean) });
  return stamp<Partial<MediaItem>>({ id, title: s('title'), url: s('url'), source: s('source') || new URL(s('url') || 'https://unbekannt').hostname.replace(/^www\./, ''), publishedAt: date('publishedAt'), origin: 'import', state: { leserbrief: 'offen', kommentar: 'offen' }, redaktionEmail: s('redaktionEmail') || undefined });
}

export async function commitImport(p: ImportPreview) {
  if (!can('import')) throw new Error('Für den Import fehlt Ihnen die Berechtigung.');
  if (!p.valid.length) return 0;
  await createRestorePoint(`Vor Import «${p.fileName}»`);
  await db.bulkPut(p.table, p.valid);
  for (const r of p.valid) await log(p.table, r as never, 'importiert', undefined, undefined, p.fileName);
  return p.valid.length;
}
