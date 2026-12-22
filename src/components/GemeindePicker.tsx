// Mehrfachauswahl von Gemeinden mit Suche (Name, Kanton, BFS-Nummer). Ohne App-Abhängigkeiten – auch auf der Melde-Seite verwendet.
import { useMemo, useState } from 'react';
import { matchGemeinde, type Gemeinde } from '../lib/portalformat';

export function GemeindePicker({ all, value, onChange, taken, id }: { all: Gemeinde[]; value: number[]; onChange: (v: number[]) => void; taken?: Map<number, string>; id?: string }) {
  const [q, setQ] = useState('');
  const byId = useMemo(() => new Map(all.map((g) => [g.b, g])), [all]);
  const hits = useMemo(() => (q.trim().length < 2 ? [] : all.filter((g) => matchGemeinde(g, q) && !value.includes(g.b)).slice(0, 40)), [all, q, value]);
  const add = (b: number) => {
    onChange([...value, b]);
    setQ('');
  };
  return (
    <div className="gp">
      {value.length > 0 && (
        <div className="gp-chosen" aria-label="Ausgewählte Gemeinden">
          {value.map((b) => {
            const g = byId.get(b);
            return (
              <span key={b} className="chip gp-chip">
                {g ? `${g.n} (${g.k})` : `BFS ${b}`}
                <button type="button" className="gp-x" aria-label={`${g?.n ?? b} entfernen`} onClick={() => onChange(value.filter((x) => x !== b))}>
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}
      <input
        id={id}
        className="input"
        value={q}
        placeholder="Gemeinde suchen: Name, Kanton (z. B. ZH) oder BFS-Nummer"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (hits[0]) add(hits[0].b);
          }
        }}
        aria-autocomplete="list"
      />
      {hits.length > 0 && (
        <ul className="gp-list" role="listbox">
          {hits.map((g) => (
            <li key={g.b}>
              <button type="button" role="option" aria-selected={false} onClick={() => add(g.b)}>
                <span>
                  {g.n} <span className="muted">({g.k})</span>
                </span>
                <span className="small muted">{taken?.get(g.b) ? `zugeordnet: ${taken.get(g.b)}` : `BFS ${g.b}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && !hits.length && <div className="small muted">Keine passende Gemeinde.</div>}
    </div>
  );
}
