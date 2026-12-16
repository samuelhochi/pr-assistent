// Krypto-Bausteine des Passwort-Tresors (Web Crypto API, keine Fremdbibliothek).
// - Inhalte (Passwörter, Wiederherstellungscodes): AES-256-GCM mit dem Tresor-Schlüssel.
// - Tresor-Schlüssel je Mitglied: verschlüsselt mit ECDH P-256 (Einmal-Schlüssel) + HKDF-SHA-256 → AES-256-GCM.
// - Privater Schlüssel des Mitglieds: nur auf dem eigenen Computer, verschlüsselt mit PBKDF2-SHA-256 (600 000 Runden)
//   aus dem Login-Passwort → AES-256-GCM. Das Login-Passwort selbst wird nirgends gespeichert.

export interface Sealed {
  kid: string;
  iv: string;
  ct: string;
}
export interface Wrap {
  epk: JsonWebKey;
  iv: string;
  ct: string;
}

export const PBKDF2_ITERATIONS = 600_000;
const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const randomBytes = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function gcmEncrypt(key: CryptoKey, data: Uint8Array) {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, data as BufferSource);
  return { iv: b64(iv), ct: b64(ct) };
}
async function gcmDecrypt(key: CryptoKey, iv: string, ct: string) {
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: unb64(iv) as BufferSource }, key, unb64(ct) as BufferSource));
}

/** Schlüssel aus dem Login-Passwort (nur zum Entschlüsseln des eigenen privaten Schlüssels). */
export async function deriveKek(password: string, salt: string, iterations = PBKDF2_ITERATIONS) {
  const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt) as BufferSource, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function newKeyPair() {
  const kp = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  return { pub: await subtle().exportKey('jwk', kp.publicKey), priv: kp.privateKey };
}

export async function wrapPrivate(priv: CryptoKey, kek: CryptoKey) {
  return gcmEncrypt(kek, new Uint8Array(await subtle().exportKey('pkcs8', priv)));
}
export async function unwrapPrivate(w: { iv: string; ct: string }, kek: CryptoKey, extractable = false) {
  const raw = await gcmDecrypt(kek, w.iv, w.ct);
  return subtle().importKey("pkcs8", raw as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, extractable, ['deriveBits']);
}

async function sharedKey(priv: CryptoKey, pub: JsonWebKey) {
  const p = await subtle().importKey('jwk', pub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await subtle().deriveBits({ name: 'ECDH', public: p }, priv, 256);
  const hk = await subtle().importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('grundrechtsinitiative-tresor-v1') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Neuer Tresor-Schlüssel (AES-256). */
export async function newDataKey() {
  return subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']) as Promise<CryptoKey>;
}

/** Tresor-Schlüssel für ein Mitglied verschlüsseln (nur dessen privater Schlüssel kann ihn öffnen). */
export async function wrapDataKey(dk: CryptoKey, memberPub: JsonWebKey): Promise<Wrap> {
  const eph = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const k = await sharedKey(eph.privateKey, memberPub);
  const w = await gcmEncrypt(k, new Uint8Array(await subtle().exportKey('raw', dk)));
  return { epk: await subtle().exportKey('jwk', eph.publicKey), ...w };
}
export async function unwrapDataKey(w: Wrap, priv: CryptoKey) {
  const k = await sharedKey(priv, w.epk);
  const raw = await gcmDecrypt(k, w.iv, w.ct);
  return subtle().importKey("raw", raw as BufferSource, { name: "AES-GCM", length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function seal(dk: CryptoKey, kid: string, text: string): Promise<Sealed> {
  return { kid, ...(await gcmEncrypt(dk, enc.encode(text))) };
}
export async function unseal(dk: CryptoKey, s: Sealed) {
  return dec.decode(await gcmDecrypt(dk, s.iv, s.ct));
}

/** Schlüssel-Kennung, chronologisch sortierbar (der älteste bekannte Schlüssel wird zum Verschlüsseln verwendet). */
export const newKid = () => `k${new Date().toISOString().replace(/[-:.TZ]/g, '')}${b64(randomBytes(4)).replace(/[^a-zA-Z0-9]/g, '')}`;
