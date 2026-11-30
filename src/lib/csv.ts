// CSV lesen und schreiben (Excel-kompatibel für die Schweiz: Semikolon, UTF-8 mit BOM).

export function toCsv(rows: Record<string, unknown>[], columns: { key: string; label: string }[]): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join(', ') : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(';'), ...rows.map((r) => columns.map((c) => esc(r[c.key])).join(';'))];
  return '﻿' + lines.join('\r\n');
}

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const firstLine = t.split(/\r?\n/, 1)[0] ?? '';
  const delim = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (q) throw new Error('Die CSV-Datei ist fehlerhaft: Ein Anführungszeichen wird nicht geschlossen.');
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Wandelt Tabellenzeilen anhand der Kopfzeile in Objekte um. Spaltennamen werden tolerant zugeordnet. */
export function rowsToObjects(rows: string[][], mapping: Record<string, string[]>): { items: Record<string, string>[]; missing: string[] } {
  if (!rows.length) return { items: [], missing: Object.keys(mapping) };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const idx: Record<string, number> = {};
  const missing: string[] = [];
  for (const [key, aliases] of Object.entries(mapping)) {
    const i = head.findIndex((h) => aliases.map((a) => a.toLowerCase()).includes(h));
    if (i >= 0) idx[key] = i;
    else missing.push(key);
  }
  const items = rows.slice(1).map((r) => Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, (r[i] ?? '').trim()])));
  return { items, missing };
}
