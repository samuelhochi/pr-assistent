// Passwort-Tresor für Social-Media-Accounts. Öffnen nur mit dem eigenen Login-Passwort.
// Ablauf siehe vaultcrypto.ts. Der geöffnete Tresor-Schlüssel liegt nur im Arbeitsspeicher dieses Tabs.
import * as db from './db';
import * as helper from './helper';
import { log, session } from './repo';
import type { SealedValue, VaultMember } from './types';
import { deriveKek, newDataKey, newKeyPair, newKid, PBKDF2_ITERATIONS, randomBytes, b64, seal as sealWith, unseal, unwrapDataKey, unwrapPrivate, wrapDataKey, wrapPrivate } from './vaultcrypto';

interface LocalKey {
  id: string; // Benutzer-ID
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
  pub: JsonWebKey;
}

export type VaultState = 'gesperrt' | 'offen' | 'wartet';
const AUTO_LOCK_MS = 15 * 60 * 1000;

let keys = new Map<string, CryptoKey>();
let state: VaultState = 'gesperrt';
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export const vaultState = () => state;
export const onVaultChange = (f: () => void) => (listeners.add(f), () => listeners.delete(f));
export const knownKids = () => [...keys.keys()];

function touch() {
  if (timer) clearTimeout(timer);
  if (state === 'offen') timer = setTimeout(lock, AUTO_LOCK_MS);
}

export function lock() {
  keys = new Map();
  state = 'gesperrt';
  if (timer) clearTimeout(timer);
  timer = null;
  emit();
}

/** Mitgliedseintrag schreiben – bewusst ohne «Rückgängig», damit Tresor-Schlüssel nie versehentlich verloren gehen. */
async function putMember(rec: Partial<VaultMember> & { id: string }, note: string): Promise<VaultMember> {
  const before = await db.get<VaultMember>('vaultMembers', rec.id);
  const now = new Date().toISOString();
  const next = { ...(before ?? {}), ...rec, createdAt: before?.createdAt ?? now, updatedAt: now, updatedBy: session.user?.id, createdBy: before?.createdBy ?? session.user?.id } as VaultMember;
  await db.put('vaultMembers', next);
  await log('vaultMembers', next as never, before ? 'geändert' : 'erstellt', undefined, undefined, note);
  return next;
}

const sameKey = (a: JsonWebKey, b: JsonWebKey) => a.x === b.x && a.y === b.y;

/**
 * Tresor mit dem Login-Passwort öffnen. `verified`: das Passwort wurde soeben vom Helfer geprüft (Login),
 * sonst wird es hier über den Helfer geprüft (mit Sperre nach Fehlversuchen).
 */
export async function unlock(password: string, verified = false): Promise<VaultState> {
  const u = session.user;
  if (!u) throw new Error('Nicht angemeldet.');
  if (!verified) await helper.verifyPassword(password);
  let local = await db.get<LocalKey>('vaultLocal', u.id);
  let priv: CryptoKey;
  if (local) {
    try {
      priv = await unwrapPrivate(local, await deriveKek(password, local.salt, local.iterations));
    } catch {
      throw new Error('Der Tresor-Schlüssel dieses Computers lässt sich mit diesem Passwort nicht öffnen.');
    }
  } else {
    const kp = await newKeyPair();
    const salt = b64(randomBytes(16));
    const w = await wrapPrivate(kp.priv, await deriveKek(password, salt));
    local = { id: u.id, salt, iterations: PBKDF2_ITERATIONS, ...w, pub: kp.pub };
    await db.put('vaultLocal', local);
    priv = await unwrapPrivate(local, await deriveKek(password, salt));
  }
  // Mitgliedseintrag (synchronisiert): öffentlicher Schlüssel und die für mich verschlüsselten Tresor-Schlüssel
  let me = await db.get<VaultMember>('vaultMembers', u.id);
  if (!me || me.purgedAt || !sameKey(me.pub, local.pub)) {
    me = await putMember({ id: u.id, name: u.name, pub: local.pub, keys: {}, deletedAt: null, purgedAt: null }, 'Zugang zum Passwort-Tresor eingerichtet');
  }
  else if (me.name !== u.name) me = await putMember({ id: u.id, name: u.name }, 'Name im Passwort-Tresor aktualisiert');
  const next = new Map<string, CryptoKey>();
  for (const [kid, w] of Object.entries(me.keys ?? {})) {
    try {
      next.set(kid, await unwrapDataKey(w, priv));
    } catch {
      /* Schlüssel für einen früheren Zugang dieses Kontos – ignorieren */
    }
  }
  if (!next.size) {
    const all = await db.all<VaultMember>('vaultMembers');
    const exists = all.some((m) => !m.purgedAt && Object.keys(m.keys ?? {}).length);
    if (!exists) {
      // Erster Tresor überhaupt: Schlüssel erzeugen und für mich verschlüsseln
      const kid = newKid();
      const dk = await newDataKey();
      const w = await wrapDataKey(dk, local.pub);
      await putMember({ ...me, keys: { [kid]: { ...w, by: u.name, at: new Date().toISOString() } } }, 'Passwort-Tresor angelegt');
      next.set(kid, dk);
    }
  }
  keys = next;
  state = next.size ? 'offen' : 'wartet';
  touch();
  emit();
  return state;
}

/** Nach einem Passwortwechsel den lokalen Schlüssel mit dem neuen Passwort neu verschlüsseln. */
export async function rewrapLocal(oldPw: string, newPw: string) {
  const u = session.user;
  if (!u) return;
  const local = await db.get<LocalKey>('vaultLocal', u.id);
  if (!local) return;
  const exp = await unwrapPrivate(local, await deriveKek(oldPw, local.salt, local.iterations), true).catch(() => null);
  if (!exp) return;
  const salt = b64(randomBytes(16));
  const w = await wrapPrivate(exp, await deriveKek(newPw, salt));
  await db.put('vaultLocal', { ...local, salt, iterations: PBKDF2_ITERATIONS, ...w });
}

/** Ältester bekannter Schlüssel: damit wird verschlüsselt. */
function primary(): [string, CryptoKey] {
  const kid = [...keys.keys()].sort()[0];
  if (!kid) throw new Error('Der Passwort-Tresor ist gesperrt.');
  return [kid, keys.get(kid)!];
}

export async function seal(text: string): Promise<SealedValue | null> {
  if (!text) return null;
  const [kid, k] = primary();
  touch();
  return sealWith(k, kid, text);
}

export async function reveal(s: SealedValue | null | undefined): Promise<string> {
  if (!s) return '';
  const k = keys.get(s.kid);
  if (!k) throw new Error(state === 'offen' ? 'Mit einem anderen Tresor-Schlüssel verschlüsselt – bitte von einer Person mit Zugriff freigeben lassen.' : 'Der Passwort-Tresor ist gesperrt.');
  touch();
  return unseal(k, s);
}

export const canReveal = (s: SealedValue | null | undefined) => !!s && keys.has(s.kid);

/** Mitglieder, denen mindestens ein mir bekannter Schlüssel fehlt. */
export function missingFor(m: VaultMember) {
  return [...keys.keys()].filter((kid) => !m.keys?.[kid]);
}

/** Zugriff für ein anderes Konto freigeben (verschlüsselt die bekannten Tresor-Schlüssel mit dessen öffentlichem Schlüssel). */
export async function grant(m: VaultMember) {
  const u = session.user;
  if (state !== 'offen' || !u) throw new Error('Bitte zuerst den Tresor öffnen.');
  const add: VaultMember['keys'] = {};
  for (const kid of missingFor(m)) add[kid] = { ...(await wrapDataKey(keys.get(kid)!, m.pub)), by: u.name, at: new Date().toISOString() };
  const fresh = (await db.get<VaultMember>('vaultMembers', m.id)) ?? m;
  await putMember({ ...fresh, keys: { ...fresh.keys, ...add } }, `Zugriff freigegeben durch ${u.name}`);
  touch();
}

/** Zugriff entziehen: entfernt die verschlüsselten Schlüssel dieses Kontos (bereits gesehene Passwörter bitte ändern). */
export async function revoke(m: VaultMember) {
  const fresh = (await db.get<VaultMember>('vaultMembers', m.id)) ?? m;
  await putMember({ ...fresh, keys: {} }, 'Zugriff auf den Passwort-Tresor entzogen');
}
