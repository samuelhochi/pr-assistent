// Medienanfragen: automatische Erfassung aus dem verbundenen E-Mail-Konto (über den lokalen Helfer).
import * as db from './db';
import * as helper from './helper';
import { can, getSetting, log, setSetting, stamp } from './repo';
import type { MediaRequest } from './types';
import { nowIso } from './util';

/** Medium aus der Absenderadresse ableiten (z. B. redaktion@nzz.ch → nzz.ch). */
export function mediumFromEmail(addr: string): string {
  const d = addr.split('@')[1]?.toLowerCase() ?? '';
  if (!d || /^(gmail|gmx|bluewin|hotmail|outlook|yahoo|icloud|proton|protonmail)\./.test(d)) return '';
  return d.replace(/^(mail|news|redaktion|presse)\./, '');
}

export function fromInbox(i: helper.InboxRequest): MediaRequest {
  return stamp<MediaRequest>({
    medium: mediumFromEmail(i.fromEmail),
    journalist: i.fromName || i.fromEmail,
    email: i.fromEmail,
    phone: (i.snippet.match(/(?:\+41|0)\s?\d{2}\s?\d{3}\s?\d{2}\s?\d{2}/) ?? [''])[0],
    subject: i.subject,
    message: i.snippet,
    receivedAt: i.receivedAt,
    deadline: null,
    status: 'neu',
    assigneeId: null,
    notes: i.keywords.length ? `Erkannt an: ${i.keywords.join(', ')}` : '',
    origin: 'email',
    messageId: i.messageId,
  } as MediaRequest);
}

/** Holt neue Medienanfragen aus dem Postfach. Bereits erfasste Nachrichten (Message-ID) werden übersprungen. */
export async function importFromInbox(days = 30): Promise<{ added: number; checked: number }> {
  if (!can('edit')) throw new Error('Für diese Aktion fehlt Ihnen die Berechtigung.');
  const res = await helper.mediaRequestsFromInbox(days);
  const known = new Set((await db.all<MediaRequest>('mediaRequests')).map((r) => r.messageId).filter(Boolean));
  const fresh = res.items.filter((i) => !known.has(i.messageId)).map(fromInbox);
  if (fresh.length) {
    await db.bulkPut('mediaRequests', fresh);
    for (const r of fresh) await log('mediaRequests', r as never, 'erstellt', undefined, undefined, 'Automatisch aus E-Mail erfasst');
  }
  await setSetting('requestsCheckedAt', nowIso());
  return { added: fresh.length, checked: res.items.length };
}

/** Stiller Abruf im Hintergrund (höchstens alle 15 Minuten, nur wenn E-Mail verbunden). */
export async function autoImport(): Promise<number> {
  const last = await getSetting<string | null>('requestsCheckedAt', null);
  if (last && Date.now() - new Date(last).getTime() < 15 * 60 * 1000) return 0;
  try {
    const st = await helper.status();
    if (!st.mail) return 0;
    return (await importFromInbox(14)).added;
  } catch {
    return 0;
  }
}

export const isOverdue = (r: MediaRequest) => !!r.deadline && (r.status === 'neu' || r.status === 'in_bearbeitung') && r.deadline < nowIso();
