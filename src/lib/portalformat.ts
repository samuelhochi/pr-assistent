// Gemeinsames Format der Unterschriften-Meldungen (Melde-Seite → E-Mail → Unterschriften-Portal).
// Bewusst ohne Abhängigkeiten, damit die öffentliche Melde-Seite klein bleibt.
import type { ReportData } from './types';

export const REPORT_TO = 'medien@grundrechtsinitiative.ch';
export const REPORT_SUBJECT = 'Unterschriften-Meldung';
export const REPORT_BEGIN = '----- BEGINN MELDUNG (bitte nicht verändern) -----';
export const REPORT_END = '----- ENDE MELDUNG -----';
export const DEFAULT_REPORT_URL = 'https://samuelhochi.github.io/pr-assistent/melden.html';

/** Inhalt der Meldung, wie er in der E-Mail steht (mit Zugangscode). */
export interface ReportEnvelope extends ReportData {
  v: 1;
  code: string;
}

export interface Gemeinde {
  /** BFS-Gemeindenummer */
  b: number;
  /** Name */
  n: string;
  /** Kanton (Kürzel) */
  k: string;
}

// ---------------------------------------------------------------- Zugangscode
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ohne verwechselbare Zeichen (0/O, 1/I)

/** Neuer Zugangscode im Format XXXX-XXXX (32^8 ≈ 1,1 Billionen Möglichkeiten). */
export function newCode(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  const s = [...b].map((x) => CODE_ALPHABET[x % 32]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Code vereinheitlichen: Grossbuchstaben, ohne Leer- und Trennzeichen. */
export function normalizeCode(c: string): string {
  return (c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

export function newSalt(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return hex(b.buffer);
}

/** SHA-256 über Salz und Code (der Code selbst wird nie gespeichert). */
export async function hashCode(code: string, salt: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${normalizeCode(code)}`)));
}

// ---------------------------------------------------------------- Meldung als E-Mail-Text
function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function b64decode(s: string): string {
  const bin = atob(s);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const num = (n: number) => n.toLocaleString('de-CH');

/** Text der E-Mail: lesbare Übersicht und darunter die Meldung in maschinenlesbarer Form (Base64, robust gegen Zeilenumbrüche). */
export function encodeReport(r: ReportEnvelope, names: Map<number, Gemeinde>): string {
  const lines = [
    `Unterschriften-Meldung von ${r.name} (${r.email})`,
    `Stand: ${new Date(r.at).toLocaleString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
    '',
    'Gemeinde: gesammelt / eingereicht / beglaubigt',
    ...r.gemeinden.map((g) => {
      const gm = names.get(g.b);
      return `- ${gm ? `${gm.n} (${gm.k})` : `BFS ${g.b}`}: ${num(g.g)} / ${num(g.e)} / ${num(g.bg)}`;
    }),
  ];
  if (r.note) lines.push('', `Bemerkung: ${r.note}`);
  const data = b64encode(JSON.stringify(r)).match(/.{1,64}/g) ?? [];
  return [...lines, '', REPORT_BEGIN, ...data, REPORT_END, ''].join('\n');
}

const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 10_000_000 ? v : null);
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Meldung aus einem E-Mail-Text lesen; null, wenn keine (gültige) Meldung enthalten ist. */
export function decodeReport(text: string): ReportEnvelope | null {
  const i = text.indexOf(REPORT_BEGIN);
  const j = text.indexOf(REPORT_END, i + 1);
  if (i < 0 || j < 0) return null;
  // Zitatzeichen («> ») und Zeilenumbrüche von E-Mail-Programmen entfernen
  const raw = text.slice(i + REPORT_BEGIN.length, j).replace(/^[ \t>]+/gm, '').replace(/[^A-Za-z0-9+/=]/g, '');
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(b64decode(raw));
  } catch {
    return null;
  }
  if (!o || o.v !== 1 || !Array.isArray(o.gemeinden)) return null;
  const gemeinden: ReportData['gemeinden'] = [];
  for (const g of o.gemeinden as Record<string, unknown>[]) {
    const b = int(g?.b);
    const vals = [int(g?.g), int(g?.e), int(g?.bg)];
    if (b === null || vals.some((x) => x === null)) return null;
    if (!gemeinden.some((x) => x.b === b)) gemeinden.push({ b, g: vals[0]!, e: vals[1]!, bg: vals[2]! });
  }
  const at = str(o.at, 40);
  if (!str(o.email) || !str(o.code, 20) || Number.isNaN(Date.parse(at))) return null;
  return {
    v: 1,
    email: str(o.email).toLowerCase(),
    code: str(o.code, 20),
    name: str(o.name, 120),
    phone: str(o.phone, 40),
    street: str(o.street, 120),
    zip: str(o.zip, 10),
    city: str(o.city, 80),
    note: str(o.note, 1000),
    at: new Date(at).toISOString(),
    gemeinden,
  };
}

/** Gemeindeverzeichnis (BFS, Stand 2026) – für Auswahl und Anzeige. */
export async function loadGemeinden(base = ''): Promise<Gemeinde[]> {
  const r = await fetch(`${base}data/gemeinden-2026.json`);
  if (!r.ok) throw new Error('Das Gemeindeverzeichnis konnte nicht geladen werden.');
  return (await r.json()).gemeinden as Gemeinde[];
}

/** Suche in Gemeinden: Name (ohne Akzente), Kanton oder BFS-Nummer. */
export function matchGemeinde(g: Gemeinde, q: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const t = fold(q.trim());
  if (!t) return true;
  return fold(g.n).includes(t) || g.k.toLowerCase() === t || String(g.b) === t;
}
