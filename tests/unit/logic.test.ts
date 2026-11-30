import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTemplate, cleanPastedAnswer, countChars, fitToLimit, segments, sentences, stripMarkup, toHtml, toLinkedInText, unicodeBold } from '../../src/lib/compose';
import { parseCsv, rowsToObjects, toCsv } from '../../src/lib/csv';
import { merge, baseFromRecords, type Rec } from '../../src/lib/merge';
import { fmtDate, fmtDateTime, guillemets, hash, normalizeUrl, parseDate, stableStringify, swissify } from '../../src/lib/util';
import { checkRecord, isEmail, validateArticle, validateContact, validateLimit } from '../../src/lib/validate';
import { byChannel, filterDrafts, kpis, emptyFilter, limitUsage } from '../../src/lib/stats';
import type { Article, Draft, MediaItem } from '../../src/lib/types';
import { cleanPdfLines } from '../../src/lib/sources';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T0 = '2026-11-01T10:00:00.000Z';

// ---------- Text und Zeichenzählung ----------
test('Markierungen zählen nicht zum Limit', () => {
  assert.equal(stripMarkup('Das ist **wichtig** und [[zentral]].'), 'Das ist wichtig und zentral.');
  assert.equal(countChars({ channel: 'kommentar', body: '**abc** [[de]]', salutation: '', closing: '', sender: '' }), 6);
});

test('Anrede, Gruss und Absender zählen bei E-Mail mit', () => {
  const d = { channel: 'email' as const, body: 'Text', salutation: 'Hallo', closing: 'Gruss', sender: 'Max' };
  assert.equal(countChars(d), 'Hallo\n\nText\n\nGruss\n\nMax'.length);
  assert.equal(countChars({ ...d, channel: 'linkedin' }), 4);
});

test('Segmente und HTML: fett und blau', () => {
  const s = segments('a **b** [[c]] d');
  assert.deepEqual(
    s.map((x) => [x.text, x.bold, x.blue]),
    [
      ['a ', false, false],
      ['b', true, false],
      [' ', false, false],
      ['c', true, true],
      [' d', false, false],
    ],
  );
  const html = toHtml('Erster **Satz**.\n\n[[Schlüssel]] <script>');
  assert.match(html, /<p>Erster <strong>Satz<\/strong>\.<\/p>/);
  assert.match(html, /color:#045cb4/);
  assert.match(html, /&lt;script&gt;/);
});

test('LinkedIn: Fett als Unicode, keine Farbe, keine Markierungen', () => {
  assert.equal(unicodeBold('Ab1'), '𝗔𝗯𝟭');
  const t = toLinkedInText('Hallo **Welt** und [[Schweiz]]');
  assert.ok(!t.includes('**') && !t.includes('[['));
  assert.ok(t.startsWith('Hallo 𝗪𝗲𝗹𝘁'));
});

test('Kürzen auf Limit am Satzende', () => {
  const d = { channel: 'kommentar' as const, body: 'Erster Satz ist da. Zweiter Satz folgt hier. Dritter Satz kommt noch.', salutation: '', closing: '', sender: '' };
  const cut = fitToLimit(d, 45);
  assert.ok(countChars({ ...d, body: cut }) <= 45, cut);
  assert.ok(cut.endsWith('.'));
});

test('Eingefügte Chat-Antwort wird bereinigt (Codeblock, ss, Guillemets)', () => {
  const t = cleanPastedAnswer('```\nDie Straße ist "wichtig".\n```');
  assert.equal(t, 'Die Strasse ist «wichtig».');
});

const article = (title: string, body: string): Article => ({ id: ID(1), createdAt: T0, updatedAt: T0, title, body, tags: [] });
const BODY =
  'Die dynamische Rechtsübernahme verändert die direkte Demokratie in der Schweiz grundlegend. ' +
  'Das Vertragspaket mit der EU bindet unser Land an künftiges Recht, das wir heute noch nicht kennen. ' +
  'Viele Bürgerinnen und Bürger wissen nicht, welche Folgen die Bilaterale III für ihre Mitbestimmung haben. ' +
  'Unsere Heimat lebt von Werten wie Eigenverantwortung, Neutralität und Föderalismus. ' +
  'Wer die Souveränität aufgibt, gibt auch die Kontrolle über die eigene Zukunft ab.';

test('Vorlage ohne KI: nur Sätze aus eigenen Artikeln, im Limit, mit Hervorhebungen', () => {
  const body = buildTemplate({ channel: 'kommentar', articles: [article('A', BODY)], media: null, topics: ['dynamische Rechtsübernahme'], limit: 300, salutation: '', closing: '', sender: '' });
  assert.ok(body.length > 0);
  assert.ok(countChars({ channel: 'kommentar', body, salutation: '', closing: '', sender: '' }) <= 300);
  assert.equal((body.match(/\[\[/g) ?? []).length, 1, 'genau ein Schlüsselsatz');
  const src = sentences(BODY);
  for (const s of sentences(stripMarkup(body))) assert.ok(src.includes(s), `Satz nicht aus Artikel: ${s}`);
});

test('Vorlage Leserbrief nennt den Medienartikel', () => {
  const media = { title: 'Bundesrat informiert', source: 'NZZ', publishedAt: T0 } as MediaItem;
  const body = buildTemplate({ channel: 'leserbrief', articles: [article('A', BODY)], media, topics: [], limit: 2000, salutation: 'Sehr geehrte Damen und Herren', closing: 'Freundliche Grüsse', sender: 'X' });
  assert.match(body, /^Zum Artikel «Bundesrat informiert» \(NZZ, 01\.11\.2026\):/);
});

// ---------- Formate ----------
test('Schweizer Datums- und Zeitformat', () => {
  const iso = new Date(2026, 10, 5, 7, 3).toISOString();
  assert.equal(fmtDate(iso), '05.11.2026');
  assert.equal(fmtDateTime(iso), '05.11.2026 07:03');
  assert.equal(parseDate('05.11.2026'), new Date(2026, 10, 5).toISOString());
  assert.equal(parseDate('31.02.2026'), null);
  assert.equal(fmtDate(null), '–');
});

test('Schweizer Rechtschreibung und Guillemets', () => {
  assert.equal(swissify('Grüße, Straße'), 'Grüsse, Strasse');
  assert.equal(guillemets('Er sagte "Ja" und „Nein“.'), 'Er sagte «Ja» und «Nein».');
});

test('URL-Normalisierung für Duplikaterkennung', () => {
  assert.equal(normalizeUrl('https://www.nzz.ch/a/b/?utm_source=x#top'), normalizeUrl('https://nzz.ch/a/b'));
});

test('Stabiler Hash unabhängig von Schlüsselreihenfolge', () => {
  assert.equal(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
  assert.equal(hash(stableStringify({ a: 1, b: 2 })), hash(stableStringify({ b: 2, a: 1 })));
});

test('CSV: Hin- und Rückweg mit Semikolon, Anführungszeichen und Umbruch', () => {
  const csv = toCsv(
    [
      { name: 'Müller; Hans', email: 'h@x.ch', notes: 'Zeile 1\n"Zitat"' },
      { name: 'Eva', email: 'e@x.ch', notes: '' },
    ],
    [
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'E-Mail' },
      { key: 'notes', label: 'Bemerkung' },
    ],
  );
  const rows = parseCsv(csv);
  assert.deepEqual(rows[1], ['Müller; Hans', 'h@x.ch', 'Zeile 1\n"Zitat"']);
  const { items, missing } = rowsToObjects(rows, { name: ['name'], email: ['e-mail'], group: ['gruppe'] });
  assert.equal(items.length, 2);
  assert.deepEqual(missing, ['group']);
  assert.throws(() => parseCsv('a;"b\nc'), /Anführungszeichen/);
});

// ---------- Validierung ----------
test('Validierung', () => {
  assert.ok(isEmail('a.b@c.ch'));
  assert.ok(!isEmail('a@b'));
  assert.ok(validateContact({ name: '', email: 'x' }).name);
  assert.ok(validateContact({ name: 'A', email: 'x' }).email);
  assert.deepEqual(validateContact({ name: 'A', email: 'a@b.ch' }), {});
  assert.ok(validateArticle({ title: 'T', body: 'kurz' }).body);
  assert.ok(validateLimit('linkedin', 100));
  assert.ok(!validateLimit('email', 100));
  assert.ok(!validateLimit('email', 550));
  assert.equal(checkRecord('contacts', { id: 'x' }), 'fehlende oder ungültige ID (UUID)');
  assert.equal(checkRecord('contacts', { id: ID(1), createdAt: T0, updatedAt: T0, name: 'A', email: 'a@b.ch' }), null);
});

// ---------- Synchronisation ----------
const rec = (n: number, extra: Record<string, unknown> = {}): Rec => ({ id: ID(n), createdAt: T0, updatedAt: T0, name: `K${n}`, email: `k${n}@x.ch`, ...extra }) as Rec;

test('Sync: neue Datensätze werden ergänzt, gleiche bleiben', () => {
  const r = merge({ contacts: [rec(1)] }, { contacts: [rec(1), rec(2)] }, {}, [], []);
  assert.equal(r.stats.added, 1);
  assert.equal(r.stats.unchanged, 1);
  assert.equal(r.toWrite.contacts?.[0].id, ID(2));
});

test('Sync: nur entfernt geändert → übernehmen; nur lokal geändert → behalten', () => {
  const base = baseFromRecords({ contacts: [rec(1), rec(2)] });
  const local = [rec(1), rec(2, { name: 'lokal neu', updatedAt: '2026-11-02T00:00:00.000Z' })];
  const remote = [rec(1, { name: 'fern neu', updatedAt: '2026-11-02T00:00:00.000Z' }), rec(2)];
  const r = merge({ contacts: local }, { contacts: remote }, base, [], []);
  assert.equal(r.stats.updated, 1);
  assert.equal(r.toWrite.contacts?.length, 1);
  assert.equal(r.toWrite.contacts?.[0].name, 'fern neu');
  assert.equal(r.stats.conflicts, 0);
});

test('Sync: beidseitig geändert → Konflikt, nichts wird überschrieben', () => {
  const base = baseFromRecords({ contacts: [rec(1)] });
  const r = merge({ contacts: [rec(1, { name: 'A' })] }, { contacts: [rec(1, { name: 'B' })] }, base, [], []);
  assert.equal(r.stats.conflicts, 1);
  assert.equal(r.toWrite.contacts, undefined);
});

test('Sync: zuletzt exportierter Stand gilt als gemeinsame Basis', () => {
  const exported = baseFromRecords({ contacts: [rec(1, { name: 'exportiert' })] });
  const r = merge({ contacts: [rec(1, { name: 'lokal weiter' })] }, { contacts: [rec(1, { name: 'exportiert' })] }, {}, [], [], [exported]);
  assert.equal(r.stats.conflicts, 0);
  assert.equal(r.toWrite.contacts, undefined);
});

test('Sync: Duplikat mit anderer ID wird erkannt', () => {
  const same = merge({ contacts: [rec(1)] }, { contacts: [rec(9, { name: 'K1', email: 'K1@x.ch'.toLowerCase() })] }, {}, [], []);
  assert.equal(same.stats.duplicates, 1);
  assert.equal(same.stats.added, 0);
  const diff = merge({ contacts: [rec(1)] }, { contacts: [rec(9, { name: 'Anders', email: 'k1@x.ch' })] }, {}, [], []);
  assert.equal(diff.stats.conflicts, 1);
});

test('Sync: Löschung (Papierkorb) wird übertragen', () => {
  const base = baseFromRecords({ contacts: [rec(1)] });
  const r = merge({ contacts: [rec(1)] }, { contacts: [rec(1, { deletedAt: T0 })] }, base, [], []);
  assert.equal(r.toWrite.contacts?.[0].deletedAt, T0);
});

test('Sync: Änderungsprotokolle werden vereinigt, nicht ersetzt', () => {
  const l = [{ id: 'a', at: T0 }] as never[];
  const rr = [{ id: 'a', at: T0 }, { id: 'b', at: T0 }] as never[];
  const r = merge({}, {}, {}, l, rr);
  assert.deepEqual(
    r.newChangelog.map((e: { id: string }) => e.id),
    ['b'],
  );
});

// ---------- Statistik ----------
const draft = (n: number, extra: Partial<Draft>): Draft => ({ id: ID(n), createdAt: T0, updatedAt: T0, channel: 'email', title: '', body: 'x'.repeat(50), salutation: '', closing: '', sender: '', articleIds: [], recipientIds: [], limit: 100, status: 'entwurf', mode: 'manuell', ...extra }) as Draft;

test('Statistik: Filter und Kennzahlen', () => {
  const ds = [draft(1, {}), draft(2, { channel: 'linkedin', status: 'veroeffentlicht' }), draft(3, { deletedAt: T0 })];
  const f = filterDrafts(ds, [], emptyFilter);
  assert.equal(f.length, 2);
  assert.deepEqual(
    byChannel(f).map((b) => b.value),
    [1, 1, 0, 0],
  );
  const k = kpis(f, [], emptyFilter);
  assert.equal(k.sent, 1);
  assert.equal(k.open, 1);
  assert.equal(filterDrafts(ds, [], { ...emptyFilter, channel: 'linkedin' }).length, 1);
  assert.equal(limitUsage(f)[0].value, 50);
});

// ---------- Version 2.1 ----------
import { parseIdeas, renderMarkdown } from '../../src/lib/markdown';
import { mediumFromEmail } from '../../src/lib/requests';
import { toIcs } from '../../src/lib/ics';

test('Sync: Benutzerprofile ohne Konflikt – neuere Fassung gewinnt', () => {
  const older = { ...rec(1), updatedAt: '2026-11-01T10:00:00.000Z', name: 'A' } as Rec;
  const newer = { ...rec(1), updatedAt: '2026-11-02T10:00:00.000Z', name: 'B' } as Rec;
  const r = merge({ users: [older] }, { users: [newer] }, {}, [], []);
  assert.equal(r.stats.conflicts, 0);
  assert.equal(r.toWrite.users?.[0].name, 'B');
  const r2 = merge({ users: [newer] }, { users: [older] }, {}, [], []);
  assert.equal(r2.toWrite.users, undefined);
});

test('Sync: gleicher Text (Initiativtext) auf zwei Computern wird als Duplikat erkannt', () => {
  const a = { ...rec(1), key: 'initiativtext', title: 'Initiativtext', body: 'A' } as Rec;
  const b = { ...rec(2), key: 'initiativtext', title: 'Initiativtext', body: 'B' } as Rec;
  const r = merge({ documents: [a] }, { documents: [b] }, {}, [], []);
  assert.equal(r.stats.added, 0);
  assert.equal(r.stats.conflicts, 1);
});

test('Markdown: sicher und strukturiert', () => {
  const h = renderMarkdown('# Titel\n\nText mit **fett** und <script>x</script>\n\n- eins\n- zwei\n\n1. a\n\n> Zitat\n\n[Link](https://grundrechtsinitiative.ch)');
  assert.match(h, /<h2>Titel<\/h2>/);
  assert.match(h, /<strong>fett<\/strong>/);
  assert.match(h, /&lt;script&gt;/);
  assert.match(h, /<ul>\n<li>eins<\/li>\n<li>zwei<\/li>\n<\/ul>/);
  assert.match(h, /<ol>/);
  assert.match(h, /<blockquote>Zitat<\/blockquote>/);
  assert.match(h, /href="https:\/\/grundrechtsinitiative.ch" target="_blank" rel="noopener noreferrer"/);
  assert.ok(!renderMarkdown('[x](javascript:alert(1))').includes('href'));
});

test('Ideen aus Chat-Antwort zerlegen', () => {
  const ans = `Hier meine Vorschläge:

1. **Grundrechte-Velotour**: Eine Velotour durch alle Kantonshauptorte mit Unterschriftenständen.
Kategorie: Veranstaltung
2. **Erklärvideo in 60 Sekunden**: Kurzes Video für Social Media.
Kategorie: Social Media
3. **Leserbrief-Aktion** – Unterstützende schreiben koordiniert Leserbriefe.`;
  const ideas = parseIdeas(ans);
  assert.equal(ideas.length, 3);
  assert.deepEqual(ideas[0], { title: 'Grundrechte-Velotour', description: 'Eine Velotour durch alle Kantonshauptorte mit Unterschriftenständen.', category: 'Veranstaltung' });
  assert.equal(ideas[1].category, 'Social Media');
  assert.equal(ideas[2].title, 'Leserbrief-Aktion');
});

test('Medium aus Absenderadresse', () => {
  assert.equal(mediumFromEmail('anna@redaktion.nzz.ch'), 'nzz.ch');
  assert.equal(mediumFromEmail('x@srf.ch'), 'srf.ch');
  assert.equal(mediumFromEmail('privat@gmail.com'), '');
});

test('Kalenderdatei (ICS) für die Tournee', () => {
  const ics = toIcs(
    [{ id: ID(5), createdAt: T0, updatedAt: T0, name: 'Infoabend, Bern', location: 'Kornhaus; Saal 1', date: '2027-02-17', time: '18:30', partnerIds: [ID(6)], notes: '', status: 'bestaetigt' }],
    [{ id: ID(6), createdAt: T0, updatedAt: T0, organisation: 'Verein X', contactPerson: '', address: '', phone: '', email: '', website: '', info: '' }],
  );
  assert.match(ics, /BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;TZID=Europe\/Zurich:20270217T183000/);
  assert.ok(ics.includes('SUMMARY:Infoabend\\, Bern'));
  assert.ok(ics.includes('LOCATION:Kornhaus\\; Saal 1'));
  assert.match(ics, /Partner: Verein X/);
  assert.match(ics, /STATUS:CONFIRMED/);
});

// ---------- Quellenordner ----------
test('PDF-Text: Kopf-/Fusszeilen, Seitenzahlen und URLs werden entfernt, Zeilen zusammengefügt', () => {
  const head = 'Grundrechtsinitiative: Verfassungskonformität unter Druck';
  const pages = [1, 2, 3].map((n) => [`30.11.2026, 10:22`, head, n === 1 ? 'Die Grundrechte sind der Kern der' : `Absatz ${n} endet hier.`, n === 1 ? 'Bundesverfassung und müssen geschützt werden.' : `• Punkt ${n}`, 'https://grundrechtsinitiative.ch/x', `${n} von 3`]);
  const r = cleanPdfLines(pages);
  assert.equal(r.title, head);
  assert.ok(r.markdown.startsWith('Die Grundrechte sind der Kern der Bundesverfassung und müssen geschützt werden.'));
  assert.ok(!/von 3|https|10:22/.test(r.markdown));
  assert.ok(r.markdown.includes('- Punkt 2'));
});

test('PDF-Text: kombinierte Fusszeile «1 von 7 30.11.2026, 10:22» wird entfernt', () => {
  const foot = (n: number) => `${n} von 3 30.11.2026, 10:22`;
  const head = 'Grundrechtsinitiative: Verfassungskonformität unter Druck https://grundrechtsinitiative.ch/';
  const r = cleanPdfLines([1, 2, 3].map((n) => [`Absatz ${n} mit Inhalt.`, head, foot(n)]));
  assert.equal(r.markdown, 'Absatz 1 mit Inhalt.\n\nAbsatz 2 mit Inhalt.\n\nAbsatz 3 mit Inhalt.');
});

test('Sätze aus Grundpositionen: Überschriften, Nummern-Präfixe und Quellenangaben werden ausgefiltert', () => {
  const s = sentences('# Grundrechtsinitiative\n\n## Unsere Positionen\n\n1. Grundrechte schützen: Die Grundrechte müssen auch gegenüber Bundesgesetzen durchsetzbar sein.\n\nQuelle: https://example.ch abgerufen am 30.11.2026.');
  assert.ok(s.some((x) => x.startsWith('Die Grundrechte müssen auch gegenüber Bundesgesetzen')));
  assert.ok(!s.some((x) => /Quelle|https|^#|Unsere Positionen$/.test(x)));
});
