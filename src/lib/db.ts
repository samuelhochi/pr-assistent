// Lokale Datenbank (IndexedDB) mit Versionierung und Migrationen.
// Bewusst schlanke Eigenimplementierung mit Dexie-ähnlicher API (siehe README, Abschnitt «Technik»).

export const DB_NAME = 'heimat-und-werte';
export const SCHEMA_VERSION = 5;

export const STORES = [
  'users',
  'articles',
  'contacts',
  'media',
  'drafts',
  'files',
  'changelog',
  'settings',
  'syncHistory',
  'conflicts',
  'restorePoints',
  'documents',
  'faqs',
  'mediaRequests',
  'events',
  'partners',
  'ideas',
  'newsPlans',
  'socialAccounts',
  'vaultMembers',
  'gv',
  'signatures',
  'sigReports',
  'portalSettings',
  /** nur auf diesem Computer: eigener privater Tresor-Schlüssel (verschlüsselt), nie synchronisiert oder gesichert */
  'vaultLocal',
] as const;
export type StoreName = (typeof STORES)[number];

interface IndexDef {
  name: string;
  keyPath: string;
  unique?: boolean;
}

/** Schema-Definition je Version. Neue Versionen werden angehängt, nie verändert. */
const MIGRATIONS: Record<number, (db: IDBDatabase, tx: IDBTransaction) => void> = {
  1: (db) => {
    const idx: Partial<Record<StoreName, IndexDef[]>> = {
      users: [{ name: 'updatedAt', keyPath: 'updatedAt' }],
      articles: [{ name: 'updatedAt', keyPath: 'updatedAt' }],
      contacts: [{ name: 'email', keyPath: 'email' }],
      media: [{ name: 'updatedAt', keyPath: 'updatedAt' }],
      drafts: [
        { name: 'channel', keyPath: 'channel' },
        { name: 'updatedAt', keyPath: 'updatedAt' },
      ],
      changelog: [
        { name: 'at', keyPath: 'at' },
        { name: 'recordId', keyPath: 'recordId' },
      ],
      syncHistory: [{ name: 'at', keyPath: 'at' }],
      restorePoints: [{ name: 'at', keyPath: 'at' }],
    };
    for (const s of STORES_V1) {
      if (db.objectStoreNames.contains(s)) continue;
      const os = db.createObjectStore(s, { keyPath: 'id' });
      for (const i of idx[s] ?? []) os.createIndex(i.name, i.keyPath, { unique: !!i.unique });
    }
  },
  // Version 2: Grundrechtsinitiative (Texte, FAQ, Medienanfragen, Tournee, Ideen). Bestehende Daten bleiben unverändert.
  2: (db) => {
    const mk = (name: StoreName, idx: IndexDef[] = []) => {
      if (db.objectStoreNames.contains(name)) return;
      const os = db.createObjectStore(name, { keyPath: 'id' });
      idx.forEach((i) => os.createIndex(i.name, i.keyPath, { unique: !!i.unique }));
    };
    mk('documents', [{ name: 'key', keyPath: 'key' }]);
    mk('faqs');
    mk('mediaRequests', [{ name: 'receivedAt', keyPath: 'receivedAt' }]);
    mk('events', [{ name: 'date', keyPath: 'date' }]);
    mk('partners');
    mk('ideas');
  },
  // Version 3: News-E-Mail-Planer. Bestehende Daten bleiben unverändert.
  3: (db) => {
    if (db.objectStoreNames.contains('newsPlans')) return;
    const os = db.createObjectStore('newsPlans', { keyPath: 'id' });
    os.createIndex('date', 'date', { unique: false });
  },
  // Version 4: Social-Media-Accounts und Passwort-Tresor. Bestehende Daten bleiben unverändert.
  4: (db) => {
    for (const s of ['socialAccounts', 'vaultMembers', 'vaultLocal'] as const) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
  },
  // Version 5: Unterschriften-Portal. Bestehende Daten bleiben unverändert.
  5: (db) => {
    for (const s of ['gv', 'signatures', 'sigReports', 'portalSettings'] as const) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
  },
};
const STORES_V1 = ['users', 'articles', 'contacts', 'media', 'drafts', 'files', 'changelog', 'settings', 'syncHistory', 'conflicts', 'restorePoints'] as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(name = DB_NAME): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Dieser Browser unterstützt keine lokale Datenbank (IndexedDB).'));
      return;
    }
    const req = indexedDB.open(name, SCHEMA_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      const tx = req.transaction!;
      for (let v = (ev.oldVersion || 0) + 1; v <= SCHEMA_VERSION; v++) MIGRATIONS[v]?.(db, tx);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        alert('Eine neuere Version der App wurde in einem anderen Fenster geöffnet. Bitte laden Sie diese Seite neu.');
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('Datenbank konnte nicht geöffnet werden.'));
    req.onblocked = () => reject(new Error('Die Datenbank ist in einem anderen Fenster blockiert. Bitte andere Fenster der App schliessen.'));
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error ?? new Error('Transaktion abgebrochen'));
  });
}

// ---- Änderungsereignisse für Live-Ansichten ----
const listeners = new Set<(store: StoreName) => void>();
let bc: BroadcastChannel | null = null;
try {
  bc = new BroadcastChannel('hwa-db');
  (bc as unknown as { unref?: () => void }).unref?.(); // in Node (Tests) den Prozess nicht offenhalten
  bc.onmessage = (e) => listeners.forEach((l) => l(e.data as StoreName));
} catch {
  bc = null;
}
export function onChange(fn: (store: StoreName) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function emit(store: StoreName) {
  listeners.forEach((l) => l(store));
  bc?.postMessage(store);
}

// ---- Grundoperationen ----
export async function all<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
}

export async function get<T>(store: StoreName, id: string): Promise<T | undefined> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).get(id)) as Promise<T | undefined>;
}

// ---- Gemeinsame Daten (kDrive): Schreibzugriffe gehen zuerst an den Helfer ----
/** Ergebnis des Schreib-Hakens: was lokal geschrieben wird (angenommene Fassungen bzw. aktuelle fremde Fassungen) und ggf. ein Fehler. */
export interface WriteResult {
  write: unknown[];
  error?: Error;
}
type WriteHook = (store: StoreName, values: unknown[], force: boolean) => Promise<WriteResult>;
type RemoveHook = (store: StoreName, id: string) => Promise<void>;
let writeHook: WriteHook | null = null;
let removeHook: RemoveHook | null = null;
let forceDepth = 0;
export function setWriteHooks(w: WriteHook | null, r: RemoveHook | null) {
  writeHook = w;
  removeHook = r;
}
/** Schreibt ohne Konfliktprüfung (z. B. Wiederherstellung einer Sicherung). */
export async function forced<T>(fn: () => Promise<T>): Promise<T> {
  forceDepth++;
  try {
    return await fn();
  } finally {
    forceDepth--;
  }
}

/** Nur lokal schreiben (für Daten, die vom kDrive kommen). */
export async function putLocal(store: StoreName, values: unknown[], silent = false): Promise<void> {
  if (!values.length) return;
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  values.forEach((v) => os.put(v));
  await done(tx);
  if (!silent) emit(store);
}
export async function removeLocal(store: StoreName, ids: string[], silent = false): Promise<void> {
  if (!ids.length) return;
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  ids.forEach((id) => os.delete(id));
  await done(tx);
  if (!silent) emit(store);
}

async function viaHook(store: StoreName, values: unknown[]): Promise<WriteResult> {
  return writeHook ? writeHook(store, values, forceDepth > 0) : { write: values };
}

export async function put<T>(store: StoreName, value: T, silent = false): Promise<void> {
  const r = await viaHook(store, [value]);
  await putLocal(store, r.write, silent);
  if (r.error) throw r.error;
}

export async function bulkPut<T>(store: StoreName, values: T[]): Promise<void> {
  if (!values.length) return;
  const r = await viaHook(store, values);
  await putLocal(store, r.write);
  if (r.error) throw r.error;
}

export async function remove(store: StoreName, id: string): Promise<void> {
  if (removeHook) await removeHook(store, id);
  await removeLocal(store, [id]);
}

export async function clear(store: StoreName): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  await done(tx);
  emit(store);
}

export async function count(store: StoreName): Promise<number> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).count());
}

/** Ersetzt mehrere Tabellen atomar (für Wiederherstellung). */
export async function replaceStores(data: Partial<Record<StoreName, unknown[]>>): Promise<void> {
  // Gemeinsame Daten: Einträge der Sicherung werden auf das kDrive geschrieben (ohne Konfliktprüfung).
  // Einträge, die andere inzwischen neu angelegt haben, bleiben bestehen.
  if (writeHook) {
    for (const n of Object.keys(data) as StoreName[]) {
      const r = await forced(() => viaHook(n, data[n] ?? []));
      if (r.error) throw r.error;
    }
  }
  const db = await openDb();
  const names = Object.keys(data) as StoreName[];
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) {
    const os = tx.objectStore(n);
    os.clear();
    for (const v of data[n] ?? []) os.put(v);
  }
  await done(tx);
  names.forEach(emit);
}

/** Fordert beim Browser dauerhaften Speicher an (Schutz vor automatischem Löschen). */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}
