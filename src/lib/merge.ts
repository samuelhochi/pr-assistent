// Drei-Wege-Zusammenführung für die Synchronisation zwischen Computern (reine Logik, ohne Datenbank).
import type { BaseRecord, ChangeEntry, SyncStore } from './types';
import { normalizeUrl, recordHash } from './util';

export type Rec = BaseRecord & Record<string, unknown>;

export interface MergeDecision {
  store: SyncStore;
  action: 'add' | 'update' | 'keep' | 'conflict' | 'duplicate-skip' | 'duplicate-conflict';
  local: Rec | null;
  remote: Rec;
}

export interface MergeResult {
  decisions: MergeDecision[];
  toWrite: Partial<Record<SyncStore, Rec[]>>;
  conflicts: MergeDecision[];
  newChangelog: ChangeEntry[];
  stats: { added: number; updated: number; unchanged: number; conflicts: number; duplicates: number };
  /** Neue Synchronisationsbasis (Hash je Datensatz) für dieses Partnergerät. */
  base: Record<string, string>;
}

/** Fachlicher Schlüssel zur Erkennung von Duplikaten mit unterschiedlicher ID. */
export function naturalKey(store: SyncStore, r: Rec): string | null {
  if (r.purgedAt) return null;
  switch (store) {
    case 'contacts':
      return typeof r.email === 'string' ? `c:${r.email.trim().toLowerCase()}` : null;
    case 'media':
      return typeof r.url === 'string' ? `m:${normalizeUrl(r.url)}` : null;
    case 'articles':
      return typeof r.title === 'string' ? `a:${r.title.trim().toLowerCase()}` : null;
    case 'documents':
      return typeof r.key === 'string' ? `d:${r.key}` : null;
    case 'mediaRequests':
      return typeof r.messageId === 'string' && r.messageId ? `r:${r.messageId}` : null;
    case 'partners':
      return typeof r.organisation === 'string' ? `p:${r.organisation.trim().toLowerCase()}` : null;
    default:
      return null;
  }
}

/** Vergleichs-Hash ohne Felder, die nur die Herkunft beschreiben. */
export function contentHash(r: Rec): string {
  const { blob: _b, ...rest } = r as Rec & { blob?: unknown };
  void _b;
  return recordHash(rest);
}

function sameContent(a: Rec, b: Rec): boolean {
  const strip = (r: Rec) => {
    const { id: _i, createdAt: _c, updatedAt: _u, createdBy: _cb, updatedBy: _ub, blob: _b, ...rest } = r as Rec & { blob?: unknown };
    void _i, _c, _u, _cb, _ub, _b;
    return recordHash(rest);
  };
  return strip(a) === strip(b);
}

export function merge(
  local: Partial<Record<SyncStore, Rec[]>>,
  remote: Partial<Record<SyncStore, Rec[]>>,
  base: Record<string, string>,
  localLog: ChangeEntry[],
  remoteLog: ChangeEntry[],
  /** Weitere bekannte gemeinsame Stände, z. B. der zuletzt von hier exportierte Stand. */
  extraBases: Record<string, string>[] = [],
): MergeResult {
  const decisions: MergeDecision[] = [];
  const toWrite: Partial<Record<SyncStore, Rec[]>> = {};
  const stats = { added: 0, updated: 0, unchanged: 0, conflicts: 0, duplicates: 0 };
  const newBase: Record<string, string> = { ...base };
  const write = (s: SyncStore, r: Rec) => (toWrite[s] ??= []).push(r);

  for (const store of Object.keys(remote) as SyncStore[]) {
    const locals = new Map((local[store] ?? []).map((r) => [r.id, r]));
    const byKey = new Map<string, Rec>();
    for (const r of local[store] ?? []) {
      const k = naturalKey(store, r);
      if (k && !r.deletedAt) byKey.set(k, r);
    }
    for (const rem of remote[store] ?? []) {
      const key = `${store}:${rem.id}`;
      const loc = locals.get(rem.id) ?? null;
      const R = contentHash(rem);
      if (!loc) {
        const k = naturalKey(store, rem);
        const dup = k ? byKey.get(k) : undefined;
        if (dup && !rem.deletedAt) {
          if (sameContent(dup, rem)) {
            decisions.push({ store, action: 'duplicate-skip', local: dup, remote: rem });
            stats.duplicates++;
          } else {
            decisions.push({ store, action: 'duplicate-conflict', local: dup, remote: rem });
            stats.duplicates++;
            stats.conflicts++;
          }
          continue;
        }
        decisions.push({ store, action: 'add', local: null, remote: rem });
        write(store, rem);
        newBase[key] = R;
        stats.added++;
        continue;
      }
      const L = contentHash(loc);
      const known = [base[key], ...extraBases.map((b) => b[key])].filter(Boolean);
      const B = known.length ? known : null;
      if (L === R) {
        decisions.push({ store, action: 'keep', local: loc, remote: rem });
        newBase[key] = L;
        stats.unchanged++;
      } else if (B && B.includes(L)) {
        // nur importierte Seite geändert
        decisions.push({ store, action: 'update', local: loc, remote: rem });
        write(store, rem);
        newBase[key] = R;
        stats.updated++;
      } else if (B && B.includes(R)) {
        // nur lokale Seite geändert
        decisions.push({ store, action: 'keep', local: loc, remote: rem });
        stats.unchanged++;
      } else if (!B && loc.purgedAt && !rem.purgedAt) {
        decisions.push({ store, action: 'keep', local: loc, remote: rem });
        stats.unchanged++;
      } else if (!B && rem.purgedAt && loc.deletedAt) {
        // lokal bereits im Papierkorb, andernorts endgültig gelöscht
        decisions.push({ store, action: 'update', local: loc, remote: rem });
        write(store, rem);
        newBase[key] = R;
        stats.updated++;
      } else if (store === 'users') {
        // Profile (Darstellung, Signatur) sind persönlich und unkritisch: die neuere Fassung gewinnt.
        if (String(rem.updatedAt) > String(loc.updatedAt)) {
          decisions.push({ store, action: 'update', local: loc, remote: rem });
          write(store, rem);
          newBase[key] = R;
          stats.updated++;
        } else {
          decisions.push({ store, action: 'keep', local: loc, remote: rem });
          stats.unchanged++;
        }
      } else {
        decisions.push({ store, action: 'conflict', local: loc, remote: rem });
        stats.conflicts++;
      }
    }
  }

  const known = new Set(localLog.map((e) => e.id));
  const newChangelog = remoteLog.filter((e) => !known.has(e.id));
  const conflicts = decisions.filter((d) => d.action === 'conflict' || d.action === 'duplicate-conflict');
  return { decisions, toWrite, conflicts, newChangelog, stats, base: newBase };
}

/** Basis nach einem Export: der exportierte Stand gilt als gemeinsamer Stand mit dem Empfänger. */
export function baseFromRecords(data: Partial<Record<SyncStore, Rec[]>>): Record<string, string> {
  const b: Record<string, string> = {};
  for (const [store, recs] of Object.entries(data)) for (const r of recs ?? []) b[`${store}:${r.id}`] = contentHash(r);
  return b;
}
