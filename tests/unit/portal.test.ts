import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeReport, encodeReport, hashCode, matchGemeinde, newCode, newSalt, normalizeCode, REPORT_BEGIN, type Gemeinde, type ReportEnvelope } from '../../src/lib/portalformat';
import { buildMap, checkReport, reportId, sigId, stepOf, total, totals } from '../../src/lib/portal';
import { isUuid, checkRecord } from '../../src/lib/validate';
import type { Gemeindeverantwortlicher, SignatureCount } from '../../src/lib/types';

const gem = JSON.parse(readFileSync(new URL('../../public/data/gemeinden-2026.json', import.meta.url), 'utf8'));
const names = new Map<number, Gemeinde>(gem.gemeinden.map((g: Gemeinde) => [g.b, g]));
const T0 = '2026-12-22T10:00:00.000Z';

test('Gemeindeverzeichnis 2026: 2113 Gemeinden mit Namen und Kanton, inkl. Fusionen 2025/2026', () => {
  assert.equal(gem.gemeinden.length, 2113);
  assert.equal(names.get(261)?.n, 'Zürich');
  assert.equal(names.get(351)?.k, 'BE');
  assert.deepEqual(names.get(6831), { b: 6831, n: 'Moutier', k: 'JU' }, 'Moutier ist seit 2026 im Kanton Jura');
  assert.equal(names.get(2056)?.n, 'Fétigny-Ménières');
  assert.ok(gem.gemeinden.every((g: Gemeinde) => g.n && /^[A-Z]{2}$/.test(g.k)));
  assert.ok(matchGemeinde(names.get(2056)!, 'fetigny'), 'Suche ohne Akzente');
  assert.ok(matchGemeinde(names.get(261)!, 'zh') && matchGemeinde(names.get(261)!, '261'));
});

test('Karte: alle Gemeinden werden zu SVG-Pfaden, Kantone und Seen vorhanden', () => {
  const topo = JSON.parse(readFileSync(new URL('../../public/data/ch-2026.json', import.meta.url), 'utf8'));
  const m = buildMap(topo);
  assert.equal(m.gemeinden.length, 2113);
  assert.equal(m.kantone.length, 26);
  assert.ok(m.seen.length > 10);
  assert.ok(m.gemeinden.every((g) => g.d.startsWith('M') && g.cx > 0 && g.cy > 0 && g.cx < m.width && g.cy < m.height));
  const zh = m.gemeinden.find((g) => g.bfs === 261)!;
  const ge = m.gemeinden.find((g) => g.bfs === 6621)!; // Genève liegt im Südwesten
  assert.ok(ge.cx < zh.cx && ge.cy > zh.cy);
});

test('Zugangscode: Format, Vereinheitlichung, Hash mit Salz', async () => {
  const c = newCode();
  assert.match(c, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(normalizeCode(' abcd-ef23 '), 'ABCDEF23');
  const salt = newSalt();
  const h = await hashCode(c, salt);
  assert.equal(h.length, 64);
  assert.equal(await hashCode(c.toLowerCase().replace('-', ' '), salt), h, 'Gross-/Kleinschreibung und Trennzeichen egal');
  assert.notEqual(await hashCode(c, newSalt()), h, 'anderes Salz, anderer Hash');
});

const env: ReportEnvelope = { v: 1, code: 'ABCDEF23', email: 'hans@example.ch', name: 'Hans Sammler', phone: '079 123 45 67', street: 'Dorfstrasse 1', zip: '8400', city: 'Winterthur', note: 'Stand nach dem Markt', at: T0, gemeinden: [{ b: 230, g: 120, e: 40, bg: 20 }, { b: 261, g: 5, e: 0, bg: 0 }] };

test('Meldung: E-Mail-Text hin und zurück, robust gegen Zeilenumbrüche und Zitatzeichen', () => {
  const text = encodeReport(env, names);
  assert.match(text, /Winterthur \(ZH\): 120 \/ 40 \/ 20/);
  assert.ok(text.includes(REPORT_BEGIN));
  assert.deepEqual(decodeReport(text), env);
  // E-Mail-Programm zitiert und bricht Zeilen anders um
  const quoted = text.split('\n').map((l) => `> ${l}`).join('\r\n');
  assert.deepEqual(decodeReport(quoted), env);
  const rewrapped = text.replace(/^([A-Za-z0-9+/=]{30})([A-Za-z0-9+/=]+)$/gm, '$1\n  $2');
  assert.notEqual(rewrapped, text);
  assert.deepEqual(decodeReport(rewrapped), env);
  assert.equal(decodeReport('Hallo, anbei meine Zahlen: 120'), null);
  const lines = text.split('\n');
  const k = lines.indexOf(REPORT_BEGIN) + 1;
  lines[k] = 'x'.repeat(lines[k].length);
  assert.equal(decodeReport(lines.join('\n')), null, 'veränderter Inhalt wird nicht gelesen');
  // ungültige Zahlen werden abgelehnt
  const bad = encodeReport({ ...env, gemeinden: [{ b: 230, g: -5, e: 0, bg: 0 }] }, names);
  assert.equal(decodeReport(bad), null);
});

const gv = (o: Partial<Gemeindeverantwortlicher>): Gemeindeverantwortlicher => ({ id: '00000000-0000-4000-8000-000000000001', createdAt: T0, updatedAt: T0, name: 'Hans Sammler', email: 'hans@example.ch', gemeinden: [230], ...o });

test('Prüfung der Meldung: Person, Absender, Code und Zuordnung', async () => {
  const salt = newSalt();
  const hans = gv({ codeSalt: salt, codeHash: await hashCode('ABCD-EF23', salt) });
  const maria = gv({ id: '00000000-0000-4000-8000-000000000002', name: 'Maria', email: 'maria@example.ch', gemeinden: [261] });
  let r = await checkReport({ ...env, gemeinden: [{ b: 230, g: 1, e: 0, bg: 0 }] }, 'HANS@example.ch', [hans, maria], names);
  assert.deepEqual(r.reasons, []);
  assert.equal(r.gv?.id, hans.id);
  r = await checkReport(env, 'hans@example.ch', [hans, maria], names);
  assert.match(r.reasons.join(' '), /Zürich ist bereits Maria zugeordnet/);
  r = await checkReport({ ...env, gemeinden: [] }, 'fremd@example.ch', [hans], names);
  assert.match(r.reasons.join(' '), /Absender fremd@example.ch passt nicht/);
  r = await checkReport({ ...env, code: 'ZZZZZZZZ', gemeinden: [] }, 'hans@example.ch', [hans], names);
  assert.match(r.reasons.join(' '), /Zugangscode stimmt nicht/);
  r = await checkReport({ ...env, gemeinden: [] }, 'hans@example.ch', [gv({})], names);
  assert.match(r.reasons.join(' '), /noch kein Zugangscode/);
  r = await checkReport({ ...env, email: 'niemand@example.ch' }, 'niemand@example.ch', [hans], names);
  assert.equal(r.gv, null);
  r = await checkReport({ ...env, gemeinden: [{ b: 99999, g: 1, e: 0, bg: 0 }] }, 'hans@example.ch', [hans], names);
  assert.match(r.reasons.join(' '), /Unbekannte Gemeindenummer/);
});

test('IDs sind gültige UUIDs (Sicherung) und stabil', () => {
  assert.ok(isUuid(sigId(261)) && isUuid(sigId(6831)));
  assert.equal(sigId(261), sigId(261));
  const a = reportId('<abc@mail.example.ch>');
  assert.ok(isUuid(a), a);
  assert.equal(a, reportId('<abc@mail.example.ch>'));
  assert.notEqual(a, reportId('<abd@mail.example.ch>'));
  const rec = { id: sigId(261), createdAt: T0, updatedAt: T0, bfs: 261, gesammelt: 1, eingereicht: 2, beglaubigt: 3, source: 'manuell' };
  assert.equal(checkRecord('signatures', rec), null);
  assert.ok(checkRecord('signatures', { ...rec, gesammelt: -1 }));
});

test('Auswertung: Summen, Stufen der Karte, Abdeckung', () => {
  const c = (bfs: number, g: number, e: number, b: number) => ({ id: sigId(bfs), createdAt: T0, updatedAt: T0, bfs, gesammelt: g, eingereicht: e, beglaubigt: b, source: 'manuell' }) as SignatureCount;
  const rows = [c(230, 120, 40, 20), c(261, 0, 0, 0), c(351, 10, 0, 5)];
  const t = totals(rows, [gv({ gemeinden: [230, 261] }), gv({ id: 'x', gemeinden: [261, 351] })]);
  assert.deepEqual(t, { gesammelt: 130, eingereicht: 40, beglaubigt: 25, total: 195, gemeindenMitDaten: 2, gemeindenMitGv: 3 });
  assert.equal(total(rows[0]), 180);
  assert.deepEqual([0, 1, 24, 25, 99, 100, 250, 999, 1000, 50000].map(stepOf), [0, 1, 1, 2, 2, 3, 4, 5, 6, 6]);
});

test('Zugangs-E-Mail: Knopf «Zur Melde-Seite» statt Adresse, Textfassung mit Adresse', async () => {
  const { accessMail } = await import('../../src/lib/portal');
  const url = 'https://samuelhochi.github.io/pr-assistent/melden.html';
  const m = accessMail(gv({ name: 'Hans <Sammler>', gemeinden: [230] }), 'ABCD-EF23', url, names);
  assert.match(m.html, />Zur Melde-Seite<\/a>/);
  assert.equal(m.html.split(url).length - 1, 1, 'Adresse nur im Link, nicht als sichtbarer Text');
  assert.ok(!m.html.includes(`>${url}<`));
  assert.ok(m.html.includes('Hans &lt;Sammler&gt;'), 'Namen werden maskiert');
  assert.ok(m.text.includes(url), 'Textfassung behält die Adresse');
  assert.match(m.text, /Zugangscode: ABCD-EF23/);
  assert.match(m.text, /\(Winterthur\)/);
});
