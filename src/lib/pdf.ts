// PDF-Erzeugung mit pdf-lib: Leserbrief als Brief, Entwürfe, Statistik.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { segments } from './compose';
import { fmtDate, fmtDateTime } from './util';

const A4: [number, number] = [595.28, 841.89];
const M = 62; // Rand in pt (ca. 22 mm)
const BLUE = rgb(0.016, 0.361, 0.706);
const INK = rgb(0.118, 0.161, 0.231);
const MUTED = rgb(0.4, 0.45, 0.52);

/** Standardschriften kennen nur WinAnsi: nicht darstellbare Zeichen ersetzen. */
function ansi(s: string): string {
  return s
    .replace(/[‘’‚]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/ /g, ' ')
    .replace(/[^\x09\x0a\x0d\x20-\x7e -ÿ«»€]/g, '');
}

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  reg: PDFFont;
  bold: PDFFont;
}

function newPage(c: Ctx) {
  c.page = c.doc.addPage(A4);
  c.y = A4[1] - M;
}

function ensure(c: Ctx, h: number) {
  if (c.y - h < M) newPage(c);
}

/** Setzt Fliesstext mit fett/blau-Markierungen, mit Zeilenumbruch. */
function richText(c: Ctx, text: string, size = 11, lineH = 15.5) {
  const maxW = A4[0] - 2 * M;
  for (const para of text.split(/\n{2,}/)) {
    const words: { w: string; bold: boolean; blue: boolean; br?: boolean }[] = [];
    for (const seg of segments(para)) {
      seg.text.split(/(\n)/).forEach((part) => {
        if (part === '\n') words.push({ w: '', bold: false, blue: false, br: true });
        else part.split(/ +/).filter(Boolean).forEach((w) => words.push({ w: ansi(w), bold: seg.bold, blue: seg.blue }));
      });
    }
    let line: typeof words = [];
    let lineW = 0;
    const flush = () => {
      ensure(c, lineH);
      let x = M;
      for (const t of line) {
        const f = t.bold ? c.bold : c.reg;
        c.page.drawText(t.w, { x, y: c.y - size, size, font: f, color: t.blue ? BLUE : INK });
        x += f.widthOfTextAtSize(t.w + ' ', size);
      }
      c.y -= lineH;
      line = [];
      lineW = 0;
    };
    for (const t of words) {
      if (t.br) {
        flush();
        continue;
      }
      const f = t.bold ? c.bold : c.reg;
      const w = f.widthOfTextAtSize(t.w + ' ', size);
      if (lineW + w > maxW && line.length) flush();
      line.push(t);
      lineW += w;
    }
    if (line.length) flush();
    c.y -= lineH * 0.6;
  }
}

function plain(c: Ctx, s: string, size = 11, opts: { bold?: boolean; color?: ReturnType<typeof rgb>; x?: number } = {}) {
  ensure(c, size + 6);
  c.page.drawText(ansi(s), { x: opts.x ?? M, y: c.y - size, size, font: opts.bold ? c.bold : c.reg, color: opts.color ?? INK });
  c.y -= size + 6;
}

async function start(): Promise<Ctx> {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const c: Ctx = { doc, page: doc.addPage(A4), y: A4[1] - M, reg, bold };
  doc.setCreator('Grundrechtsinitiative · Medien- und PR-Assistent');
  doc.setProducer('Grundrechtsinitiative · Medien- und PR-Assistent');
  return c;
}

const finish = async (c: Ctx) => new Blob([new Uint8Array(await c.doc.save())], { type: 'application/pdf' });

export interface LetterInput {
  senderBlock: string;
  recipientBlock: string;
  place: string;
  subject: string;
  salutation: string;
  body: string;
  closing: string;
  sender: string;
}

/** Leserbrief als PDF-Brief (A4, Absender, Empfänger, Ort/Datum, Betreff). */
export async function letterPdf(l: LetterInput): Promise<Blob> {
  const c = await start();
  c.doc.setTitle(ansi(l.subject));
  l.senderBlock.split('\n').forEach((s) => plain(c, s, 9, { color: MUTED }));
  c.y -= 30;
  l.recipientBlock.split('\n').forEach((s) => plain(c, s, 11));
  c.y -= 24;
  plain(c, `${l.place ? `${l.place}, ` : ''}${fmtDate(new Date().toISOString())}`, 11);
  c.y -= 14;
  plain(c, l.subject, 12, { bold: true });
  c.y -= 10;
  richText(c, l.salutation);
  richText(c, l.body);
  richText(c, l.closing);
  c.y -= 18;
  richText(c, l.sender);
  return finish(c);
}

/** Mehrere Entwürfe als PDF-Liste. */
export async function draftsPdf(items: { title: string; meta: string; text: string }[], heading: string): Promise<Blob> {
  const c = await start();
  c.doc.setTitle(ansi(heading));
  plain(c, heading, 16, { bold: true });
  plain(c, `Erstellt am ${fmtDateTime(new Date().toISOString())}`, 9, { color: MUTED });
  c.y -= 8;
  for (const it of items) {
    ensure(c, 60);
    plain(c, it.title, 12, { bold: true });
    plain(c, it.meta, 9, { color: MUTED });
    richText(c, it.text, 10.5, 14.5);
    c.page.drawLine({ start: { x: M, y: c.y + 4 }, end: { x: A4[0] - M, y: c.y + 4 }, thickness: 0.5, color: rgb(0.82, 0.84, 0.86) });
    c.y -= 10;
  }
  return finish(c);
}

export interface StatsPdfInput {
  title: string;
  filters: string;
  kpis: { label: string; value: string }[];
  charts: { title: string; data: { label: string; value: number }[] }[];
  tables: { title: string; head: string[]; rows: (string | number)[][] }[];
}

/** Statistik als PDF mit Kennzahlen, Balkendiagrammen und Tabellen. */
export async function statsPdf(s: StatsPdfInput): Promise<Blob> {
  const c = await start();
  c.doc.setTitle(ansi(s.title));
  plain(c, s.title, 18, { bold: true });
  plain(c, `Stand ${fmtDateTime(new Date().toISOString())} · ${s.filters}`, 9, { color: MUTED });
  c.y -= 6;
  // Kennzahlen in Kacheln
  const w = (A4[0] - 2 * M - 3 * 10) / 4;
  s.kpis.forEach((k, i) => {
    if (i % 4 === 0) ensure(c, 58);
    const x = M + (i % 4) * (w + 10);
    c.page.drawRectangle({ x, y: c.y - 50, width: w, height: 50, borderColor: rgb(0.82, 0.84, 0.86), borderWidth: 0.8 });
    c.page.drawText(ansi(k.value), { x: x + 8, y: c.y - 26, size: 16, font: c.bold, color: INK });
    c.page.drawText(ansi(k.label).slice(0, 34), { x: x + 8, y: c.y - 42, size: 8, font: c.reg, color: MUTED });
    if (i % 4 === 3 || i === s.kpis.length - 1) c.y -= 60;
  });
  for (const ch of s.charts) {
    const max = Math.max(1, ...ch.data.map((d) => d.value));
    ensure(c, 30 + ch.data.length * 18);
    c.y -= 6;
    plain(c, ch.title, 12, { bold: true });
    const labelW = 150;
    const barMax = A4[0] - 2 * M - labelW - 40;
    for (const d of ch.data) {
      ensure(c, 18);
      c.page.drawText(ansi(d.label).slice(0, 32), { x: M, y: c.y - 10, size: 9, font: c.reg, color: INK });
      const bw = (d.value / max) * barMax;
      c.page.drawRectangle({ x: M + labelW, y: c.y - 12, width: Math.max(bw, 0.5), height: 10, color: rgb(0.2, 0.255, 0.333) });
      c.page.drawText(String(d.value), { x: M + labelW + bw + 4, y: c.y - 10, size: 9, font: c.reg, color: MUTED });
      c.y -= 16;
    }
  }
  for (const t of s.tables) {
    ensure(c, 40);
    c.y -= 8;
    plain(c, t.title, 12, { bold: true });
    const colW = (A4[0] - 2 * M) / t.head.length;
    const row = (cells: (string | number)[], bold: boolean) => {
      ensure(c, 15);
      cells.forEach((v, i) => c.page.drawText(ansi(String(v)).slice(0, Math.floor(colW / 5)), { x: M + i * colW, y: c.y - 10, size: 9, font: bold ? c.bold : c.reg, color: INK }));
      c.y -= 14;
    };
    row(t.head, true);
    t.rows.forEach((r) => row(r, false));
  }
  return finish(c);
}
