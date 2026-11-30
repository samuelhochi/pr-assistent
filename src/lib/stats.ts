// Statistische Auswertung (reine Funktionen auf den Anwendungsdaten).
import { CHANNEL_LABEL, CHANNELS, MEDIA_STATE_LABEL, STATUS_LABEL, type Article, type ChangeEntry, type Channel, type Draft, type DraftStatus, type MediaItem, type MediaState, type User } from './types';
import { countChars } from './compose';

export interface StatsFilter {
  from: string | null; // ISO
  to: string | null; // ISO
  userId: string | null;
  channel: Channel | null;
  status: DraftStatus | null;
  source: string | null; // Medienquelle
}

export const emptyFilter: StatsFilter = { from: null, to: null, userId: null, channel: null, status: null, source: null };

export function periodFilter(days: number | null): Pick<StatsFilter, 'from' | 'to'> {
  if (!days) return { from: null, to: null };
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - days + 1);
  return { from: from.toISOString(), to: null };
}

const inRange = (iso: string | null | undefined, f: StatsFilter) => !!iso && (!f.from || iso >= f.from) && (!f.to || iso <= f.to);

export function filterDrafts(drafts: Draft[], media: MediaItem[], f: StatsFilter): Draft[] {
  const mediaById = new Map(media.map((m) => [m.id, m]));
  return drafts.filter(
    (d) =>
      !d.deletedAt &&
      !d.purgedAt &&
      inRange(d.createdAt, f) &&
      (!f.userId || d.createdBy === f.userId || d.ownerId === f.userId) &&
      (!f.channel || d.channel === f.channel) &&
      (!f.status || d.status === f.status) &&
      (!f.source || (d.mediaId && mediaById.get(d.mediaId)?.source === f.source)),
  );
}

export interface Bucket {
  label: string;
  value: number;
  key?: string;
}

export function byChannel(drafts: Draft[]): Bucket[] {
  return CHANNELS.map((c) => ({ key: c, label: CHANNEL_LABEL[c], value: drafts.filter((d) => d.channel === c).length }));
}

export function byStatus(drafts: Draft[]): Bucket[] {
  return (Object.keys(STATUS_LABEL) as DraftStatus[]).map((s) => ({ key: s, label: STATUS_LABEL[s], value: drafts.filter((d) => d.status === s).length })).filter((b) => b.value > 0);
}

export function mediaDecisions(media: MediaItem[], f: StatsFilter, menu: 'leserbrief' | 'kommentar' | 'beide' = 'beide'): Bucket[] {
  const items = media.filter((m) => !m.deletedAt && !m.purgedAt && inRange(m.createdAt, f) && (!f.source || m.source === f.source));
  const states: MediaState[] = ['offen', 'nicht_relevant', 'erledigt'];
  return states.map((s) => ({
    key: s,
    label: MEDIA_STATE_LABEL[s],
    value: items.reduce((n, m) => n + (menu !== 'kommentar' && m.state.leserbrief === s ? 1 : 0) + (menu !== 'leserbrief' && m.state.kommentar === s ? 1 : 0), 0),
  }));
}

/** Zeitliche Entwicklung: Anzahl Entwürfe und Versände je Woche (oder Tag bei kurzen Zeiträumen). */
export function timeline(drafts: Draft[], f: StatsFilter): { labels: string[]; created: number[]; sent: number[] } {
  const dates = drafts.map((d) => d.createdAt).sort();
  const start = new Date(f.from ?? dates[0] ?? new Date().toISOString());
  const end = new Date(f.to ?? new Date().toISOString());
  const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
  const step = days <= 31 ? 1 : days <= 190 ? 7 : 30;
  const labels: string[] = [];
  const created: number[] = [];
  const sent: number[] = [];
  const cur = new Date(start);
  cur.setHours(0, 0, 0, 0);
  while (cur <= end && labels.length < 120) {
    const next = new Date(cur);
    next.setDate(next.getDate() + step);
    const a = cur.toISOString();
    const b = next.toISOString();
    labels.push(`${String(cur.getDate()).padStart(2, '0')}.${String(cur.getMonth() + 1).padStart(2, '0')}.`);
    created.push(drafts.filter((d) => d.createdAt >= a && d.createdAt < b).length);
    sent.push(drafts.filter((d) => d.sentAt && d.sentAt >= a && d.sentAt < b).length);
    cur.setTime(next.getTime());
  }
  return { labels, created, sent };
}

export function byUser(drafts: Draft[], users: User[]): Bucket[] {
  return users
    .filter((u) => !u.deletedAt && !u.purgedAt)
    .map((u) => ({ key: u.id, label: u.name, value: drafts.filter((d) => (d.ownerId ?? d.createdBy) === u.id).length }))
    .sort((a, b) => b.value - a.value);
}

export function articleUsage(drafts: Draft[], articles: Article[]): Bucket[] {
  return articles
    .filter((a) => !a.deletedAt && !a.purgedAt)
    .map((a) => ({ key: a.id, label: a.title, value: drafts.filter((d) => d.articleIds.includes(a.id)).length }))
    .sort((a, b) => b.value - a.value);
}

export function bySource(media: MediaItem[], f: StatsFilter): Bucket[] {
  const m = new Map<string, number>();
  media.filter((x) => !x.deletedAt && !x.purgedAt && inRange(x.createdAt, f)).forEach((x) => m.set(x.source || 'Unbekannt', (m.get(x.source || 'Unbekannt') ?? 0) + 1));
  return [...m.entries()].map(([label, value]) => ({ label, value, key: label })).sort((a, b) => b.value - a.value);
}

/** Durchschnittliche Ausnutzung des Zeichenlimits je Bereich (in Prozent). */
export function limitUsage(drafts: Draft[]): Bucket[] {
  return CHANNELS.map((c) => {
    const ds = drafts.filter((d) => d.channel === c && d.limit > 0);
    const avg = ds.length ? Math.round((ds.reduce((s, d) => s + Math.min(1, countChars(d) / d.limit), 0) / ds.length) * 100) : 0;
    return { key: c, label: CHANNEL_LABEL[c], value: avg };
  });
}

export function kpis(drafts: Draft[], media: MediaItem[], f: StatsFilter) {
  const sent = drafts.filter((d) => d.status === 'gesendet' || d.status === 'veroeffentlicht' || d.status === 'erledigt').length;
  const md = mediaDecisions(media, f);
  const total = md.reduce((s, b) => s + b.value, 0);
  const handled = md.filter((b) => b.key !== 'offen').reduce((s, b) => s + b.value, 0);
  return {
    drafts: drafts.length,
    sent,
    open: drafts.filter((d) => d.status === 'entwurf' || d.status === 'bereit').length,
    mediaHandledPct: total ? Math.round((handled / total) * 100) : 0,
    mediaOpen: md.find((b) => b.key === 'offen')?.value ?? 0,
  };
}

export function activityByDay(log: ChangeEntry[], days = 30): Bucket[] {
  const out: Bucket[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const n = new Date(d);
    n.setDate(n.getDate() + 1);
    const a = d.toISOString();
    const b = n.toISOString();
    out.push({ label: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`, value: log.filter((e) => e.at >= a && e.at < b).length });
  }
  return out;
}
