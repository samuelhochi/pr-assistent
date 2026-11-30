// Textlogik: Hervorhebungen, Zeichenzählung, Vorlagen «Ohne KI», Chat-Auftrag (manuell).
import type { Article, Channel, Draft, MediaItem } from './types';
import { escapeHtml, fmtDate, guillemets, swissify } from './util';

/*
 * Hervorhebungen im Text:
 *   **Kernsatz**      → fett
 *   [[Schlüsselsatz]] → fett und blau (pro Text einer)
 * Die Markierungen zählen nicht zum Zeichenlimit.
 */
export const KEY_BLUE = '#045cb4';

export function stripMarkup(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/gs, '$1').replace(/\[\[(.+?)\]\]/gs, '$1');
}

/** Zeichen gemäss Limit-Regel: bei E-Mail und Leserbrief zählen Anrede, Gruss und Absender mit. */
export function countChars(d: Pick<Draft, 'channel' | 'body' | 'salutation' | 'closing' | 'sender'>): number {
  const body = stripMarkup(d.body).trim();
  if (d.channel === 'email' || d.channel === 'leserbrief') {
    const parts = [d.salutation, body, d.closing, d.sender].map((p) => (p ?? '').trim()).filter(Boolean);
    return [...parts.join('\n\n')].length;
  }
  return [...body].length;
}

export interface Segment {
  text: string;
  bold: boolean;
  blue: boolean;
}

export function segments(s: string): Segment[] {
  const out: Segment[] = [];
  const re = /\*\*(.+?)\*\*|\[\[(.+?)\]\]/gs;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false, blue: false });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true, blue: false });
    else out.push({ text: m[2], bold: true, blue: true });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false, blue: false });
  return out;
}

/** HTML für Vorschau und E-Mail (Absätze, fett, blau). */
export function toHtml(s: string, opts: { colors?: boolean } = { colors: true }): string {
  return s
    .split(/\n{2,}/)
    .map((para) => {
      const inner = segments(para)
        .map((seg) => {
          const t = escapeHtml(seg.text).replace(/\n/g, '<br>');
          if (seg.blue && opts.colors) return `<strong style="color:${KEY_BLUE}">${t}</strong>`;
          if (seg.bold) return `<strong>${t}</strong>`;
          return t;
        })
        .join('');
      return `<p>${inner}</p>`;
    })
    .join('\n');
}

export function fullLetter(d: Pick<Draft, 'channel' | 'body' | 'salutation' | 'closing' | 'sender'>): string {
  if (d.channel === 'email' || d.channel === 'leserbrief') {
    return [d.salutation, d.body, d.closing, d.sender].map((p) => (p ?? '').trim()).filter(Boolean).join('\n\n');
  }
  return d.body.trim();
}

// LinkedIn kennt keine Formatierung: Fett wird mit Unicode-Fettschrift (serifenlos) nachgebildet, Farbe entfällt.
const BOLD_UPPER = 0x1d5d4; // 𝗔
const BOLD_LOWER = 0x1d5ee; // 𝗮
const BOLD_DIGIT = 0x1d7ec; // 𝟬
const BOLD_UMLAUT: Record<string, string> = { ä: '𝗮̈', ö: '𝗼̈', ü: '𝘂̈', Ä: '𝗔̈', Ö: '𝗢̈', Ü: '𝗨̈' };
export function unicodeBold(s: string): string {
  return [...s]
    .map((c) => {
      const code = c.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(BOLD_UPPER + code - 65);
      if (code >= 97 && code <= 122) return String.fromCodePoint(BOLD_LOWER + code - 97);
      if (code >= 48 && code <= 57) return String.fromCodePoint(BOLD_DIGIT + code - 48);
      return BOLD_UMLAUT[c] ?? c;
    })
    .join('');
}
export function toLinkedInText(s: string): string {
  return segments(s)
    .map((seg) => (seg.bold ? unicodeBold(seg.text) : seg.text))
    .join('');
}

// ---------- Vorlagen «Ohne KI» (Sätze aus den Grundpositionen) ----------
const STOP = new Set(
  'der die das und oder aber den dem des ein eine einer eines einem einen ist sind war waren wird werden wurde nicht mit von zu zum zur auf für bei aus als auch an in im ins so wie wir ihr sie es er man noch nur schon sich dass da hat haben habe kann können muss müssen soll sollen mehr sehr über unter durch nach vor gegen ohne um bis was wer wenn dann diese dieser dieses jede jeder alle mal doch ja nein dies dort hier heute'.split(
    ' ',
  ),
);

export function words(s: string): string[] {
  return (s.toLowerCase().match(/[a-zäöüéèàç]{3,}/g) ?? []).filter((w) => !STOP.has(w));
}

export function sentences(text: string): string[] {
  return stripMarkup(text)
    .replace(/^#{1,4}\s.*$/gm, ' ') // Überschriften sind keine Sätze
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+[^:\n]{2,60}:\s*/gm, '') // «1. Grundrechte schützen: …» → nur die Aussage
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?»])\s+(?=[A-ZÄÖÜ«„"])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 40 && s.length <= 320 && !/https?:\/\/|www\./i.test(s) && !/^(Quelle|Abruf|Redaktioneller Entwurf)\b/i.test(s));
}

export interface TemplateInput {
  channel: Channel;
  articles: Article[];
  media?: MediaItem | null;
  topics: string[];
  limit: number;
  salutation: string;
  closing: string;
  sender: string;
}

/** Wählt passende Sätze aus den eigenen Artikeln und setzt sie zu einem Entwurf zusammen. */
export function buildTemplate(inp: TemplateInput): string {
  const focus = new Set(words([inp.media?.title ?? '', inp.media?.snippet ?? '', ...inp.topics].join(' ')));
  const pool = inp.articles.flatMap((a, ai) =>
    sentences(a.body).map((s, si) => {
      const w = words(s);
      const overlap = w.filter((x) => focus.has(x)).length;
      return { s, ai, si, score: overlap * 3 + Math.min(w.length, 25) / 25 - si * 0.02 };
    }),
  );
  if (!pool.length) return '';

  const intro = introFor(inp);
  const frame = inp.channel === 'email' || inp.channel === 'leserbrief' ? [inp.salutation, inp.closing, inp.sender].join('\n\n').length + 4 : 0;
  let budget = inp.limit - frame - (intro ? intro.length + 2 : 0) - 10;

  const ranked = [...pool].sort((a, b) => b.score - a.score);
  const chosen: typeof pool = [];
  for (const c of ranked) {
    if (c.s.length + 1 > budget) continue;
    chosen.push(c);
    budget -= c.s.length + 1;
    if (budget < 40) break;
  }
  if (!chosen.length) {
    const shortest = [...pool].sort((a, b) => a.s.length - b.s.length)[0];
    chosen.push({ ...shortest, s: shortest.s.slice(0, Math.max(0, budget)).replace(/\s+\S*$/, '') + ' …' });
  }
  // Schlüsselsatz = bester Treffer, die zwei nächsten werden fett.
  const best = chosen[0];
  const bold = new Set(chosen.slice(1, 3));
  const ordered = [...chosen].sort((a, b) => a.ai - b.ai || a.si - b.si);
  const body = ordered.map((c) => (c === best ? `[[${c.s}]]` : bold.has(c) ? `**${c.s}**` : c.s)).join(' ');
  const text = intro ? `${intro}\n\n${body}` : body;
  return guillemets(swissify(text));
}

function introFor(inp: TemplateInput): string {
  const m = inp.media;
  switch (inp.channel) {
    case 'leserbrief':
      return m ? `Zum Artikel «${m.title}»${m.source ? ` (${m.source}${m.publishedAt ? `, ${fmtDate(m.publishedAt)}` : ''})` : ''}:` : '';
    case 'kommentar':
      return '';
    case 'email':
      return 'ich möchte Ihnen einige zentrale Anliegen der Grundrechtsinitiative weitergeben.';
    case 'linkedin':
      return '';
  }
}

// ---------- Chat-Auftrag (halbautomatisch, manuelles Kopieren) ----------
const CHANNEL_RULE: Record<Channel, string> = {
  email: 'eine persönliche E-Mail an Kontakte',
  linkedin: 'einen kurzen LinkedIn-Beitrag',
  leserbrief: 'einen Leserbrief an die Redaktion zum unten genannten Medienartikel',
  kommentar: 'einen kurzen Online-Kommentar zum unten genannten Medienartikel',
};

export function buildChatPrompt(inp: TemplateInput): string {
  const frameNote =
    inp.channel === 'email' || inp.channel === 'leserbrief'
      ? `Anrede («${inp.salutation}»), Gruss («${inp.closing}») und Absender («${inp.sender}») werden automatisch ergänzt und zählen zum Limit. Schreibe nur den Haupttext, höchstens ${Math.max(100, inp.limit - [inp.salutation, inp.closing, inp.sender].join('\n\n').length - 4)} Zeichen.`
      : `Höchstens ${inp.limit} Zeichen inklusive Leerzeichen.`;
  const media = inp.media
    ? `\n\nMEDIENARTIKEL\nTitel: ${inp.media.title}\nQuelle: ${inp.media.source}${inp.media.publishedAt ? `, ${fmtDate(inp.media.publishedAt)}` : ''}\nAdresse: ${inp.media.url}${inp.media.snippet ? `\nAuszug: ${inp.media.snippet}` : ''}`
    : '';
  const arts = inp.articles.map((a, i) => `--- GRUNDPOSITIONEN ${i + 1}: ${a.title} ---\n${a.body.trim()}`).join('\n\n');
  return `Schreibe ${CHANNEL_RULE[inp.channel]} für die Grundrechtsinitiative auf der Grundlage unserer Grundpositionen unten.

REGELN
- Schweizer Hochdeutsch: «ss» statt «ß», Anführungszeichen als «Guillemets».
- ${frameNote}
- Verwende nur Aussagen, die in den Grundpositionen stehen. Erfinde keine Zahlen, Zitate oder Quellen. Trenne die vorgeschlagene von der geltenden Rechtslage.
- Markiere 2 bis 3 Kernsätze mit **doppelten Sternen** und genau einen Schlüsselsatz mit [[doppelten eckigen Klammern]].
- Gib nur den Text aus, in einem Codeblock, ohne Erklärungen.
- Themen: ${inp.topics.join(', ')}.${media}

${arts}`;
}

export function buildImagePrompt(rules: string, text: string): string {
  return `Erstelle ein Bild für folgenden LinkedIn-Beitrag.

DESIGNREGELN
${rules.trim()}

BEITRAG
${stripMarkup(text).slice(0, 1200)}`;
}

/** Bereinigt eine eingefügte Chat-Antwort (Codeblöcke, Anführungszeichen, ß). */
export function cleanPastedAnswer(s: string): string {
  let t = s.trim();
  const fence = t.match(/```(?:[a-z]*)\n?([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  return guillemets(swissify(t));
}

/** Kürzt einen Text am Satz- oder Wortende auf das Limit (Markierungen bleiben erhalten). */
export function fitToLimit(d: Pick<Draft, 'channel' | 'body' | 'salutation' | 'closing' | 'sender'>, limit: number): string {
  let body = d.body;
  while (countChars({ ...d, body }) > limit && body.length > 0) {
    const cut = body.replace(/\s*[^.!?]*[.!?]?\s*$/, '');
    body = cut.length < body.length ? cut : body.slice(0, -1);
  }
  // offene Markierungen schliessen
  if ((body.match(/\*\*/g)?.length ?? 0) % 2) body = body.replace(/\*\*(?!.*\*\*)/s, '');
  if ((body.match(/\[\[/g)?.length ?? 0) > (body.match(/\]\]/g)?.length ?? 0)) body = body.replace(/\[\[(?!.*\[\[)/s, '');
  return body.trim();
}
