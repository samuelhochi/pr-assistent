import { useEffect } from 'react';
import { LuArrowDown } from 'react-icons/lu';
import { DocPage } from './DocPage';
import { FaqPage } from './FaqPage';

/** Strategie: Argumentation und Antworten auf wichtige Fragen auf einer Seite. */
export function StrategyPage({ focus }: { focus?: 'argumentation' | 'fragen' }) {
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => document.getElementById(focus === 'fragen' ? 'abschnitt-fragen' : 'abschnitt-argumentation')?.scrollIntoView({ block: 'start' }), 50);
    return () => clearTimeout(t);
  }, [focus]);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' });
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Strategie</h1>
          <div className="sub">Unsere Argumentation und abgestimmte Antworten für Gespräche, Medien und Veranstaltungen.</div>
        </div>
        <div className="actions no-print">
          <button className="btn" onClick={() => jump('abschnitt-argumentation')}>
            <LuArrowDown /> Argumentation
          </button>
          <button className="btn" onClick={() => jump('abschnitt-fragen')}>
            <LuArrowDown /> Antworten auf wichtige Fragen
          </button>
        </div>
      </div>
      <DocPage embedded docKey="argumentation" title="Argumentation" section="Strategie" />
      <FaqPage embedded />
    </div>
  );
}
