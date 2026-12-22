// Gemeinsame Daten auf dem kDrive (über den lokalen Helfer).
// - Lesen: vollständiger Stand beim Start, danach alle 30 Sekunden und beim Zurückkehren ins Fenster nur die Änderungen.
// - Schreiben: zuerst auf das kDrive, erst danach lokal. Hat jemand anderes denselben Eintrag inzwischen geändert,
//   wird dessen Fassung übernommen und die eigene unter «Konflikte» abgelegt.
// - Ohne Verbindung: nur lesen.
import * as db from './db';
import type { StoreName } from './db';
import * as helper from './helper';
import { SYNC_STORES, type Conflict, type SyncStore } from './types';
import { uuid } from './util';

type Rec = Record<string, unknown> & { id: string; updatedAt?: string };

const SHARED = new Set<string>(SYNC_STORES);
const PULL_MS = 30_000;
const CHUNK = 200;

export interface SharedState {
  active: boolean;
  online: boolean;
  syncing: boolean;
  error: string | null;
  lastPullAt: string | null;
  user: string;
  root: string;
  /** Erste Verbindung dieses Computers: lokale Einträge, die auf dem kDrive fehlen */
  pendingLocal: Partial<Record<SyncStore, number>> | null;
}

let st: SharedState = { active: false, online: false, syncing: false, error: null, lastPullAt: null, user: '', root: '', pendingLocal: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<SharedState>) => {
  st = { ...st, ...patch };
  listeners.forEach((f) => f());
};
export const sharedState = () => st;
export const onSharedChange = (f: () => void) => (listeners.add(f), () => listeners.delete(f));

let epoch: string | null = null;
let version = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let pulling: Promise<void> | null = null;

export class ReadOnlyError extends Error {
  constructor() {
    super('Nur lesen: Keine Verbindung zum kDrive. Änderungen sind wieder möglich, sobald die Verbindung steht.');
  }
}

const initKey = (root: string) => `hwa.kdrive.eingerichtet.${root}`;
const isInitialized = (root: string) => {
  try {
    return !!localStorage.getItem(initKey(root));
  } catch {
    return true;
  }
};
const markInitialized = (root: string) => {
  try {
    localStorage.setItem(initKey(root), new Date().toISOString());
  } catch {
    /* ohne Speicher */
  }
};

// ---------- Hilfen ----------
function strip(store: string, r: Rec): Rec {
  if (store !== 'files') return r;
  const { blob: _b, ...rest } = r as Rec & { blob?: unknown };
  void _b;
  return rest as Rec;
}

async function toB64(b: Blob): Promise<string> {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

async function withBlob(store: string, rec: Rec, local?: Rec): Promise<Rec> {
  if (store !== 'files') return rec;
  if (local && local.updatedAt === rec.updatedAt && local.blob instanceof Blob) return { ...rec, blob: local.blob };
  try {
    const blob = await helper.dbBlob(rec.id);
    return { ...rec, blob: new Blob([blob], { type: String(rec.type || 'application/octet-stream') }) };
  } catch {
    return { ...rec, blob: new Blob([]) };
  }
}

const same = (a: Rec, b: Rec) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Lesen ----------
async function applyFull(records: Record<string, Rec[]>, keepLocalOnly: boolean): Promise<Partial<Record<SyncStore, number>>> {
  const localOnly: Partial<Record<SyncStore, number>> = {};
  for (const store of SYNC_STORES) {
    const remote = records[store] ?? [];
    const local = await db.all<Rec>(store as StoreName);
    const byId = new Map(local.map((r) => [r.id, r]));
    const remoteIds = new Set(remote.map((r) => r.id));
    const put: Rec[] = [];
    for (const r of remote) {
      const l = byId.get(r.id);
      if (l && same(strip(store, l), r)) continue;
      put.push(await withBlob(store, r, l));
    }
    const missing = local.filter((r) => !remoteIds.has(r.id)).map((r) => r.id);
    if (missing.length && keepLocalOnly) localOnly[store] = missing.length;
    await db.putLocal(store as StoreName, put, true);
    if (!keepLocalOnly) await db.removeLocal(store as StoreName, missing, true);
    if (put.length || (!keepLocalOnly && missing.length)) db.emit(store as StoreName);
  }
  return localOnly;
}

async function applyChanges(changes: { store: string; id: string; record: Record<string, unknown> | null }[]) {
  const touched = new Set<string>();
  for (const c of changes) {
    if (!SHARED.has(c.store)) continue;
    const store = c.store as StoreName;
    const local = await db.get<Rec>(store, c.id);
    if (!c.record) {
      if (local) {
        await db.removeLocal(store, [c.id], true);
        touched.add(store);
      }
      continue;
    }
    const rec = c.record as Rec;
    if (local && same(strip(store, local), rec)) continue;
    await db.putLocal(store, [await withBlob(store, rec, local)], true);
    touched.add(store);
  }
  touched.forEach((s) => db.emit(s as StoreName));
}

/** Holt neue Änderungen vom kDrive (force: sofort frisch lesen). Fehler schalten in «nur lesen». */
export function pull(force = false): Promise<void> {
  if (!st.active) return Promise.resolve();
  if (pulling) return pulling;
  pulling = (async () => {
    set({ syncing: true });
    try {
      const r = await helper.dbPull(version, epoch, force);
      if (r.full) {
        const first = !isInitialized(st.root);
        const localOnly = await applyFull(r.records as Record<string, Rec[]>, first);
        const n = Object.values(localOnly).reduce((a, b) => a + (b ?? 0), 0);
        if (first && !n) markInitialized(st.root);
        set({ pendingLocal: first && n ? localOnly : null });
      } else await applyChanges(r.changes);
      epoch = r.epoch;
      version = r.version;
      set({ online: true, error: null, lastPullAt: new Date().toISOString() });
    } catch (e) {
      set({ online: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      set({ syncing: false });
      pulling = null;
    }
  })();
  return pulling;
}

// ---------- Schreiben ----------
async function writeHook(store: StoreName, values: unknown[], force: boolean): Promise<db.WriteResult> {
  if (!st.active || !SHARED.has(store)) return { write: values };
  if (!st.online) return { write: [], error: new ReadOnlyError() };
  const recs = values as Rec[];
  const items: { record: Rec; base: string | null }[] = [];
  for (const v of recs) {
    const local = await db.get<Rec>(store, v.id);
    const record = strip(store, v);
    if (store === 'files' && v.blob instanceof Blob && !(local && local.updatedAt === v.updatedAt && local.blob === v.blob)) record._blob = await toB64(v.blob);
    items.push({ record, base: (local?.updatedAt as string | undefined) ?? null });
  }
  const write: Rec[] = [];
  const conflicts: Conflict[] = [];
  try {
    for (let i = 0; i < items.length; i += CHUNK) {
      const part = items.slice(i, i + CHUNK);
      const res = await helper.dbPut(store, part, force);
      const saved = new Map(res.saved.map((r) => [String(r.id), r as Rec]));
      for (const it of part) {
        const orig = recs.find((r) => r.id === it.record.id)!;
        const s = saved.get(it.record.id);
        if (s) write.push(store === 'files' ? { ...s, blob: orig.blob } : s.updatedAt === orig.updatedAt ? orig : s);
      }
      for (const c of res.conflicts) {
        const mine = recs.find((r) => r.id === c.id)!;
        if (c.current) write.push(await withBlob(store, c.current as Rec));
        conflicts.push({ id: uuid(), at: new Date().toISOString(), store: store as SyncStore, recordId: c.id, kind: 'änderung', local: strip(store, mine), remote: (c.current ?? {}) as Record<string, unknown>, peerDeviceName: 'kDrive', resolvedAt: null });
      }
    }
  } catch (e) {
    if (e instanceof helper.HelperError && (e.offline || e.status === 503)) {
      set({ online: false, error: e.message });
      return { write, error: new ReadOnlyError() };
    }
    return { write, error: e instanceof Error ? e : new Error(String(e)) };
  }
  if (conflicts.length) {
    await db.putLocal('conflicts', conflicts);
    const what = String(conflicts[0].remote.title ?? conflicts[0].remote.name ?? conflicts[0].remote.subject ?? 'Ein Eintrag');
    return {
      write,
      error: new Error(`«${what}»${conflicts.length > 1 ? ` und ${conflicts.length - 1} weitere` : ''} wurde inzwischen von jemand anderem geändert. Die neuere Fassung wurde übernommen, Ihre liegt unter Einstellungen › Konflikte.`),
    };
  }
  return { write };
}

async function removeHook(store: StoreName, id: string) {
  if (!st.active || !SHARED.has(store)) return;
  if (!st.online) throw new ReadOnlyError();
  await helper.dbDelete(store, id);
}

// ---------- Start / Ende ----------
const onFocus = () => {
  if (document.visibilityState === 'visible') void pull();
};

/** Startet den Abgleich, wenn dieser Computer mit dem kDrive verbunden ist. */
export async function startShared(): Promise<SharedState> {
  let s: helper.KDriveStatus;
  try {
    s = await helper.kdriveStatus();
  } catch (e) {
    // Helfer nicht erreichbar: falls schon verbunden, nur lesen
    if (st.active) set({ online: false, error: e instanceof Error ? e.message : String(e) });
    return st;
  }
  if (!s.configured) {
    stopShared();
    return st;
  }
  if (!st.active || st.root !== s.root) {
    epoch = null;
    version = 0;
  }
  set({ active: true, user: s.user, root: s.root });
  db.setWriteHooks(writeHook, removeHook);
  await pull();
  if (!timer) {
    timer = setInterval(() => void pull(), PULL_MS);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
  }
  return st;
}

export function stopShared() {
  db.setWriteHooks(null, null);
  if (timer) clearInterval(timer);
  timer = null;
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onFocus);
    window.removeEventListener('focus', onFocus);
  }
  epoch = null;
  version = 0;
  set({ active: false, online: false, syncing: false, pendingLocal: null });
}

/** Erste Verbindung: lokale Einträge, die auf dem kDrive fehlen, hochladen. */
export async function uploadLocalOnly(): Promise<number> {
  const r = await helper.dbPull(0, null);
  if (!r.full) throw new Error('Unerwartete Antwort des Helfers.');
  let n = 0;
  for (const store of SYNC_STORES) {
    const remoteIds = new Set((r.records[store] ?? []).map((x) => String(x.id)));
    const missing = (await db.all<Rec>(store as StoreName)).filter((x) => !remoteIds.has(x.id));
    if (!missing.length) continue;
    const res = await writeHook(store as StoreName, missing, false);
    if (res.error) throw res.error;
    n += missing.length;
  }
  markInitialized(st.root);
  set({ pendingLocal: null });
  epoch = null;
  await pull();
  return n;
}

/** Erste Verbindung: lokale Einträge, die auf dem kDrive fehlen, verwerfen (nachdem eine Sicherung erstellt wurde). */
export async function discardLocalOnly() {
  markInitialized(st.root);
  set({ pendingLocal: null });
  epoch = null;
  await pull();
}
