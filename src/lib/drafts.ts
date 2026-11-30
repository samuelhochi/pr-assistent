// Fachlogik rund um Entwürfe und Medienartikel.
import * as db from './db';
import { getSetting, isLive, log, save, session, can } from './repo';
import { LIMITS, type Channel, type Draft, type MediaItem, type MediaState } from './types';
import { nowIso } from './util';

export interface Defaults {
  salutation: Record<Channel, string>;
  closing: Record<Channel, string>;
  sender: string;
  senderAddress: string;
  place: string;
  limits: Record<Channel, number>;
  topics: string[];
  linkedinDesign: string;
  emailSubjectPrefix: string;
}

export const DEFAULTS: Defaults = {
  salutation: { email: 'Liebe Freundinnen und Freunde', linkedin: '', leserbrief: 'Sehr geehrte Damen und Herren', kommentar: '' },
  closing: { email: 'Herzliche Grüsse', linkedin: '', leserbrief: 'Freundliche Grüsse', kommentar: '' },
  sender: '',
  senderAddress: '',
  place: '',
  limits: { email: LIMITS.email.def, linkedin: LIMITS.linkedin.def, leserbrief: LIMITS.leserbrief.def, kommentar: LIMITS.kommentar.def },
  topics: ['Vertragspaket Schweiz–EU', 'Bilaterale III', 'dynamische Rechtsübernahme'],
  linkedinDesign: 'Stil: ruhige, hochwertige Illustration im Bleistift- oder Tuschestil, schwarz-weiss mit einem roten Akzent (Schweizerkreuz-Rot).\nOhne Text, ohne Buchstaben, ohne Logos.\nFarben: Weiss, Schiefergrau, ein Rot-Akzent.\nFormat: 1200 × 627 Pixel (Querformat, 1.91:1).',
  emailSubjectPrefix: '',
};

export async function getDefaults(): Promise<Defaults> {
  const d = await getSetting<Partial<Defaults>>('defaults', {});
  return { ...DEFAULTS, ...d, salutation: { ...DEFAULTS.salutation, ...d.salutation }, closing: { ...DEFAULTS.closing, ...d.closing }, limits: { ...DEFAULTS.limits, ...d.limits } };
}

/** Legt einen neuen Entwurf an. Pro Medienartikel und Bereich gibt es höchstens einen Entwurf. */
export async function newDraft(channel: Channel, mediaId?: string | null): Promise<Draft> {
  if (mediaId) {
    const existing = (await db.all<Draft>('drafts')).find((d) => isLive(d) && d.channel === channel && d.mediaId === mediaId);
    if (existing) return existing;
  }
  const def = await getDefaults();
  const media = mediaId ? await db.get<MediaItem>('media', mediaId) : undefined;
  const title = media ? `${channel === 'leserbrief' ? 'Leserbrief' : 'Kommentar'}: ${media.title}` : '';
  return save<Draft>('drafts', {
    channel,
    title,
    body: '',
    salutation: def.salutation[channel],
    closing: def.closing[channel],
    sender: channel === 'email' || channel === 'leserbrief' ? def.sender : '',
    subject: channel === 'leserbrief' && media ? `Leserbrief zu «${media.title}»` : '',
    articleIds: [],
    mediaId: mediaId ?? null,
    recipientIds: [],
    recipientEmail: media?.redaktionEmail ?? '',
    limit: def.limits[channel],
    imageFileId: null,
    status: 'entwurf',
    mode: 'vorlage',
    ownerId: session.user?.id,
  });
}

/** Markiert einen Medienartikel im jeweiligen Menü (Leserbrief/Kommentar). */
export async function setMediaState(ids: string[], menu: 'leserbrief' | 'kommentar', state: MediaState, note?: string) {
  if (!can('edit')) throw new Error('Für diese Aktion fehlt Ihnen die Berechtigung.');
  for (const id of ids) {
    const m = await db.get<MediaItem>('media', id);
    if (!m) continue;
    await save<MediaItem>('media', { ...m, state: { ...m.state, [menu]: state } }, { note, undoLabel: `${note ?? state}: ${m.title}` });
  }
}

/** Nach erfolgreichem Versand: Status setzen, Empfänger merken, Medienartikel als erledigt markieren. */
export async function markDone(d: Draft, status: Draft['status'], sentTo: string[] = []) {
  const next = await save<Draft>('drafts', { ...d, status, sentAt: nowIso(), sentTo: [...new Set([...(d.sentTo ?? []), ...sentTo])] }, { action: status === 'veroeffentlicht' ? 'veröffentlicht' : status === 'gesendet' ? 'gesendet' : 'geändert', perm: 'send' });
  if (d.mediaId && (d.channel === 'leserbrief' || d.channel === 'kommentar')) await setMediaState([d.mediaId], d.channel, 'erledigt', `${d.channel === 'leserbrief' ? 'Leserbrief' : 'Kommentar'} erledigt`);
  return next;
}

export async function logSend(d: Draft, note: string) {
  await log('drafts', d as never, 'gesendet', undefined, undefined, note);
}
