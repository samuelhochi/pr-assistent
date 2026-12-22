// Validierung von Eingaben und importierten Datensätzen.
import { CHANNELS, LIMITS, type Article, type Channel, type Contact, type Draft, type MediaItem, type User } from './types';

export type Errors = Record<string, string>;

const EMAIL_RE = /^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[a-z]{2,}$/i;
export const isEmail = (s: string) => EMAIL_RE.test(s.trim());
const ISO_RE = /^\d{4}-\d{2}-\d{2}T/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown) => typeof s === 'string' && UUID_RE.test(s);

export function validateContact(c: Partial<Contact>): Errors {
  const e: Errors = {};
  if (!c.name?.trim()) e.name = 'Bitte einen Namen eingeben.';
  if (!c.email?.trim()) e.email = 'Bitte eine E-Mail-Adresse eingeben.';
  else if (!isEmail(c.email)) e.email = 'Diese E-Mail-Adresse ist ungültig.';
  return e;
}

export function validateArticle(a: Partial<Article>): Errors {
  const e: Errors = {};
  if (!a.title?.trim()) e.title = 'Bitte einen Titel eingeben.';
  if (!a.body?.trim()) e.body = 'Bitte den Artikeltext einfügen.';
  else if (a.body.trim().length < 50) e.body = 'Der Artikeltext ist sehr kurz (mindestens 50 Zeichen).';
  if (a.url && !/^https?:\/\//i.test(a.url)) e.url = 'Die Adresse muss mit http:// oder https:// beginnen.';
  return e;
}

export function validateMedia(m: Partial<MediaItem>): Errors {
  const e: Errors = {};
  if (!m.title?.trim()) e.title = 'Bitte einen Titel eingeben.';
  if (!m.url?.trim() || !/^https?:\/\//i.test(m.url)) e.url = 'Bitte eine gültige Adresse (https://…) eingeben.';
  if (m.redaktionEmail && !isEmail(m.redaktionEmail)) e.redaktionEmail = 'Diese E-Mail-Adresse ist ungültig.';
  return e;
}

export function validateUser(u: Partial<User>): Errors {
  const e: Errors = {};
  if (!u.name?.trim()) e.name = 'Bitte einen Namen eingeben.';
  if (u.email && !isEmail(u.email)) e.email = 'Diese E-Mail-Adresse ist ungültig.';
  return e;
}

export function validateLimit(channel: Channel, n: number): boolean {
  const l = LIMITS[channel];
  return Number.isInteger(n) && n >= l.min && n <= l.max && n % 100 === 0;
}

export function validateDraft(d: Partial<Draft>): Errors {
  const e: Errors = {};
  if (!d.channel || !CHANNELS.includes(d.channel)) e.channel = 'Unbekannter Bereich.';
  if (!d.body?.trim()) e.body = 'Der Text ist leer.';
  if (d.channel && d.limit !== undefined && !validateLimit(d.channel, d.limit)) e.limit = 'Ungültiges Zeichenlimit.';
  if (d.recipientEmail && !isEmail(d.recipientEmail)) e.recipientEmail = 'Diese E-Mail-Adresse ist ungültig.';
  return e;
}

/** Prüft einen importierten Datensatz grob auf Struktur. Gibt eine Fehlermeldung oder null zurück. */
export function checkRecord(store: string, r: unknown): string | null {
  if (!r || typeof r !== 'object') return 'kein Objekt';
  const o = r as Record<string, unknown>;
  if (!isUuid(o.id)) return 'fehlende oder ungültige ID (UUID)';
  if (store === 'changelog') return typeof o.at === 'string' ? null : 'Zeitstempel fehlt';
  if (typeof o.createdAt !== 'string' || !ISO_RE.test(o.createdAt)) return 'Erstellungsdatum fehlt';
  if (typeof o.updatedAt !== 'string' || !ISO_RE.test(o.updatedAt)) return 'Änderungsdatum fehlt';
  if (o.purgedAt) return null; // Grabstein
  switch (store) {
    case 'users':
      return typeof o.name === 'string' && ['admin', 'redaktion', 'lesen'].includes(o.role as string) ? null : 'Name oder Rolle fehlt';
    case 'articles':
      return typeof o.title === 'string' && typeof o.body === 'string' ? null : 'Titel oder Text fehlt';
    case 'contacts':
      return typeof o.name === 'string' && typeof o.email === 'string' ? null : 'Name oder E-Mail fehlt';
    case 'media':
      return typeof o.url === 'string' && typeof o.title === 'string' && o.state && typeof o.state === 'object' ? null : 'Adresse, Titel oder Status fehlt';
    case 'drafts':
      return CHANNELS.includes(o.channel as Channel) && typeof o.body === 'string' ? null : 'Bereich oder Text fehlt';
    case 'files':
      return typeof o.name === 'string' && typeof o.type === 'string' ? null : 'Dateiname fehlt';
    case 'documents':
      return typeof o.key === 'string' && typeof o.body === 'string' ? null : 'Schlüssel oder Text fehlt';
    case 'faqs':
      return typeof o.question === 'string' && typeof o.answer === 'string' ? null : 'Frage oder Antwort fehlt';
    case 'mediaRequests':
      return typeof o.medium === 'string' && typeof o.status === 'string' ? null : 'Medium oder Status fehlt';
    case 'events':
      return typeof o.name === 'string' && typeof o.date === 'string' ? null : 'Name oder Datum fehlt';
    case 'partners':
      return typeof o.organisation === 'string' ? null : 'Organisation fehlt';
    case 'newsPlans':
      return typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) && typeof o.status === 'string' ? null : 'Datum oder Status fehlt';
    case 'socialAccounts':
      return typeof o.platform === 'string' && typeof o.name === 'string' && sealedOk(o.password) && sealedOk(o.recovery) ? null : 'Plattform, Name oder verschlüsselte Felder ungültig';
    case 'vaultMembers':
      return typeof o.name === 'string' && !!o.pub && typeof o.pub === 'object' && !!o.keys && typeof o.keys === 'object' ? null : 'Tresor-Mitglied ungültig';
    case 'ideas':
      return typeof o.title === 'string' && typeof o.rating === 'string' ? null : 'Titel oder Bewertung fehlt';
    case 'gv':
      return typeof o.name === 'string' && typeof o.email === 'string' && Array.isArray(o.gemeinden) ? null : 'Name, E-Mail oder Gemeinden fehlen';
    case 'signatures':
      return Number.isInteger(o.bfs) && [o.gesammelt, o.eingereicht, o.beglaubigt].every((n) => Number.isInteger(n) && (n as number) >= 0) ? null : 'Gemeinde oder Anzahl ungültig';
    case 'sigReports':
      return typeof o.messageId === 'string' && typeof o.status === 'string' ? null : 'Meldung ungültig';
    case 'portalSettings':
      return typeof o.goal === 'number' ? null : 'Ziel fehlt';
    default:
      return null;
  }
}

/** Verschlüsseltes Feld: leer oder {kid, iv, ct} – Klartext wird nie akzeptiert. */
function sealedOk(v: unknown) {
  if (v === null || v === undefined) return true;
  const s = v as Record<string, unknown>;
  return typeof v === 'object' && typeof s.kid === 'string' && typeof s.iv === 'string' && typeof s.ct === 'string';
}
