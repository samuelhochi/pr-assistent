import * as db from './db';
import { purge } from './repo';
import type { MediaItem } from './types';

const KEY = 'hwa.mediensuche.zurueckgesetzt.2026-12-16';

/**
 * Einmalig je Computer: alle bisherigen Suchergebnisse der Mediensuche (Herkunft Bing/Google) endgültig löschen,
 * damit nur noch Treffer der «Suche in der Schweiz» erscheinen. Manuell erfasste und importierte Artikel bleiben.
 * Vorher wird ein Wiederherstellungspunkt angelegt; Grabsteine verhindern, dass die Synchronisation sie zurückbringt.
 */
export async function resetMediaSearchOnce(): Promise<number> {
  try {
    if (localStorage.getItem(KEY)) return 0;
  } catch {
    return 0;
  }
  const all = await db.all<MediaItem>('media');
  const ids = all.filter((m) => !m.purgedAt && (m.origin === 'bing' || m.origin === 'google')).map((m) => m.id);
  if (ids.length) await purge('media', ids);
  try {
    localStorage.setItem(KEY, new Date().toISOString());
  } catch {
    /* ohne Speicher: beim nächsten Start erneut, ohne Schaden */
  }
  return ids.length;
}
