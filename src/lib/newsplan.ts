// News-E-Mail-Planer: reine Hilfsfunktionen (ohne Datenbank), damit sie gut testbar sind.
import type { Contact, Draft, NewsPlan, PlanStatus } from './types';
import { PLAN_STATUS_LABEL } from './types';

export type Interval = 'woche' | '2wochen' | 'monat';
export const INTERVAL_LABEL: Record<Interval, string> = { woche: 'Jede Woche', '2wochen': 'Alle 2 Wochen', monat: 'Jeden Monat' };

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

/** Datum im Format JJJJ-MM-TT, verschoben um n Tage. */
export function addDays(date: string, n: number): string {
  const d = parse(date);
  d.setDate(d.getDate() + n);
  return iso(d);
}

/** Standardfrist für den Entwurf: 2 Tage vor dem Versand. */
export const defaultDue = (date: string) => addDays(date, -2);

/** Termine einer Serie ab «start» bis einschliesslich «until» (höchstens 104 Termine). */
export function seriesDates(start: string, interval: Interval, until: string): string[] {
  const out: string[] = [];
  const first = parse(start);
  const end = parse(until);
  for (let i = 0; i < 104; i++) {
    const d = new Date(first);
    if (interval === 'monat') {
      d.setMonth(first.getMonth() + i);
      // 31. Januar + 1 Monat → letzter Tag des Februars statt 3. März
      if (d.getDate() !== first.getDate()) d.setDate(0);
    } else d.setDate(first.getDate() + i * (interval === 'woche' ? 7 : 14));
    if (d > end) break;
    out.push(iso(d));
  }
  return out;
}

/** Offen = noch zu erledigen (nicht versendet, nicht abgesagt). */
export const isOpen = (p: Pick<NewsPlan, 'status'>) => p.status !== 'versendet' && p.status !== 'abgesagt';

export interface PlanAlert {
  kind: 'ueberfaellig' | 'entwurf_faellig' | 'ohne_entwurf';
  text: string;
}

/** Hinweise zu einem geplanten Versand, bezogen auf «today» (JJJJ-MM-TT). */
export function planAlerts(p: NewsPlan, today: string, draft?: Draft | null): PlanAlert[] {
  if (!isOpen(p) || p.status === 'verschoben') return [];
  const out: PlanAlert[] = [];
  if (p.date < today) out.push({ kind: 'ueberfaellig', text: 'Versanddatum verpasst' });
  else {
    const ready = p.status === 'bereit' || draft?.status === 'bereit';
    if (!ready && p.draftDue && p.draftDue < today) out.push({ kind: 'entwurf_faellig', text: 'Entwurfsfrist abgelaufen' });
    if (!p.draftId && p.date <= addDays(today, 3)) out.push({ kind: 'ohne_entwurf', text: 'Noch kein Entwurf' });
  }
  return out;
}

/** Änderungen, die sich aus dem verknüpften Entwurf ergeben (z. B. «versendet»). Null = nichts zu tun. */
export function statusFromDraft(p: NewsPlan, draft: Draft | null | undefined): Partial<NewsPlan> | null {
  if (!draft) return null;
  if (draft.status === 'gesendet' && p.status !== 'versendet') {
    return { status: 'versendet', sentAt: draft.sentAt ?? new Date().toISOString(), sentCount: draft.sentTo?.length ?? draft.recipientIds.length };
  }
  if (draft.status === 'bereit' && (p.status === 'idee' || p.status === 'geplant' || p.status === 'in_arbeit')) return { status: 'bereit' };
  return null;
}

/** Gehört ein Kontakt zu einer Zielgruppe? Ein Blattname («Medien») umfasst alle Gruppen dieses Blatts. */
export const inGroup = (c: Pick<Contact, 'group'>, g: string) => c.group === g || c.group.startsWith(`${g} – `);

/** Aktive Kontakte der gewählten Zielgruppen (ohne Doppel). */
export function recipientsFor(contacts: Contact[], groups: string[]): Contact[] {
  const seen = new Set<string>();
  return contacts.filter((c) => c.active && groups.some((g) => inGroup(c, g)) && !seen.has(c.email.toLowerCase()) && (seen.add(c.email.toLowerCase()), true));
}

/** Wählbare Zielgruppen: zuerst ganze Blätter («Politik (alle)»), dann die einzelnen Gruppen. */
export function groupOptions(contacts: Contact[]): { value: string; label: string }[] {
  const groups = [...new Set(contacts.filter((c) => c.active).map((c) => c.group))].sort((a, b) => a.localeCompare(b, 'de-CH'));
  const sheets = [...new Set(groups.map((g) => g.split(' – ')[0]))].filter((s) => groups.some((g) => g !== s && g.startsWith(`${s} – `)));
  return [...sheets.map((s) => ({ value: s, label: `${s} (alle)` })), ...groups.filter((g) => !sheets.includes(g)).map((g) => ({ value: g, label: g }))];
}

export const groupLabel = (g: string, contacts: Contact[]) => (contacts.some((c) => c.group.startsWith(`${g} – `)) ? `${g} (alle)` : g);

/** Kalenderdatei (.ics) mit den geplanten Versänden. */
export function plansToIcs(plans: NewsPlan[]): string {
  const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Grundrechtsinitiative//News-E-Mail-Planer//DE', 'CALSCALE:GREGORIAN'];
  for (const p of plans) {
    const d = p.date.replace(/-/g, '');
    const start = p.time ? `DTSTART;TZID=Europe/Zurich:${d}T${p.time.replace(':', '')}00` : `DTSTART;VALUE=DATE:${d}`;
    const desc = [`Status: ${PLAN_STATUS_LABEL[p.status]}`, p.owner && `Verantwortlich: ${p.owner}`, p.draftDue && `Entwurf bis: ${p.draftDue.split('-').reverse().join('.')}`, p.occasion && `Anlass: ${p.occasion}`, p.notes].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${p.id}@grundrechtsinitiative-newsplan`, `DTSTAMP:${stamp}`, start, `SUMMARY:${esc(`News-E-Mail: ${p.topic || 'Thema offen'}`)}`, `DESCRIPTION:${esc(desc)}`, `STATUS:${p.status === 'abgesagt' ? 'CANCELLED' : p.status === 'idee' ? 'TENTATIVE' : 'CONFIRMED'}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export const STATUS_ORDER: PlanStatus[] = ['idee', 'geplant', 'in_arbeit', 'bereit', 'versendet', 'verschoben', 'abgesagt'];
