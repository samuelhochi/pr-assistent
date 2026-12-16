/**
 * Schweizer Zeitungen und Newsportale, die Leserbriefe veröffentlichen oder Online-Kommentare zulassen.
 * Die Mediensuche übernimmt nur Treffer dieser Titel («Suche in der Schweiz»).
 * Ob ein einzelner Artikel kommentiert werden kann, entscheidet die Redaktion; die Liste stellt sicher,
 * dass es sich um Schweizer Medien mit Leserbrief- oder Kommentarmöglichkeit handelt.
 */
export interface SwissMedium {
  name: string;
  domains: string[];
  /** Weitere Schreibweisen, wie Google News die Quelle nennt. */
  alias?: string[];
}

export const SWISS_MEDIA: SwissMedium[] = [
  // Deutschschweiz – überregional
  { name: 'Neue Zürcher Zeitung', domains: ['nzz.ch'], alias: ['NZZ', 'NZZ am Sonntag'] },
  { name: 'Tages-Anzeiger', domains: ['tagesanzeiger.ch'] },
  { name: 'Blick', domains: ['blick.ch'], alias: ['SonntagsBlick'] },
  { name: '20 Minuten', domains: ['20min.ch'] },
  { name: 'watson', domains: ['watson.ch'] },
  { name: 'SRF', domains: ['srf.ch'], alias: ['SRF News', 'Schweizer Radio und Fernsehen'] },
  { name: 'Nau.ch', domains: ['nau.ch'], alias: ['Nau'] },
  { name: 'Die Weltwoche', domains: ['weltwoche.ch'], alias: ['Weltwoche'] },
  { name: 'Nebelspalter', domains: ['nebelspalter.ch'] },
  { name: 'SonntagsZeitung', domains: ['sonntagszeitung.ch'] },
  { name: 'Handelszeitung', domains: ['handelszeitung.ch'] },
  { name: 'Die Wochenzeitung', domains: ['woz.ch'], alias: ['WOZ'] },
  { name: 'Republik', domains: ['republik.ch'] },
  { name: 'Infosperber', domains: ['infosperber.ch'] },
  { name: 'Journal21', domains: ['journal21.ch'] },
  { name: 'swissinfo.ch', domains: ['swissinfo.ch'], alias: ['SWI swissinfo.ch', 'swissinfo'] },
  { name: 'Schweizer Bauer', domains: ['schweizerbauer.ch'] },
  { name: 'BauernZeitung', domains: ['bauernzeitung.ch'] },
  // Deutschschweiz – regional
  { name: 'Berner Zeitung', domains: ['bernerzeitung.ch'] },
  { name: 'Der Bund', domains: ['derbund.ch'] },
  { name: 'Basler Zeitung', domains: ['bazonline.ch'], alias: ['BaZ'] },
  { name: 'bz Basel', domains: ['bzbasel.ch'], alias: ['bz – Zeitung für die Region Basel'] },
  { name: 'Aargauer Zeitung', domains: ['aargauerzeitung.ch'] },
  { name: 'Badener Tagblatt', domains: ['badenertagblatt.ch'] },
  { name: 'Solothurner Zeitung', domains: ['solothurnerzeitung.ch'] },
  { name: 'Oltner Tagblatt', domains: ['oltnertagblatt.ch'] },
  { name: 'Grenchner Tagblatt', domains: ['grenchnertagblatt.ch'] },
  { name: 'Limmattaler Zeitung', domains: ['limmattalerzeitung.ch'] },
  { name: 'Luzerner Zeitung', domains: ['luzernerzeitung.ch'] },
  { name: 'Zuger Zeitung', domains: ['zugerzeitung.ch'] },
  { name: 'Nidwaldner Zeitung', domains: ['nidwaldnerzeitung.ch'] },
  { name: 'Obwaldner Zeitung', domains: ['obwaldnerzeitung.ch'] },
  { name: 'Urner Zeitung', domains: ['urnerzeitung.ch'] },
  { name: 'zentralplus', domains: ['zentralplus.ch'] },
  { name: 'Bote der Urschweiz', domains: ['bote.ch'] },
  { name: 'St. Galler Tagblatt', domains: ['tagblatt.ch'], alias: ['Tagblatt'] },
  { name: 'Thurgauer Zeitung', domains: ['thurgauerzeitung.ch'] },
  { name: 'Appenzeller Zeitung', domains: ['appenzellerzeitung.ch'] },
  { name: 'Wiler Zeitung', domains: ['wilerzeitung.ch'] },
  { name: 'Toggenburger Tagblatt', domains: ['toggenburgertagblatt.ch'] },
  { name: 'Schaffhauser Nachrichten', domains: ['shn.ch'] },
  { name: 'Der Landbote', domains: ['landbote.ch'], alias: ['Landbote'] },
  { name: 'Zürichsee-Zeitung', domains: ['zsz.ch'] },
  { name: 'Zürcher Unterländer', domains: ['zuonline.ch'] },
  { name: 'Thuner Tagblatt', domains: ['thunertagblatt.ch'] },
  { name: 'Langenthaler Tagblatt', domains: ['langenthalertagblatt.ch'] },
  { name: 'Berner Oberländer', domains: ['berneroberlaender.ch'] },
  { name: 'Bieler Tagblatt', domains: ['ajour.ch', 'bielertagblatt.ch'], alias: ['ajour'] },
  { name: 'Freiburger Nachrichten', domains: ['freiburger-nachrichten.ch'] },
  { name: 'Walliser Bote', domains: ['pomona.ch', 'walliserbote.ch'] },
  { name: 'Südostschweiz', domains: ['suedostschweiz.ch'], alias: ['Die Südostschweiz'] },
  { name: 'Engadiner Post', domains: ['engadinerpost.ch'] },
  { name: 'Liechtensteiner Vaterland', domains: ['vaterland.li'] },
  // Westschweiz
  { name: 'Le Temps', domains: ['letemps.ch'] },
  { name: '24 heures', domains: ['24heures.ch'] },
  { name: 'Tribune de Genève', domains: ['tdg.ch'] },
  { name: 'Le Matin', domains: ['lematin.ch'] },
  { name: 'RTS', domains: ['rts.ch'], alias: ['RTS Info'] },
  { name: 'La Liberté', domains: ['laliberte.ch'] },
  { name: 'ArcInfo', domains: ['arcinfo.ch'] },
  { name: 'Le Nouvelliste', domains: ['lenouvelliste.ch'] },
  { name: 'Le Quotidien Jurassien', domains: ['lqj.ch'] },
  { name: 'Le Courrier', domains: ['lecourrier.ch'] },
  { name: 'Heidi.news', domains: ['heidi.news'] },
  // Tessin
  { name: 'Corriere del Ticino', domains: ['cdt.ch'] },
  { name: 'laRegione', domains: ['laregione.ch'] },
  { name: 'Ticinonline', domains: ['tio.ch'], alias: ['tio.ch'] },
  { name: 'RSI', domains: ['rsi.ch'] },
];

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const hostOf = (u?: string | null) => {
  if (!u) return '';
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

const BY_NAME = new Map<string, SwissMedium>();
for (const m of SWISS_MEDIA) for (const n of [m.name, ...(m.alias ?? []), ...m.domains]) BY_NAME.set(fold(n), m);

/** Liefert das Schweizer Medium zu einem Treffer (über Adresse, Quellen-Adresse oder Quellenname), sonst null. */
export function swissMediumOf(it: { url?: string; source?: string; sourceUrl?: string | null }): SwissMedium | null {
  for (const h of [hostOf(it.url), hostOf(it.sourceUrl)]) {
    if (!h) continue;
    const m = SWISS_MEDIA.find((x) => x.domains.some((d) => h === d || h.endsWith('.' + d)));
    if (m) return m;
  }
  return it.source ? (BY_NAME.get(fold(it.source)) ?? null) : null;
}
