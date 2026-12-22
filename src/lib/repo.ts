// Datenzugriff mit Änderungsprotokoll, Papierkorb, Archiv, Rückgängig/Wiederholen und Berechtigungen.
import * as db from './db';
import type { StoreName } from './db';
import type { Area, BaseRecord, ChangeAction, ChangeEntry, Dataset, RestorePoint, Role, Setting, User } from './types';
import { nowIso, uuid } from './util';

// ---------- Sitzung / Gerät ----------
const LS_DEVICE = 'hwa.deviceId';
const LS_DEVICE_NAME = 'hwa.deviceName';
const LS_USER = 'hwa.userId';

function ls(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function deviceId(): string {
  const s = ls();
  let id = s?.getItem(LS_DEVICE);
  if (!id) {
    id = uuid();
    s?.setItem(LS_DEVICE, id);
  }
  return id;
}

export function deviceName(): string {
  return ls()?.getItem(LS_DEVICE_NAME) || (navigator.platform?.startsWith('Win') ? 'Windows-Computer' : navigator.platform?.startsWith('Mac') ? 'Mac' : 'Dieser Computer');
}
export function setDeviceName(n: string) {
  ls()?.setItem(LS_DEVICE_NAME, n.trim().slice(0, 60));
}

let currentUser: User | null = null;
export const session = {
  get user() {
    return currentUser;
  },
  setUser(u: User | null) {
    currentUser = u;
    if (u) ls()?.setItem(LS_USER, u.id);
    else ls()?.removeItem(LS_USER);
  },
  storedUserId: () => ls()?.getItem(LS_USER) ?? null,
};

// ---------- Berechtigungen ----------
export type Permission = 'edit' | 'send' | 'delete' | 'users' | 'restore' | 'import' | 'settings';
const MATRIX: Record<Role, Permission[]> = {
  admin: ['edit', 'send', 'delete', 'users', 'restore', 'import', 'settings'],
  redaktion: ['edit', 'send', 'delete', 'import'],
  lesen: [],
};
export function can(p: Permission, user: User | null = currentUser): boolean {
  return !!user && MATRIX[user.role].includes(p);
}
export class PermissionError extends Error {}
/** Bereichsfreigabe (vom Administrator je Benutzer festgelegt). */
export function canArea(u: User | null, a: Area): boolean {
  return !!u && (u.role === 'admin' || !u.areas || u.areas.includes(a));
}
function require(p: Permission) {
  if (!can(p)) throw new PermissionError('Für diese Aktion fehlt Ihnen die Berechtigung.');
}

// ---------- Änderungsprotokoll ----------
export function labelOf(store: string, r: Record<string, unknown> | null | undefined): string {
  if (!r) return '–';
  return String(r.title || r.topic || r.name || r.subject || r.question || r.organisation || r.medium || r.url || r.id || '–').slice(0, 120);
}

function strip(r: unknown) {
  if (!r || typeof r !== 'object') return r;
  const { blob: _b, ...rest } = r as Record<string, unknown>;
  void _b;
  return rest;
}

export async function log(store: string, record: Record<string, unknown> | null, action: ChangeAction, before?: unknown, after?: unknown, note?: string) {
  const e: ChangeEntry = {
    id: uuid(),
    at: nowIso(),
    userId: currentUser?.id,
    userName: currentUser?.name,
    store,
    recordId: String(record?.id ?? ''),
    recordLabel: labelOf(store, record),
    action,
    before: before === undefined ? undefined : diffSide(before, after, 'before'),
    after: after === undefined ? undefined : diffSide(before, after, 'after'),
    note,
    deviceId: deviceId(),
  };
  await db.put('changelog', e);
}

/** Speichert nur geänderte Felder (vorher/nachher), damit das Protokoll kompakt bleibt. */
function diffSide(before: unknown, after: unknown, side: 'before' | 'after') {
  const b = strip(before) as Record<string, unknown> | undefined;
  const a = strip(after) as Record<string, unknown> | undefined;
  if (!b || !a) return side === 'before' ? b : a;
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
  for (const k of keys) {
    if (k === 'updatedAt' || k === 'updatedBy') continue;
    if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) out[k] = side === 'before' ? b[k] : a[k];
  }
  return out;
}

// ---------- Rückgängig / Wiederholen ----------
interface UndoStep {
  store: StoreName;
  before: BaseRecord | null;
  after: BaseRecord;
  label: string;
}
const undoStack: UndoStep[] = [];
const redoStack: UndoStep[] = [];
const undoListeners = new Set<() => void>();
export const undoState = () => ({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0, undoLabel: undoStack.at(-1)?.label, redoLabel: redoStack.at(-1)?.label });
export const onUndoChange = (fn: () => void) => {
  undoListeners.add(fn);
  return () => undoListeners.delete(fn);
};
function pushUndo(s: UndoStep) {
  undoStack.push(s);
  if (undoStack.length > 50) undoStack.shift();
  redoStack.length = 0;
  undoListeners.forEach((f) => f());
}

export async function undo(): Promise<string | null> {
  const s = undoStack.pop();
  if (!s) return null;
  require('edit');
  const current = await db.get<BaseRecord>(s.store, s.after.id);
  if (s.before) {
    const restored = { ...s.before, updatedAt: nowIso(), updatedBy: currentUser?.id };
    await db.put(s.store, restored);
    await log(s.store, restored as never, 'rückgängig', current, restored, s.label);
  } else {
    // Neu erstellter Datensatz: in den Papierkorb legen statt hart löschen.
    const trashed = { ...(current ?? s.after), deletedAt: nowIso(), updatedAt: nowIso() };
    await db.put(s.store, trashed);
    await log(s.store, trashed as never, 'rückgängig', current, trashed, s.label);
  }
  redoStack.push(s);
  undoListeners.forEach((f) => f());
  return s.label;
}

export async function redo(): Promise<string | null> {
  const s = redoStack.pop();
  if (!s) return null;
  require('edit');
  const current = await db.get<BaseRecord>(s.store, s.after.id);
  const again = { ...s.after, updatedAt: nowIso() };
  await db.put(s.store, again);
  await log(s.store, again as never, 'wiederholt', current, again, s.label);
  undoStack.push(s);
  undoListeners.forEach((f) => f());
  return s.label;
}

// ---------- CRUD ----------
export function stamp<T extends Partial<BaseRecord>>(r: T): T & BaseRecord {
  const now = nowIso();
  return {
    ...r,
    id: r.id ?? uuid(),
    createdAt: r.createdAt ?? now,
    updatedAt: now,
    createdBy: r.createdBy ?? currentUser?.id,
    updatedBy: currentUser?.id,
  } as T & BaseRecord;
}

export async function save<T extends BaseRecord>(store: StoreName, rec: Partial<T>, opts: { action?: ChangeAction; note?: string; undoLabel?: string; perm?: Permission } = {}): Promise<T> {
  require(opts.perm ?? (store === 'users' ? 'users' : 'edit'));
  const before = rec.id ? await db.get<T>(store, rec.id) : undefined;
  const next = stamp({ ...(before ?? {}), ...rec }) as T;
  await db.put(store, next);
  await log(store, next as never, opts.action ?? (before ? 'geändert' : 'erstellt'), before ?? null, next, opts.note);
  pushUndo({ store, before: (before as BaseRecord) ?? null, after: next, label: opts.undoLabel ?? `${before ? 'Änderung' : 'Erstellung'}: ${labelOf(store, next as never)}` });
  return next;
}

async function setFlag(store: StoreName, ids: string[], patch: Partial<BaseRecord>, action: ChangeAction, perm: Permission) {
  require(perm);
  for (const id of ids) {
    const before = await db.get<BaseRecord>(store, id);
    if (!before) continue;
    const next = { ...before, ...patch, updatedAt: nowIso(), updatedBy: currentUser?.id };
    await db.put(store, next, true);
    await log(store, next as never, action, before, next);
    if (ids.length === 1) pushUndo({ store, before, after: next, label: `${action}: ${labelOf(store, next as never)}` });
  }
  db.emit(store);
}

export const trash = (store: StoreName, ids: string[]) => setFlag(store, ids, { deletedAt: nowIso() }, 'gelöscht', 'delete');
export const restore = (store: StoreName, ids: string[]) => setFlag(store, ids, { deletedAt: null }, 'wiederhergestellt', 'delete');
export const archive = (store: StoreName, ids: string[]) => setFlag(store, ids, { archivedAt: nowIso() }, 'archiviert', 'edit');
export const unarchive = (store: StoreName, ids: string[]) => setFlag(store, ids, { archivedAt: null }, 'dearchiviert', 'edit');

/** Endgültig löschen: Inhalt wird entfernt, ein Grabstein bleibt für die Synchronisation. */
export async function purge(store: StoreName, ids: string[]) {
  require('delete');
  await createRestorePoint(`Vor endgültigem Löschen (${ids.length})`);
  for (const id of ids) {
    const before = await db.get<BaseRecord>(store, id);
    if (!before) continue;
    const tomb: BaseRecord = { id, createdAt: before.createdAt, updatedAt: nowIso(), deletedAt: before.deletedAt ?? nowIso(), purgedAt: nowIso(), updatedBy: currentUser?.id };
    if (store === 'files') (tomb as unknown as { blob: Blob; name: string; type: string; size: number }).blob = new Blob([]);
    await db.put(store, tomb, true);
    await log(store, before as never, 'endgültig gelöscht', before, null);
  }
  db.emit(store);
}

export async function bulkPatch<T extends BaseRecord>(store: StoreName, ids: string[], patch: Partial<T>, note?: string) {
  require('edit');
  for (const id of ids) {
    const before = await db.get<T>(store, id);
    if (!before) continue;
    const next = { ...before, ...patch, updatedAt: nowIso(), updatedBy: currentUser?.id };
    await db.put(store, next, true);
    await log(store, next as never, 'geändert', before, next, note ?? 'Massenbearbeitung');
  }
  db.emit(store);
}

export const isLive = (r: BaseRecord) => !r.deletedAt && !r.purgedAt;
export const isActive = (r: BaseRecord) => isLive(r) && !r.archivedAt;

// ---------- Einstellungen (gerätelokal in IndexedDB, synchronisiert nicht) ----------
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.get<Setting>('settings', key);
  return (s?.value as T) ?? fallback;
}
export async function setSetting(key: string, value: unknown) {
  await db.put('settings', { id: key, value });
}

// ---------- Datensatz-Snapshot und Wiederherstellungspunkte ----------
export async function snapshot(): Promise<Dataset> {
  const names = ['users', 'articles', 'contacts', 'media', 'drafts', 'files', 'documents', 'faqs', 'mediaRequests', 'events', 'partners', 'ideas', 'newsPlans', 'socialAccounts', 'vaultMembers', 'gv', 'signatures', 'sigReports', 'portalSettings', 'changelog', 'settings', 'syncHistory'] as const;
  const values = await Promise.all(names.map((n) => db.all<never>(n)));
  return Object.fromEntries(names.map((n, i) => [n, values[i]])) as unknown as Dataset;
}

export function countsOf(d: Dataset): Record<string, number> {
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, (v as unknown[]).filter((r) => !(r as BaseRecord).purgedAt).length]));
}

const MAX_RESTORE_POINTS = 5;
export async function createRestorePoint(reason: string): Promise<RestorePoint> {
  const data = await snapshot();
  const rp: RestorePoint = { id: uuid(), at: nowIso(), reason, userName: currentUser?.name, data, counts: countsOf(data) };
  await db.put('restorePoints', rp);
  const all = (await db.all<RestorePoint>('restorePoints')).sort((a, b) => b.at.localeCompare(a.at));
  for (const old of all.slice(MAX_RESTORE_POINTS)) await db.remove('restorePoints', old.id);
  return rp;
}

export async function applyRestorePoint(id: string) {
  require('restore');
  const rp = await db.get<RestorePoint>('restorePoints', id);
  if (!rp) throw new Error('Wiederherstellungspunkt nicht gefunden.');
  await createRestorePoint(`Vor Rückkehr zu «${rp.reason}»`);
  // Änderungsprotokoll wird nie verkürzt: aktuelle Einträge bleiben erhalten.
  const currentLog = await db.all<ChangeEntry>('changelog');
  const logIds = new Set(rp.data.changelog.map((e) => e.id));
  const changelog = [...rp.data.changelog, ...currentLog.filter((e) => !logIds.has(e.id))];
  await db.replaceStores({ ...(rp.data as unknown as Record<StoreName, unknown[]>), changelog });
  await log('system', { id: rp.id, title: rp.reason }, 'wiederherstellung', undefined, undefined, `Wiederherstellungspunkt vom ${rp.at}`);
}
