import { useEffect, useMemo, useState } from 'react';
import * as db from '../lib/db';
import { isLive } from '../lib/repo';
import { CHANNEL_LABEL, type Article, type Contact, type Doc, type Draft, type Faq, type Idea, type MediaItem, type MediaRequest, type Partner, type TourEvent } from '../lib/types';
import { stripMarkup } from '../lib/compose';
import { navigate } from './hooks';
import { Modal } from './ui';

interface Hit {
  label: string;
  kind: string;
  to: string;
  sub?: string;
}

const COMMANDS: Hit[] = [
  { label: 'Grundrechtsinitiative: Informationen', kind: 'Befehl', to: '/grundrechtsinitiative' },
  { label: 'Initiativtext', kind: 'Befehl', to: '/initiative/initiativtext' },
  { label: 'Strategie', kind: 'Befehl', to: '/strategie' },
  { label: 'News-E-Mail-Planer', kind: 'Befehl', to: '/email' },
  { label: 'Argumentation', kind: 'Befehl', to: '/strategie/argumentation' },
  { label: 'Medienanfrage erfassen', kind: 'Befehl', to: '/medienanfragen' },
  { label: 'Neuen Event erfassen (Schweizer Tournee)', kind: 'Befehl', to: '/tournee' },
  { label: 'Marketingideen entwickeln', kind: 'Befehl', to: '/innovation/marketing' },
  { label: 'Bilddatenbank', kind: 'Befehl', to: '/bilddatenbank' },
  { label: 'Admin: Benutzerverwaltung', kind: 'Befehl', to: '/admin' },
  { label: 'E-Mail-Signatur bearbeiten', kind: 'Befehl', to: '/einstellungen?tab=profil' },
  { label: 'Neue E-Mail verfassen', kind: 'Befehl', to: '/email?neu=1' },
  { label: 'Neuen LinkedIn-Beitrag verfassen', kind: 'Befehl', to: '/linkedin?neu=1' },
  { label: 'Medienartikel suchen', kind: 'Befehl', to: '/medien' },
  { label: 'Grundpositionen', kind: 'Befehl', to: '/artikel' },
  { label: 'Social-Media-Accounts', kind: 'Befehl', to: '/social-media' },
  { label: 'Unterschriften-Portal: Karte', kind: 'Befehl', to: '/portal/karte' },
  { label: 'Gemeindeverantwortliche', kind: 'Befehl', to: '/portal/verantwortliche' },
  { label: 'Gemeinden (Unterschriften)', kind: 'Befehl', to: '/portal/gemeinden' },
  { label: 'Unterschriften-Meldungen abrufen (Eingang)', kind: 'Befehl', to: '/portal/eingang' },
  { label: 'Unterschriften: Auswertung', kind: 'Befehl', to: '/portal/auswertung' },
  { label: 'Kontakt hinzufügen', kind: 'Befehl', to: '/kontakte?neu=1' },
  { label: 'Datensicherung erstellen', kind: 'Befehl', to: '/einstellungen?tab=sicherung' },
  { label: 'kDrive (gemeinsame Daten)', kind: 'Befehl', to: '/einstellungen?tab=sync' },
  { label: 'Statistik öffnen', kind: 'Befehl', to: '/statistik' },
  { label: 'Änderungsverlauf', kind: 'Befehl', to: '/verlauf' },
  { label: 'Papierkorb', kind: 'Befehl', to: '/papierkorb' },
  { label: 'Einstellungen', kind: 'Befehl', to: '/einstellungen' },
  { label: 'Hilfe und Bedienungsanleitung', kind: 'Befehl', to: '/hilfe' },
];

/** Globale Suche über alle Daten plus Befehle (Strg+K). */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const [index, setIndex] = useState<(Hit & { text: string })[]>([]);

  useEffect(() => {
    (async () => {
      const [arts, cons, drafts, media, docs, faqs, reqs, events, partners, ideas] = await Promise.all([
        db.all<Article>('articles'),
        db.all<Contact>('contacts'),
        db.all<Draft>('drafts'),
        db.all<MediaItem>('media'),
        db.all<Doc>('documents'),
        db.all<Faq>('faqs'),
        db.all<MediaRequest>('mediaRequests'),
        db.all<TourEvent>('events'),
        db.all<Partner>('partners'),
        db.all<Idea>('ideas'),
      ]);
      const docTo = (k: string) => (k === 'initiativtext' ? '/initiative/initiativtext' : k === 'argumentation' ? '/strategie/argumentation' : '/grundrechtsinitiative');
      setIndex([
        ...arts.filter(isLive).map((a) => ({ label: a.title, kind: 'Grundposition', to: `/artikel?id=${a.id}`, sub: a.tags.join(', '), text: `${a.title} ${a.body} ${a.tags.join(' ')}` })),
        ...cons.filter(isLive).map((c) => ({ label: c.name, kind: 'Kontakt', to: `/kontakte?id=${c.id}`, sub: c.email, text: `${c.name} ${c.email} ${c.group} ${c.notes ?? ''}` })),
        ...drafts.filter(isLive).map((d) => ({ label: d.title || '(ohne Titel)', kind: CHANNEL_LABEL[d.channel], to: `/entwurf/${d.id}`, sub: stripMarkup(d.body).slice(0, 80), text: `${d.title} ${d.body} ${d.subject ?? ''}` })),
        ...media.filter(isLive).map((m) => ({ label: m.title, kind: 'Medienartikel', to: `/medien?id=${m.id}`, sub: m.source, text: `${m.title} ${m.source} ${m.snippet ?? ''}` })),
        ...docs.filter(isLive).map((d) => ({ label: d.title, kind: 'Text', to: docTo(d.key), sub: d.body.slice(0, 80), text: `${d.title} ${d.body}` })),
        ...faqs.filter(isLive).map((f) => ({ label: f.question, kind: 'Frage', to: '/strategie/fragen', sub: f.answer.slice(0, 80), text: `${f.question} ${f.answer} ${f.category}` })),
        ...reqs.filter(isLive).map((r) => ({ label: r.subject || r.medium, kind: 'Medienanfrage', to: `/medienanfragen?id=${r.id}`, sub: `${r.medium} ${r.journalist}`, text: `${r.subject} ${r.medium} ${r.journalist} ${r.email} ${r.message} ${r.notes}` })),
        ...events.filter(isLive).map((e) => ({ label: e.name, kind: 'Veranstaltung', to: '/tournee', sub: `${e.date.split('-').reverse().join('.')} · ${e.location}`, text: `${e.name} ${e.location} ${e.notes}` })),
        ...partners.filter(isLive).map((p) => ({ label: p.organisation, kind: 'Partner', to: '/tournee', sub: p.contactPerson, text: `${p.organisation} ${p.contactPerson} ${p.email} ${p.address} ${p.info}` })),
        ...ideas.filter(isLive).map((i) => ({ label: i.title, kind: 'Idee', to: '/innovation/marketing', sub: i.category, text: `${i.title} ${i.description} ${i.category}` })),
      ]);
    })();
  }, []);

  const hits = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return COMMANDS;
    const terms = n.split(/\s+/);
    const cmd = COMMANDS.filter((c) => terms.every((t) => c.label.toLowerCase().includes(t)));
    const data = index.filter((h) => terms.every((t) => h.text.toLowerCase().includes(t))).slice(0, 40);
    return [...cmd, ...data];
  }, [q, index]);

  useEffect(() => setIdx(0), [q]);

  const go = (h: Hit) => {
    onClose();
    navigate(h.to);
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog palette" role="dialog" aria-modal="true" aria-label="Suchen und Befehle">
        <input
          className="input"
          autoFocus
          placeholder="Suchen oder Befehl eingeben …"
          value={q}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={hits[idx] ? `ph-${idx}` : undefined}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIdx((i) => Math.min(hits.length - 1, i + 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIdx((i) => Math.max(0, i - 1));
            }
            if (e.key === 'Enter' && hits[idx]) go(hits[idx]);
          }}
        />
        <ul id="palette-list" role="listbox">
          {hits.map((h, i) => (
            <li key={`${h.to}-${i}`} id={`ph-${i}`} role="option" aria-selected={i === idx} onMouseMove={() => i !== idx && setIdx(i)} onClick={() => go(h)}>
              <div style={{ minWidth: 0 }}>
                <div className="truncate">{h.label}</div>
                {h.sub && <div className="small muted truncate">{h.sub}</div>}
              </div>
              <span className="kind">{h.kind}</span>
            </li>
          ))}
          {!hits.length && <li aria-disabled>Keine Treffer</li>}
        </ul>
      </div>
    </div>
  );
}

export { Modal };
