// Datenmodelle des Medien- und PR-Assistenten.

export type Channel = 'email' | 'linkedin' | 'leserbrief' | 'kommentar';
export const CHANNELS: Channel[] = ['email', 'linkedin', 'leserbrief', 'kommentar'];

export type Role = 'admin' | 'redaktion' | 'lesen';
export type DraftStatus = 'entwurf' | 'bereit' | 'gesendet' | 'veroeffentlicht' | 'erledigt';
export type MediaState = 'offen' | 'nicht_relevant' | 'erledigt';
export type DraftMode = 'vorlage' | 'chat' | 'manuell';

/** Gemeinsame Felder aller synchronisierten Datensätze. */
export interface BaseRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
  /** Papierkorb: gesetzt, wenn gelöscht (wiederherstellbar). */
  deletedAt?: string | null;
  /** Archiv: gesetzt, wenn archiviert. */
  archivedAt?: string | null;
  /** Endgültig gelöscht: Datensatz bleibt als Grabstein für die Synchronisation. */
  purgedAt?: string | null;
}

export interface UserSettings {
  theme?: 'system' | 'light' | 'dark';
  density?: 'normal' | 'kompakt';
  fontScale?: number;
  columns?: Record<string, string[]>;
  /** E-Mail-Signatur (bereinigtes HTML, Bilder als Data-URL) */
  signatureHtml?: string;
}

export interface User extends BaseRecord {
  name: string;
  email?: string;
  avatar?: string | null; // Data-URL, verkleinert
  role: Role;
  /** Freigegebene Bereiche (vom Helfer verwaltet). Leer/fehlend = alle. */
  areas?: Area[];
  settings: UserSettings;
}

export type Area = 'kommunikation' | 'initiative' | 'medienanfragen' | 'tournee' | 'innovation' | 'bildgenerator' | 'daten';
export const AREA_LABEL: Record<Area, string> = {
  kommunikation: 'Kommunikation (E-Mail, LinkedIn, Leserbriefe, Kommentare, Medien)',
  initiative: 'Grundrechtsinitiative, Strategie, Initiative',
  medienanfragen: 'Medienanfragen',
  tournee: 'Schweizer Tournee',
  innovation: 'Innovation',
  bildgenerator: 'Bildgenerator',
  daten: 'Daten (Artikel, Kontakte, Statistik)',
};

export interface Article extends BaseRecord {
  title: string;
  body: string;
  url?: string;
  publishedAt?: string | null;
  tags: string[];
  /** Herkunft: Datei im Quellenordner «Grundpositionen» (wird dort gepflegt) */
  sourceFile?: string;
  sourceMtime?: number;
  /** Version des Einlesens (neu einlesen bei Verbesserungen). */
  sourceParser?: number;
}

export interface Contact extends BaseRecord {
  name: string;
  email: string;
  group: string;
  notes?: string;
  active: boolean;
  organisation?: string;
  /** Herkunft: Excel-Liste im Quellenordner «E-Mail-Versand-Liste» (wird dort gepflegt) */
  sourceFile?: string;
}

export interface MediaItem extends BaseRecord {
  url: string;
  title: string;
  source: string;
  publishedAt?: string | null;
  snippet?: string;
  query?: string;
  origin: 'bing' | 'google' | 'manuell' | 'import';
  /** Bearbeitungsstand pro Menü (Leserbrief / Kommentar). */
  state: { leserbrief: MediaState; kommentar: MediaState };
  redaktionEmail?: string;
}

export interface Draft extends BaseRecord {
  channel: Channel;
  title: string;
  body: string;
  salutation: string;
  closing: string;
  sender: string;
  subject?: string;
  articleIds: string[];
  mediaId?: string | null;
  recipientIds: string[];
  recipientEmail?: string;
  limit: number;
  imageFileId?: string | null;
  status: DraftStatus;
  mode: DraftMode;
  sentAt?: string | null;
  sentTo?: string[];
  ownerId?: string;
  /** E-Mail-Signatur anfügen (Standard: ja) */
  signature?: boolean;
}

export interface FileRec extends BaseRecord {
  name: string;
  type: string;
  size: number;
  blob: Blob;
  refStore?: string;
  refId?: string;
  /** Art: Anhang, Referenzbild, generiertes Bild */
  kind?: 'anhang' | 'referenz' | 'generiert';
  /** Motivbeschreibung / Bildauftrag bei generierten Bildern */
  prompt?: string;
  motif?: string;
  notes?: string;
}

/** Zentral gepflegte Texte (Argumentation, Initiativtext, Informationen). Ein Datensatz je Schlüssel. */
export interface Doc extends BaseRecord {
  key: string;
  title: string;
  body: string; // einfaches Markdown
  sourceUrl?: string;
  fetchedAt?: string | null;
}

export interface Faq extends BaseRecord {
  question: string;
  answer: string;
  category: string;
  order: number;
}

export type RequestStatus = 'neu' | 'in_bearbeitung' | 'beantwortet' | 'abgelehnt';
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { neu: 'Neu', in_bearbeitung: 'In Bearbeitung', beantwortet: 'Beantwortet', abgelehnt: 'Abgelehnt' };

export interface MediaRequest extends BaseRecord {
  medium: string;
  journalist: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  receivedAt: string | null;
  deadline: string | null;
  status: RequestStatus;
  assigneeId?: string | null;
  notes: string;
  origin: 'email' | 'manuell';
  messageId?: string;
}

export interface Partner extends BaseRecord {
  organisation: string;
  contactPerson: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  info: string;
}

export interface TourEvent extends BaseRecord {
  name: string;
  location: string;
  date: string; // JJJJ-MM-TT
  time: string; // HH:MM
  partnerIds: string[];
  notes: string;
  status: 'geplant' | 'bestaetigt' | 'durchgefuehrt' | 'abgesagt';
}
export const EVENT_STATUS_LABEL: Record<TourEvent['status'], string> = { geplant: 'Geplant', bestaetigt: 'Bestätigt', durchgefuehrt: 'Durchgeführt', abgesagt: 'Abgesagt' };

export type IdeaRating = 'offen' | 'weiterverfolgen' | 'verwerfen';
export const IDEA_RATING_LABEL: Record<IdeaRating, string> = { offen: 'Offen', weiterverfolgen: 'Weiterverfolgen', verwerfen: 'Verwerfen' };

export interface Idea extends BaseRecord {
  title: string;
  description: string;
  category: string;
  rating: IdeaRating;
  score: number; // 0–5 Sterne
  notes: string;
  origin: 'chat' | 'manuell';
  prompt?: string;
}

export type ChangeAction =
  | 'erstellt'
  | 'geändert'
  | 'gelöscht'
  | 'wiederhergestellt'
  | 'archiviert'
  | 'dearchiviert'
  | 'endgültig gelöscht'
  | 'importiert'
  | 'zusammengeführt'
  | 'gesendet'
  | 'veröffentlicht'
  | 'rückgängig'
  | 'wiederholt'
  | 'konflikt gelöst'
  | 'wiederherstellung';

export interface ChangeEntry {
  id: string;
  at: string;
  userId?: string;
  userName?: string;
  store: string;
  recordId: string;
  recordLabel: string;
  action: ChangeAction;
  before?: unknown;
  after?: unknown;
  note?: string;
  deviceId?: string;
}

export interface Setting {
  id: string;
  value: unknown;
}

export interface SyncEntry {
  id: string;
  at: string;
  kind: 'export' | 'import' | 'backup' | 'restore';
  peerDeviceId?: string;
  peerDeviceName?: string;
  userName?: string;
  added: number;
  updated: number;
  unchanged: number;
  conflicts: number;
  duplicates: number;
  fileName?: string;
}

export interface Conflict {
  id: string;
  at: string;
  store: SyncStore;
  recordId: string;
  kind: 'änderung' | 'duplikat';
  local: Record<string, unknown> | null;
  remote: Record<string, unknown>;
  peerDeviceName?: string;
  resolvedAt?: string | null;
  resolution?: 'lokal' | 'import' | 'beide';
}

export interface RestorePoint {
  id: string;
  at: string;
  reason: string;
  userName?: string;
  data: Dataset;
  counts: Record<string, number>;
}

/** Tabellen, die zwischen Geräten synchronisiert werden. */
export const SYNC_STORES = ['users', 'articles', 'contacts', 'media', 'drafts', 'files', 'documents', 'faqs', 'mediaRequests', 'events', 'partners', 'ideas'] as const;
export type SyncStore = (typeof SYNC_STORES)[number];

export interface Dataset {
  users: User[];
  articles: Article[];
  contacts: Contact[];
  media: MediaItem[];
  drafts: Draft[];
  files: Omit<FileRec, 'blob'>[];
  documents: Doc[];
  faqs: Faq[];
  mediaRequests: MediaRequest[];
  events: TourEvent[];
  partners: Partner[];
  ideas: Idea[];
  changelog: ChangeEntry[];
  settings: Setting[];
  syncHistory: SyncEntry[];
}

export interface Manifest {
  app: 'heimat-und-werte-assistent';
  appVersion: string;
  schemaVersion: number;
  kind: 'backup' | 'sync' | 'export';
  createdAt: string;
  deviceId: string;
  deviceName: string;
  userName?: string;
  counts: Record<string, number>;
}

export const CHANNEL_LABEL: Record<Channel, string> = {
  email: 'News-E-Mail',
  linkedin: 'LinkedIn',
  leserbrief: 'Leserbrief',
  kommentar: 'Kommentar',
};

export const STATUS_LABEL: Record<DraftStatus, string> = {
  entwurf: 'Entwurf',
  bereit: 'Bereit',
  gesendet: 'Gesendet',
  veroeffentlicht: 'Veröffentlicht',
  erledigt: 'Erledigt',
};

export const MEDIA_STATE_LABEL: Record<MediaState, string> = {
  offen: 'Offen',
  nicht_relevant: 'Nicht relevant',
  erledigt: 'Erledigt',
};

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrator',
  redaktion: 'Redaktion',
  lesen: 'Nur lesen',
};

/** Standard-Limits und erlaubte Bereiche (in 100er-Schritten). */
export const LIMITS: Record<Channel, { def: number; min: number; max: number }> = {
  email: { def: 1000, min: 500, max: 3000 },
  linkedin: { def: 500, min: 100, max: 3000 },
  leserbrief: { def: 2000, min: 500, max: 3000 },
  kommentar: { def: 600, min: 100, max: 3000 },
};
