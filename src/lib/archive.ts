// Datensicherung (vollständige Wiederherstellung) und Synchronisation (Zusammenführung) über ZIP-Dateien.
import JSZip from 'jszip';
import * as db from './db';
import { SCHEMA_VERSION } from './db';
import { baseFromRecords, merge, type Rec } from './merge';
import { createRestorePoint, deviceId, deviceName, getSetting, log, session, setSetting, snapshot, countsOf, can } from './repo';
import { SYNC_STORES, type ChangeEntry, type Conflict, type Dataset, type FileRec, type Manifest, type SyncEntry, type SyncStore } from './types';
import { checkRecord } from './validate';
import { fileStamp, nowIso, uuid } from './util';

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

export interface ArchiveContent {
  manifest: Manifest;
  data: Dataset;
  blobs: Map<string, Blob>;
  warnings: string[];
}

/** Erstellt eine ZIP-Datei mit allen Daten und zugehörigen Dateien. */
export async function buildArchive(kind: 'backup' | 'sync'): Promise<{ blob: Blob; name: string; manifest: Manifest }> {
  const data = await snapshot();
  const files = (await db.all<FileRec>('files')) ?? [];
  const zip = new JSZip();
  const manifest: Manifest = {
    app: 'heimat-und-werte-assistent',
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    kind,
    createdAt: nowIso(),
    deviceId: deviceId(),
    deviceName: deviceName(),
    userName: session.user?.name,
    counts: countsOf(data),
  };
  const dataOut: Dataset = {
    ...data,
    files: files.map(({ blob: _b, ...meta }) => {
      void _b;
      return meta;
    }),
    // gerätelokale Einstellungen gehören nicht in eine Synchronisation
    settings: kind === 'backup' ? data.settings : [],
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('data.json', JSON.stringify(dataOut));
  for (const f of files) if (!f.purgedAt && f.blob?.size) zip.file(`files/${f.id}`, f.blob);
  zip.file('LIESMICH.txt', `Grundrechtsinitiative · Medien- und PR-Assistent – ${kind === 'backup' ? 'Datensicherung' : 'Synchronisationsdatei'}\nErstellt: ${manifest.createdAt}\nGerät: ${manifest.deviceName}\n\nNicht von Hand ändern. Import über Einstellungen › ${kind === 'backup' ? 'Datensicherung' : 'Synchronisation'}.\n`);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const name = `hwa-${kind === 'backup' ? 'sicherung' : 'sync'}-${fileStamp()}.zip`;
  return { blob, name, manifest };
}

/** Liest und prüft eine ZIP-Datei auf Kompatibilität, Vollständigkeit und Fehler. */
/** Datensicherung als eine JSON-Datei (Dateiinhalte wie Bilder sind als Base64 enthalten). */
export async function buildBackupJson(): Promise<{ blob: Blob; name: string; manifest: Manifest }> {
  const data = await snapshot();
  const files = (await db.all<FileRec>('files')) ?? [];
  const manifest: Manifest = { app: 'heimat-und-werte-assistent', appVersion: APP_VERSION, schemaVersion: SCHEMA_VERSION, kind: 'backup', createdAt: nowIso(), deviceId: deviceId(), deviceName: deviceName(), userName: session.user?.name, counts: countsOf(data) };
  const out: Dataset = {
    ...data,
    files: (await Promise.all(
      files.map(async ({ blob, ...meta }) => ({ ...meta, _blob: !meta.purgedAt && blob?.size ? await blobToB64(blob) : undefined })),
    )) as unknown as Dataset['files'],
  };
  const blob = new Blob([JSON.stringify({ format: 'pr-assistent-sicherung', manifest, data: out })], { type: 'application/json' });
  return { blob, name: `pr-assistent-sicherung-${fileStamp()}.json`, manifest };
}

async function blobToB64(b: Blob): Promise<string> {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Liest eine Datensicherung (JSON, früher ZIP) und prüft sie auf Kompatibilität, Vollständigkeit und Fehler. */
export async function readArchive(file: Blob): Promise<ArchiveContent> {
  let manifest: Manifest;
  let data: Dataset;
  let zip: JSZip | null = null;
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] === 0x50 && head[1] === 0x4b) {
    try {
      zip = await JSZip.loadAsync(file);
    } catch {
      throw new Error('Die Datei ist keine gültige ZIP-Datei.');
    }
    const mf = zip.file('manifest.json');
    const df = zip.file('data.json');
    if (!mf || !df) throw new Error('Die ZIP-Datei stammt nicht aus dem Medien- und PR-Assistenten (manifest.json oder data.json fehlt).');
    try {
      manifest = JSON.parse(await mf.async('string'));
      data = JSON.parse(await df.async('string'));
    } catch {
      throw new Error('Die Daten in der ZIP-Datei sind beschädigt (ungültiges JSON).');
    }
  } else {
    let parsed: { format?: string; manifest?: Manifest; data?: Dataset };
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error('Die Datei ist keine gültige Datensicherung (weder JSON noch ZIP).');
    }
    if (parsed.format !== 'pr-assistent-sicherung' || !parsed.manifest || !parsed.data) throw new Error('Die JSON-Datei ist keine Datensicherung des Medien- und PR-Assistenten.');
    manifest = parsed.manifest;
    data = parsed.data;
  }
  if (manifest.app !== 'heimat-und-werte-assistent') throw new Error('Die Datei gehört zu einer anderen Anwendung.');
  if (manifest.schemaVersion > SCHEMA_VERSION) throw new Error(`Die Datei stammt aus einer neueren Programmversion (Schema ${manifest.schemaVersion}). Bitte zuerst die App aktualisieren.`);
  const warnings: string[] = [];
  const clean: Dataset = { users: [], articles: [], contacts: [], media: [], drafts: [], files: [], documents: [], faqs: [], mediaRequests: [], events: [], partners: [], ideas: [], newsPlans: [], socialAccounts: [], vaultMembers: [], gv: [], signatures: [], sigReports: [], portalSettings: [], changelog: [], settings: [], syncHistory: [] };
  for (const key of Object.keys(clean) as (keyof Dataset)[]) {
    const arr = (data as unknown as Record<string, unknown[]>)[key];
    if (arr === undefined) continue;
    if (!Array.isArray(arr)) {
      warnings.push(`Bereich «${key}» ist ungültig und wird übersprungen.`);
      continue;
    }
    let bad = 0;
    for (const r of arr) {
      const err = key === 'settings' || key === 'syncHistory' ? null : checkRecord(key, r);
      if (err) bad++;
      else (clean[key] as unknown[]).push(r);
    }
    if (bad) warnings.push(`${bad} fehlerhafte Datensätze in «${key}» werden übersprungen.`);
  }
  const blobs = new Map<string, Blob>();
  for (const f of clean.files) {
    const inline = (f as unknown as { _blob?: string })._blob;
    delete (f as unknown as { _blob?: string })._blob;
    if (f.purgedAt) continue;
    if (inline) {
      blobs.set(f.id, new Blob([Uint8Array.from(atob(inline), (c) => c.charCodeAt(0))], { type: f.type }));
      continue;
    }
    const zf = zip?.file(`files/${f.id}`);
    if (zf) blobs.set(f.id, new Blob([await zf.async('arraybuffer')], { type: f.type }));
    else if (f.size) warnings.push(`Datei «${f.name}» fehlt in der Sicherung.`);
  }
  return { manifest, data: clean, blobs, warnings };
}

const withBlob = (files: Dataset['files'], blobs: Map<string, Blob>): FileRec[] => files.map((f) => ({ ...f, blob: blobs.get(f.id) ?? new Blob([]) }) as FileRec);

/** Vollständige Wiederherstellung: ersetzt alle Daten (vorher wird ein Wiederherstellungspunkt angelegt). */
export async function restoreBackup(content: ArchiveContent) {
  if (!can('restore')) throw new Error('Nur Administratoren können eine Datensicherung wiederherstellen.');
  await createRestorePoint('Vor Wiederherstellung einer Datensicherung');
  const currentLog = await db.all<ChangeEntry>('changelog');
  const ids = new Set(content.data.changelog.map((e) => e.id));
  const changelog = [...content.data.changelog, ...currentLog.filter((e) => !ids.has(e.id))];
  const currentHistory = await db.all<SyncEntry>('syncHistory');
  await db.replaceStores({
    users: content.data.users,
    articles: content.data.articles,
    contacts: content.data.contacts,
    media: content.data.media,
    drafts: content.data.drafts,
    files: withBlob(content.data.files, content.blobs),
    documents: content.data.documents,
    faqs: content.data.faqs,
    mediaRequests: content.data.mediaRequests,
    events: content.data.events,
    partners: content.data.partners,
    ideas: content.data.ideas,
    newsPlans: content.data.newsPlans,
    socialAccounts: content.data.socialAccounts,
    vaultMembers: content.data.vaultMembers,
    gv: content.data.gv,
    signatures: content.data.signatures,
    sigReports: content.data.sigReports,
    portalSettings: content.data.portalSettings,
    changelog,
    syncHistory: [...currentHistory, ...content.data.syncHistory.filter((h) => !currentHistory.some((c) => c.id === h.id))],
    conflicts: [],
  });
  if (content.data.settings.length) await db.bulkPut('settings', content.data.settings);
  const entry: SyncEntry = { id: uuid(), at: nowIso(), kind: 'restore', peerDeviceId: content.manifest.deviceId, peerDeviceName: content.manifest.deviceName, userName: session.user?.name, added: 0, updated: 0, unchanged: 0, conflicts: 0, duplicates: 0 };
  await db.put('syncHistory', entry);
  await log('system', { id: entry.id, title: 'Datensicherung wiederhergestellt' }, 'wiederherstellung', undefined, undefined, `Sicherung vom ${content.manifest.createdAt} (${content.manifest.deviceName})`);
}

/** Synchronisation: führt importierte Daten mit den lokalen zusammen, ohne unkontrolliert zu überschreiben. */
export async function importSync(content: ArchiveContent, fileName?: string) {
  if (!can('import')) throw new Error('Für den Import fehlt Ihnen die Berechtigung.');
  if (content.manifest.deviceId === deviceId()) throw new Error('Diese Datei wurde auf diesem Computer erstellt. Bitte die Datei des anderen Computers wählen.');
  await createRestorePoint(`Vor Synchronisation mit «${content.manifest.deviceName}»`);
  const local: Partial<Record<SyncStore, Rec[]>> = {};
  const remote: Partial<Record<SyncStore, Rec[]>> = {};
  for (const s of SYNC_STORES) {
    local[s] = (await db.all<Rec>(s)).map((r) => (s === 'files' ? stripBlob(r) : r));
    remote[s] = (content.data[s] as unknown as Rec[]) ?? [];
  }
  const baseKey = `syncBase:${content.manifest.deviceId}`;
  const base = await getSetting<Record<string, string>>(baseKey, {});
  const localLog = await db.all<ChangeEntry>('changelog');
  const exportBase = await getSetting<Record<string, string>>('exportBase', {});
  const res = merge(local, remote, base, localLog, content.data.changelog, [exportBase]);

  for (const [store, recs] of Object.entries(res.toWrite) as [SyncStore, Rec[]][]) {
    const out = store === 'files' ? recs.map((r) => ({ ...r, blob: content.blobs.get(r.id) ?? new Blob([]) })) : recs;
    await db.bulkPut(store, out);
  }
  await db.bulkPut('changelog', res.newChangelog);
  const conflicts: Conflict[] = res.conflicts.map((c) => ({
    id: uuid(),
    at: nowIso(),
    store: c.store,
    recordId: c.remote.id,
    kind: c.action === 'duplicate-conflict' ? 'duplikat' : 'änderung',
    local: c.local ? stripBlob(c.local) : null,
    remote: stripBlob(c.remote),
    peerDeviceName: content.manifest.deviceName,
    resolvedAt: null,
  }));
  await db.bulkPut('conflicts', conflicts);
  await setSetting(baseKey, res.base);
  const entry: SyncEntry = {
    id: uuid(),
    at: nowIso(),
    kind: 'import',
    peerDeviceId: content.manifest.deviceId,
    peerDeviceName: content.manifest.deviceName,
    userName: session.user?.name,
    fileName,
    ...res.stats,
  };
  await db.put('syncHistory', entry);
  await log('system', { id: entry.id, title: `Synchronisation mit ${content.manifest.deviceName}` }, 'zusammengeführt', undefined, undefined, `${res.stats.added} neu, ${res.stats.updated} aktualisiert, ${res.stats.conflicts} Konflikte, ${res.stats.duplicates} Duplikate`);
  return res.stats;
}

function stripBlob(r: Rec): Rec {
  const { blob: _b, ...rest } = r as Rec & { blob?: unknown };
  void _b;
  return rest as Rec;
}

/** Export für Synchronisation; merkt sich den exportierten Stand als gemeinsame Basis für alle Partner. */
export async function exportSync() {
  const res = await buildArchive('sync');
  const local: Partial<Record<SyncStore, Rec[]>> = {};
  for (const s of SYNC_STORES) local[s] = (await db.all<Rec>(s)).map((r) => (s === 'files' ? stripBlob(r) : r));
  // Der exportierte Stand gilt als gemeinsamer Stand, sobald der andere Computer ihn importiert hat.
  const exportedBase = baseFromRecords(local);
  await setSetting('exportBase', exportedBase);
  const entry: SyncEntry = { id: uuid(), at: nowIso(), kind: 'export', userName: session.user?.name, added: 0, updated: 0, unchanged: Object.keys(exportedBase).length, conflicts: 0, duplicates: 0, fileName: res.name };
  await db.put('syncHistory', entry);
  return res;
}

export async function exportBackup() {
  const res = await buildBackupJson();
  await setSetting('lastBackupAt', nowIso());
  const entry: SyncEntry = { id: uuid(), at: nowIso(), kind: 'backup', userName: session.user?.name, added: 0, updated: 0, unchanged: Object.values(res.manifest.counts).reduce((a, b) => a + b, 0), conflicts: 0, duplicates: 0, fileName: res.name };
  await db.put('syncHistory', entry);
  return res;
}

/** Löst einen Konflikt: lokale Fassung behalten, importierte übernehmen oder beide behalten. */
export async function resolveConflict(c: Conflict, choice: 'lokal' | 'import' | 'beide') {
  if (!can('edit')) throw new Error('Für diese Aktion fehlt Ihnen die Berechtigung.');
  const now = nowIso();
  if (c.peerDeviceName === 'kDrive') {
    // Konflikt beim Speichern auf dem kDrive: «remote» ist bereits lokal übernommen, «local» war die eigene Fassung.
    if (choice === 'lokal' && c.local) {
      const next = { ...c.local, updatedAt: now };
      await db.put(c.store, await reattachBlob(c, next));
      await log(c.store, next, 'konflikt gelöst', c.remote, next, 'Eigene Fassung gespeichert');
    } else if (choice === 'beide' && c.local) {
      const copy = { ...c.local, id: uuid(), createdAt: now, updatedAt: now, title: c.local.title ? `${c.local.title} (meine Fassung)` : c.local.title };
      await db.put(c.store, await reattachBlob(c, copy));
      await log(c.store, copy, 'konflikt gelöst', null, copy, 'Beide Fassungen behalten');
    } else await log(c.store, c.remote, 'konflikt gelöst', undefined, undefined, 'Fassung auf dem kDrive behalten');
    await db.put('conflicts', { ...c, resolvedAt: now, resolution: choice });
    return;
  }
  if (choice === 'import') {
    if (c.kind === 'duplikat' && c.local) {
      const merged = { ...c.remote, id: c.local.id, createdAt: c.local.createdAt as string, updatedAt: now };
      await db.put(c.store, await reattachBlob(c, merged));
      await log(c.store, merged, 'konflikt gelöst', c.local, merged, 'Importierte Fassung übernommen (Duplikat)');
    } else {
      const next = { ...c.remote, updatedAt: now };
      await db.put(c.store, await reattachBlob(c, next));
      await log(c.store, next, 'konflikt gelöst', c.local, next, 'Importierte Fassung übernommen');
    }
  } else if (choice === 'beide') {
    const copy = { ...c.remote, id: uuid(), createdAt: now, updatedAt: now, title: c.remote.title ? `${c.remote.title} (Kopie ${c.peerDeviceName ?? ''})`.trim() : c.remote.title };
    await db.put(c.store, await reattachBlob(c, copy));
    await log(c.store, copy, 'konflikt gelöst', null, copy, 'Beide Fassungen behalten');
  } else if (c.local) {
    // Lokal behalten: Zeitstempel erneuern, damit die lokale Fassung beim nächsten Abgleich als neuer Stand gilt.
    const cur = await db.get<Rec>(c.store, String(c.local.id));
    if (cur) await db.put(c.store, { ...cur, updatedAt: now });
    await log(c.store, c.local, 'konflikt gelöst', undefined, undefined, 'Lokale Fassung behalten');
  }
  await db.put('conflicts', { ...c, resolvedAt: now, resolution: choice });
}

async function reattachBlob(c: Conflict, r: Record<string, unknown>) {
  if (c.store !== 'files') return r;
  const cur = c.local ? await db.get<FileRec>('files', String(c.local.id)) : undefined;
  return { ...r, blob: cur?.blob ?? new Blob([]) };
}
