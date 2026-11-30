// Einfaches, sicheres Markdown für zentral gepflegte Texte:
// # Titel, ## Untertitel, - Liste, 1. Liste, > Zitat, **fett**, *kursiv*, [Text](https://…), Absätze.
import { escapeHtml } from './util';

function inline(s: string): string {
  let t = escapeHtml(s);
  t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>');
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, txt, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${txt}</a>`);
  return t;
}

export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m: RegExpMatchArray | null;
    if (!line.trim()) {
      flushPara();
      closeList();
    } else if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      flushPara();
      closeList();
      const lvl = Math.min(4, m[1].length + 1); // # → h2, ## → h3 …
      out.push(`<h${lvl}>${inline(m[2])}</h${lvl}>`);
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
      flushPara();
      if (list !== 'ul') {
        closeList();
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushPara();
      if (list !== 'ol') {
        closeList();
        out.push('<ol>');
        list = 'ol';
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      flushPara();
      closeList();
      out.push(`<blockquote>${inline(m[1])}</blockquote>`);
    } else {
      closeList();
      para.push(line.trim());
    }
  }
  flushPara();
  closeList();
  return out.join('\n');
}

/** Zerlegt eine eingefügte Chat-Antwort in einzelne Ideen («Titel: Beschreibung» oder nummerierte Liste). */
export function parseIdeas(text: string): { title: string; description: string; category: string }[] {
  const t = text.replace(/```[a-z]*\n?|```/gi, '').replace(/\r/g, '').trim();
  const blocks: string[] = [];
  let cur: string[] = [];
  for (const line of t.split('\n')) {
    if (/^\s*(\d+[.)]|#{1,4}\s|[-*•]\s\*\*)/.test(line) && cur.length) {
      blocks.push(cur.join('\n'));
      cur = [];
    }
    if (line.trim() || cur.length) cur.push(line);
  }
  if (cur.length) blocks.push(cur.join('\n'));
  // Einleitungs- und Schlusssätze ohne Aufzählungszeichen ignorieren, sobald eine Liste vorhanden ist.
  const marker = /^\s*(\d+[.)]|#{1,4}\s|[-*•]\s)/;
  const listed = blocks.filter((b) => marker.test(b));
  return (listed.length ? listed : blocks)
    .map((b) => {
      const lines = b.split('\n').filter((l) => l.trim());
      let head = (lines.shift() ?? '').replace(/^\s*(\d+[.)]|#{1,4}|[-*•])\s*/, '').trim();
      let rest = lines.join('\n').trim();
      const cat = (rest.match(/^\s*[-*]?\s*\**Kategorie\**\s*:\s*(.+)$/im) ?? head.match(/\[(.+?)\]\s*$/))?.[1]?.replace(/\*+/g, '').trim() ?? '';
      rest = rest.replace(/^\s*[-*]?\s*\**Kategorie\**\s*:.+$/im, '').trim();
      head = head.replace(/\s*\[(.+?)\]\s*$/, '');
      const colon = head.replace(/\*\*/g, '').match(/^(.{3,120}?)\s*[:–—-]\s+(.+)$/);
      let title = head.replace(/\*\*/g, '').trim();
      if (colon) {
        title = colon[1].trim();
        rest = [colon[2], rest].filter(Boolean).join('\n');
      }
      return { title: title.slice(0, 160), description: rest.replace(/\*\*/g, '').trim(), category: cat };
    })
    .filter((i) => i.title.length >= 3);
}
