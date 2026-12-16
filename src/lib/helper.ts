// Verbindung zum lokalen Helfer (127.0.0.1): Anmeldung, Gmail, LinkedIn, Feeds, Medienanfragen, Administration.
// Zugangsdaten liegen nur im Helfer auf dem eigenen Computer, nie in der App oder im Repository.
import { getSetting, setSetting } from './repo';
import type { Area, Role } from './types';

export interface HelperConfig {
  url: string;
  key: string;
}

export const servedByHelper = () => typeof location !== 'undefined' && /^(127\.0\.0\.1|localhost)$/.test(location.hostname);

export async function helperConfig(): Promise<HelperConfig> {
  const url = (await getSetting<string>('helperUrl', servedByHelper() ? location.origin : 'http://127.0.0.1:8765')).replace(/\/$/, '');
  let key = await getSetting<string>('helperKey', '');
  // Wird die App vom Helfer selbst ausgeliefert, holt sie den Schlüssel automatisch.
  if (!key && servedByHelper() && url === location.origin) {
    try {
      const r = await fetch(`${url}/api/bootstrap`);
      if (r.ok) {
        key = ((await r.json()) as { key: string }).key;
        await setSetting('helperKey', key);
      }
    } catch {
      /* Helfer nicht erreichbar */
    }
  }
  return { url, key };
}

/** Verbindung zum Helfer speichern (für die Fassung auf GitHub Pages). */
export async function saveHelperConfig(url: string, key: string) {
  await setSetting('helperUrl', url.trim().replace(/\/$/, '') || 'http://127.0.0.1:8765');
  await setSetting('helperKey', key.trim());
}

// ---------- Sitzung ----------
const SS_KEY = 'hwa.session';
const store = () => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
};
export const sessionToken = () => store()?.getItem(SS_KEY) ?? '';
export const setSessionToken = (t: string | null) => (t ? store()?.setItem(SS_KEY, t) : store()?.removeItem(SS_KEY));
const expiredListeners = new Set<() => void>();
export const onSessionExpired = (fn: () => void) => {
  expiredListeners.add(fn);
  return () => expiredListeners.delete(fn);
};

export class HelperError extends Error {
  constructor(
    message: string,
    public offline = false,
    public status = 0,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<T> {
  const cfg = await helperConfig();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'X-Helper-Key': cfg.key, 'X-Session': sessionToken(), ...(init.headers ?? {}) },
    });
  } catch {
    throw new HelperError('Der lokale Helfer ist nicht erreichbar. Bitte «Helfer starten.bat» ausführen (siehe Hilfe).', true);
  } finally {
    clearTimeout(t);
  }
  let body: { error?: string; code?: string } | null = null;
  try {
    body = await res.json();
  } catch {
    /* leer */
  }
  if (!res.ok) {
    if (res.status === 401 && body?.code === 'session') {
      setSessionToken(null);
      expiredListeners.forEach((f) => f());
    }
    if (res.status === 401 && body?.code === 'key') throw new HelperError('Der Helfer-Schlüssel stimmt nicht. Bitte unter «Verbindung zum lokalen Helfer» den Schlüssel aus dem Helfer-Fenster eintragen.', false, 401);
    throw new HelperError(body?.error || `Der Helfer meldet einen Fehler (${res.status}).`, false, res.status);
  }
  return body as T;
}
const post = <T,>(path: string, data: unknown, timeout?: number) => call<T>(path, { method: 'POST', body: JSON.stringify(data) }, timeout);

// ---------- Anmeldung ----------
export interface Account {
  id: string;
  name: string;
  email: string;
  role: Role;
  areas: Area[] | null;
  locked: boolean;
  mustChange: boolean;
  master: boolean;
  createdAt: string;
  updatedAt: string;
  lastLogin: string | null;
}
export const health = () => call<{ ok: boolean; version: string; ready: boolean; setup: boolean }>('/api/health', {}, 4000);
/** Anmeldung. Beim ersten Öffnen (Einrichtungszugang) kommt «setup» zurück: dann persönliches Konto anlegen. */
export async function login(name: string, email: string, password: string): Promise<Account | 'setup'> {
  const r = await post<{ token: string; user?: Account; setup?: boolean }>('/api/login', { name, email, password });
  setSessionToken(r.token);
  return r.setup ? 'setup' : (r.user as Account);
}
/** Persönliches Konto dieses Computers anlegen (nur direkt nach der Anmeldung mit dem Einrichtungszugang). */
export async function setupAccount(name: string, email: string, password: string) {
  const r = await post<{ token: string; user: Account }>('/api/setup', { name, email, password });
  setSessionToken(r.token);
  return r.user;
}
export const updateProfile = (name: string, email: string) => post<{ user: Account }>('/api/profile', { name, email }).then((r) => r.user);
export const me = () => call<{ user: Account }>('/api/me', {}, 5000).then((r) => r.user);
export const verifyPassword = (password: string) => post<{ ok: boolean }>('/api/verify-password', { password });
export const changePassword = (old: string, next: string) => post<{ user: Account }>('/api/password', { old, new: next }).then((r) => r.user);
export async function logout() {
  try {
    await post('/api/logout', {}, 4000);
  } finally {
    setSessionToken(null);
  }
}

// ---------- Dienste ----------
export interface HelperStatus {
  ok: boolean;
  version: string;
  mail: boolean;
  mailFrom?: string;
  linkedin: boolean;
  facebook?: boolean;
}
export const status = () => call<HelperStatus>('/api/status', {}, 4000);

export interface FeedItem {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  snippet: string;
  origin: 'bing' | 'google';
  sourceUrl?: string | null;
}
export const feeds = (q: string) => call<{ items: FeedItem[]; errors: string[] }>(`/api/feeds?q=${encodeURIComponent(q)}`, {}, 25000);

export interface MailPayload {
  draftId: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  attachments?: { name: string; type: string; b64: string }[];
  test?: boolean;
}
export const sendMail = (p: MailPayload) => post<{ sent: string[]; skipped: string[] }>('/api/mail', p, 120000);

export interface LinkedInPayload {
  draftId: string;
  text: string;
  image?: { type: string; b64: string } | null;
}
export const postLinkedIn = (p: LinkedInPayload) => post<{ id: string; url?: string }>('/api/linkedin', p, 60000);

export interface SiteText {
  url: string;
  title: string;
  markdown: string;
  fetchedAt: string;
}
export const siteText = (path: string) => call<SiteText>(`/api/site?path=${encodeURIComponent(path)}`, {}, 30000);

export interface InboxRequest {
  messageId: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  receivedAt: string | null;
  snippet: string;
  keywords: string[];
}
export const mediaRequestsFromInbox = (days = 30) => call<{ items: InboxRequest[]; keywords: string[] }>(`/api/media-requests?days=${days}`, {}, 90000);

// ---------- Administration ----------
export type ConnName = 'email' | 'linkedin' | 'facebook' | 'openai';
export type Connections = Record<ConnName, { configured: boolean; account: string | null; mode?: string }>;
export const adminConnections = () => call<Connections>('/api/admin/connections');
export const adminTest = (name: ConnName) => post<{ ok: boolean; message: string }>('/api/admin/test', { name }, 40000);
export type ConfigView = Record<string, { secret: boolean; set: boolean; value: unknown }>;
export const adminConfig = () => call<ConfigView>('/api/admin/config');
export const adminSaveConfig = (patch: Record<string, unknown>) => post<ConfigView>('/api/admin/config', patch);
