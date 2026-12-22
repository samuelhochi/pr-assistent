import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  LuArchive,
  LuBookOpen,
  LuCalendarDays,
  LuChartColumn,
  LuCircleHelp,
  LuFileText,
  LuHistory,
  LuImage,
  LuInbox,
  LuLandmark,
  LuLayoutDashboard,
  LuLightbulb,
  LuLinkedin,
  LuLogOut,
  LuMail,
  LuMenu,
  LuMessageSquare,
  LuMoon,
  LuNewspaper,
  LuPanelLeft,
  LuRedo2,
  LuScale,
  LuSearch,
  LuSettings,
  LuShield,
  LuSun,
  LuUndo2,
  LuUsers,
  LuKeyRound, LuAtSign, LuMap, LuContact, LuTable2, LuChartPie } from 'react-icons/lu';
import * as db from './lib/db';
import * as helper from './lib/helper';
import { onUndoChange, redo, session, undo, undoState, isActive, getSetting, setSetting, save, log, canArea } from './lib/repo';
import type { Area, Conflict, Draft, MediaItem, MediaRequest, NewsPlan, SigReport, User } from './lib/types';
import { navigate, useHotkey, useLive, useRoute } from './components/hooks';
import { Avatar, ConfirmHost, ContextMenuHost, Modal, Toasts, toast, toastError } from './components/ui';
import { CommandPalette } from './components/CommandPalette';
import { ChangePassword, Login, SetupAccount } from './pages/Welcome';
import { Dashboard } from './pages/Dashboard';
import { ChannelPage } from './pages/ChannelPage';
import { Editor } from './pages/Editor';
import { MediaPage } from './pages/MediaPage';
import { ArticlesPage } from './pages/ArticlesPage';
import { ContactsPage } from './pages/ContactsPage';
import { SocialPage } from './pages/SocialPage';
import { StatsPage } from './pages/StatsPage';
import { TrashPage } from './pages/TrashPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import { HelpPage } from './pages/HelpPage';
import { InfoPage } from './pages/InfoPage';
import { DocPage } from './pages/DocPage';
import { StrategyPage } from './pages/StrategyPage';
import { RequestsPage } from './pages/RequestsPage';
import { TourPage } from './pages/TourPage';
import { InnovationPage } from './pages/InnovationPage';
import { ImagePage } from './pages/ImagePage';
import { AdminPage } from './pages/AdminPage';
import { PortalAuswertungPage, PortalEingangPage, PortalGemeindenPage, PortalGvPage, PortalMapPage } from './pages/PortalPages';
import { fmtDate, nowIso } from './lib/util';
import { autoImport } from './lib/requests';
import { syncAllSources } from './lib/sources';
import { statusFromDraft } from './lib/newsplan';
import { resetMediaSearchOnce } from './lib/mediareset';
import { lock as lockVault, unlock as unlockVault } from './lib/vault';
import { sharedState, startShared, stopShared } from './lib/shared';
import { KDriveConnectPage, SharedNotices, useShared } from './components/KDrive';

function applyTheme(u: User | null) {
  const pref = u?.settings.theme ?? 'system';
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.density = u?.settings.density ?? 'normal';
  document.documentElement.style.setProperty('--fs', `${Math.round(15 * (u?.settings.fontScale ?? 1))}px`);
}

/** Lokales Profil (Darstellung, Signatur, Spalten) zum Konto im Helfer anlegen bzw. abgleichen. */
async function ensureProfile(a: helper.Account): Promise<User> {
  const cur = await db.get<User>('users', a.id);
  const areas = (a.areas ?? undefined) as Area[] | undefined;
  if (!cur) {
    const u: User = { id: a.id, createdAt: nowIso(), updatedAt: nowIso(), createdBy: a.id, updatedBy: a.id, name: a.name, email: a.email, role: a.role, areas, settings: { theme: 'system' } };
    await db.put('users', u);
    session.setUser(u);
    await log('users', u as never, 'erstellt', null, u, 'Profil bei erster Anmeldung');
    return u;
  }
  const next: User = { ...cur, name: a.name, email: a.email, role: a.role, areas, deletedAt: null };
  if (cur.name !== a.name || cur.email !== a.email || cur.role !== a.role || JSON.stringify(cur.areas) !== JSON.stringify(areas) || cur.deletedAt) {
    next.updatedAt = nowIso();
    await db.put('users', next);
  }
  return next;
}


type Phase = { kind: 'loading' } | { kind: 'fatal'; msg: string } | { kind: 'login'; offline: boolean; firstRun: boolean; reason?: string } | { kind: 'setup' } | { kind: 'ready'; user: User };

export function App() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  const toLogin = async (reason?: string) => {
    lockVault();
    stopShared();
    session.setUser(null);
    let offline = false;
    let firstRun = false;
    try {
      firstRun = (await helper.health()).setup;
    } catch {
      offline = true;
    }
    setPhase({ kind: 'login', offline, firstRun, reason });
  };

  const enter = async (a: helper.Account, password?: string) => {
    // Zuerst die gemeinsamen Daten vom kDrive laden (falls dieser Computer verbunden ist)
    await startShared().catch(() => undefined);
    let u: User;
    try {
      u = await ensureProfile(a);
    } catch {
      // nur lesen (keine Verbindung zum kDrive): Profil aus dem letzten Stand verwenden
      u = (await db.get<User>('users', a.id)) ?? { id: a.id, createdAt: nowIso(), updatedAt: nowIso(), name: a.name, email: a.email, role: a.role, settings: { theme: 'system' } };
    }
    session.setUser(u);
    applyTheme(u);
    // Passwort-Tresor gleich mit dem soeben geprüften Login-Passwort öffnen (Passwort wird nicht gespeichert)
    if (password && sharedState().active) void unlockVault(password, true).catch(() => undefined);
    setPhase({ kind: 'ready', user: u });
  };

  useEffect(() => {
    (async () => {
      try {
        await db.openDb();
        await db.requestPersistence();
      } catch (e) {
        return setPhase({ kind: 'fatal', msg: e instanceof Error ? e.message : String(e) });
      }
      applyTheme(null);
      if (helper.sessionToken()) {
        try {
          return await enter(await helper.me());
        } catch {
          helper.setSessionToken(null);
        }
      }
      await toLogin();
    })();
    return helper.onSessionExpired(() => toLogin('Ihre Sitzung ist abgelaufen. Bitte erneut anmelden.'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Automatische Abmeldung nach 60 Minuten ohne Bedienung
  useEffect(() => {
    if (phase.kind !== 'ready') return;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const evs = ['mousedown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(async () => {
      if (Date.now() - last > 60 * 60 * 1000) {
        await helper.logout().catch(() => undefined);
        toLogin('Aus Sicherheitsgründen nach 60 Minuten ohne Bedienung abgemeldet.');
      }
    }, 30000);
    return () => {
      clearInterval(t);
      evs.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const fn = () => applyTheme(session.user);
    mq?.addEventListener?.('change', fn);
    return () => mq?.removeEventListener?.('change', fn);
  }, []);

  if (phase.kind === 'loading') return null;
  if (phase.kind === 'fatal')
    return (
      <div className="welcome card">
        <h1>Datenbank nicht verfügbar</h1>
        <p>{phase.msg}</p>
        <p className="muted small">Im privaten Modus mancher Browser ist die lokale Datenbank gesperrt. Bitte ein normales Fenster verwenden.</p>
      </div>
    );
  if (phase.kind === 'login')
    return (
      <>
        <Login offline={phase.offline} firstRun={phase.firstRun} reason={phase.reason} onLogin={(a, pw) => enter(a, pw).catch(toastError)} onSetup={() => setPhase({ kind: 'setup' })} onReconnect={() => toLogin()} />
        <Toasts />
      </>
    );
  if (phase.kind === 'setup')
    return (
      <>
        <SetupAccount onDone={(a, pw) => (toast(`Willkommen, ${a.name}. Ihr persönliches Konto ist eingerichtet.`), enter(a, pw).catch(toastError))} onCancel={() => (helper.setSessionToken(null), toLogin())} />
        <Toasts />
      </>
    );
  const logout = async () => {
    await helper.logout().catch(() => undefined);
    toLogin();
  };
  return <SharedGate user={phase.user} onUserChange={(u) => (applyTheme(u), setPhase({ kind: 'ready', user: u }))} onLogout={logout} />;
}

/** Ohne Verbindung zum kDrive keine Daten: zuerst verbinden. */
function SharedGate({ user, onUserChange, onLogout }: { user: User; onUserChange: (u: User) => void; onLogout: () => void }) {
  const s = useShared();
  if (!s.active)
    return (
      <>
        <KDriveConnectPage onConnected={() => undefined} onLogout={onLogout} />
        <Toasts />
      </>
    );
  return <Shell key={user.id} user={user} onUserChange={onUserChange} onLogout={onLogout} />;
}

interface NavItem {
  to: string;
  label: string;
  icon?: ReactNode;
  count?: number;
  group?: string;
  sub?: boolean;
  area?: Area;
  admin?: boolean;
}

function Shell({ user: initialUser, onUserChange, onLogout }: { user: User; onUserChange: (u: User) => void; onLogout: () => void }) {
  const { path, params } = useRoute();
  const [user, setUser] = useState(initialUser);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('hwa.sidebar') === '1');
  const [menuOpen, setMenuOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [userDlg, setUserDlg] = useState<null | 'menu' | 'password'>(null);
  const [shortcuts, setShortcuts] = useState(false);
  const [, force] = useState(0);
  const drafts = useLive<Draft>('drafts', isActive);
  const plans = useLive<NewsPlan>('newsPlans', isActive);
  // News-E-Mail-Planer: Status aus dem verknüpften Entwurf übernehmen (bereit, versendet)
  useEffect(() => {
    if (user.role === 'lesen') return;
    for (const p of plans.data) {
      const patch = statusFromDraft(p, p.draftId ? drafts.data.find((d) => d.id === p.draftId) : undefined);
      if (patch) save<NewsPlan>('newsPlans', { ...p, ...patch }, { note: patch.status === 'versendet' ? 'Versand aus dem Entwurf übernommen' : 'Status aus dem Entwurf übernommen' }).catch(() => undefined);
    }
  }, [plans.data.map((p) => `${p.id}:${p.status}`).join(), drafts.data.map((d) => `${d.id}:${d.status}`).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const media = useLive<MediaItem>('media', isActive);
  // Einmalig: bisherige Suchergebnisse der Mediensuche löschen (neu: Suche in der Schweiz)
  useEffect(() => {
    resetMediaSearchOnce()
      .then((n) => n && toast(`Mediensuche zurückgesetzt: ${n} bisherige Suchergebnisse gelöscht`))
      .catch(() => undefined);
  }, []);
  const requests = useLive<MediaRequest>('mediaRequests', (r) => isActive(r) && r.status === 'neu');
  const conflicts = useLive<Conflict>('conflicts', (c) => !c.resolvedAt);
  const sigPending = useLive<SigReport>('sigReports', (r) => isActive(r) && r.status === 'zu-pruefen');
  const profiles = useLive<User>('users');

  // Profiländerungen (Darstellung, Signatur) übernehmen
  useEffect(() => {
    const fresh = profiles.data.find((u) => u.id === user.id);
    if (fresh && fresh.updatedAt !== user.updatedAt) {
      session.setUser(fresh);
      setUser(fresh);
      onUserChange(fresh);
    }
  }, [profiles.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => onUndoChange(() => force((x) => x + 1)), []);

  // Quellenordner (Grundpositionen, E-Mail-Versandliste) beim Start und alle 10 Minuten abgleichen
  useEffect(() => {
    if (user.role === 'lesen') return;
    const run = () =>
      syncAllSources().then((r) => {
        if (!r) return;
        const parts = [r.g.added + r.g.updated ? `${r.g.added + r.g.updated} Grundposition(en)` : '', r.k.added + r.k.updated + r.k.removed ? `${r.k.added + r.k.updated + r.k.removed} Kontakt(e)` : ''].filter(Boolean);
        if (parts.length) toast(`Aus dem Quellenordner aktualisiert: ${parts.join(', ')}`, 'info');
      });
    const first = setTimeout(run, 1500);
    const t = setInterval(run, 10 * 60 * 1000);
    return () => (clearTimeout(first), clearInterval(t));
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Medienanfragen automatisch aus dem E-Mail-Konto übernehmen (alle 15 Minuten, nur mit Berechtigung)
  useEffect(() => {
    if (!canArea(user, 'medienanfragen') || user.role === 'lesen') return;
    const run = () =>
      autoImport().then((n) => {
        if (n) toast(`${n} neue Medienanfrage(n) aus dem Postfach übernommen`, 'info', { label: 'Anzeigen', run: () => navigate('/medienanfragen') });
      });
    const first = setTimeout(run, 4000);
    const t = setInterval(run, 15 * 60 * 1000);
    return () => (clearTimeout(first), clearInterval(t));
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setMenuOpen(false), [path]);

  useEffect(() => {
    (async () => {
      const last = await getSetting<string | null>('lastBackupAt', null);
      const days = await getSetting<number>('backupIntervalDays', 7);
      const shown = sessionStorage.getItem('hwa.backupReminder');
      if (days > 0 && !shown && (!last || Date.now() - new Date(last).getTime() > days * 86400000)) {
        sessionStorage.setItem('hwa.backupReminder', '1');
        toast(last ? `Letzte Datensicherung am ${fmtDate(last)}. Zeit für eine neue Sicherung.` : 'Es wurde noch keine Datensicherung erstellt.', 'info', { label: 'Jetzt sichern', run: () => navigate('/einstellungen?tab=sicherung') }, 12000);
      }
    })();
  }, []);

  const doUndo = async () => {
    try {
      const l = await undo();
      if (l) toast(`Rückgängig: ${l}`, 'info', { label: 'Wiederholen', run: doRedo });
    } catch (e) {
      toastError(e);
    }
  };
  const doRedo = async () => {
    try {
      const l = await redo();
      if (l) toast(`Wiederholt: ${l}`, 'info');
    } catch (e) {
      toastError(e);
    }
  };

  useHotkey('mod+k', () => setPalette(true), { allowInInput: true });
  useHotkey('mod+z', doUndo);
  useHotkey('mod+y', doRedo);
  useHotkey('mod+shift+z', doRedo);
  useHotkey('shift+?', () => setShortcuts(true));
  const go = ['/dashboard', '/email', '/linkedin', '/leserbrief', '/kommentar', '/medien', '/artikel', '/kontakte', '/statistik'];
  go.forEach((g, i) => useHotkey(`alt+${i + 1}`, () => navigate(g))); // eslint-disable-line react-hooks/rules-of-hooks

  const open = (c: string) => drafts.data.filter((d) => d.channel === c && (d.status === 'entwurf' || d.status === 'bereit')).length;
  const mediaOpen = (k: 'leserbrief' | 'kommentar') => media.data.filter((m) => m.state[k] === 'offen').length;

  const allNav: NavItem[] = [
    { to: '/dashboard', label: 'Übersicht', icon: <LuLayoutDashboard />, group: 'Start' },
    { to: '/grundrechtsinitiative', label: 'Grundrechtsinitiative', icon: <LuLandmark />, group: 'Grundrechtsinitiative', area: 'initiative' },
    { to: '/strategie', label: 'Strategie', icon: <LuScale />, area: 'initiative' },
    { to: '/medienanfragen', label: 'Medienanfragen', icon: <LuInbox />, count: requests.data.length, area: 'medienanfragen' },
    { to: '/initiative/initiativtext', label: 'Initiative', icon: <LuFileText />, area: 'initiative' },
    { to: '/tournee', label: 'Schweizer Tournee', icon: <LuCalendarDays />, area: 'tournee' },
    { to: '/innovation/marketing', label: 'Innovation', icon: <LuLightbulb />, area: 'innovation' },
    { to: '/bilddatenbank', label: 'Bilddatenbank', icon: <LuImage />, area: 'bildgenerator' },
    { to: '/email', label: 'News-E-Mail', icon: <LuMail />, count: open('email'), group: 'Kommunikation', area: 'kommunikation' },
    { to: '/linkedin', label: 'LinkedIn', icon: <LuLinkedin />, count: open('linkedin'), area: 'kommunikation' },
    { to: '/leserbrief', label: 'Leserbriefe', icon: <LuNewspaper />, count: mediaOpen('leserbrief'), area: 'kommunikation' },
    { to: '/kommentar', label: 'Kommentare', icon: <LuMessageSquare />, count: mediaOpen('kommentar'), area: 'kommunikation' },
    { to: '/medien', label: 'Mediensuche', icon: <LuSearch />, area: 'kommunikation' },
    { to: '/artikel', label: 'Grundpositionen', icon: <LuBookOpen />, group: 'Daten', area: 'daten' },
    { to: '/kontakte', label: 'Kontakte', icon: <LuUsers />, area: 'daten' },
    { to: '/social-media', label: 'Social-Media-Accounts', icon: <LuAtSign />, area: 'daten' },
    { to: '/entwuerfe', label: 'Alle Entwürfe', icon: <LuFileText />, area: 'kommunikation' },
    { to: '/statistik', label: 'Statistik', icon: <LuChartColumn />, area: 'daten' },
    { to: '/admin', label: 'Admin', icon: <LuShield />, group: 'Verwaltung', admin: true },
    { to: '/verlauf', label: 'Änderungsverlauf', icon: <LuHistory /> },
    { to: '/papierkorb', label: 'Archiv & Papierkorb', icon: <LuArchive /> },
    { to: '/einstellungen', label: 'Einstellungen', icon: <LuSettings />, count: conflicts.data.length || undefined },
    { to: '/hilfe', label: 'Hilfe', icon: <LuCircleHelp /> },
  ];
  // Unterschriften-Portal: eigener Bereich mit eigenem Menü (Verwaltung bleibt gemeinsam)
  const portal = path.startsWith('/portal');
  const portalNav: NavItem[] = [
    { to: '/portal/karte', label: 'Karte', icon: <LuMap />, group: 'Unterschriften' },
    { to: '/portal/verantwortliche', label: 'Gemeindeverantwortliche', icon: <LuContact /> },
    { to: '/portal/gemeinden', label: 'Gemeinden', icon: <LuTable2 /> },
    { to: '/portal/eingang', label: 'Eingang', icon: <LuInbox />, count: sigPending.data.length },
    { to: '/portal/auswertung', label: 'Auswertung', icon: <LuChartPie /> },
    ...allNav.filter((n) => ['/verlauf', '/papierkorb', '/einstellungen', '/hilfe'].includes(n.to)).map((n, i) => (i === 0 ? { ...n, group: 'Verwaltung' } : n)),
  ];
  const nav = (portal ? portalNav : allNav).filter((n) => (n.admin ? user.role === 'admin' : !n.area || canArea(user, n.area)));
  // Gruppenüberschriften erhalten, auch wenn das erste Element der Gruppe ausgeblendet ist
  let lastGroup = '';
  const navWithGroups = nav.map((n) => {
    const src = portal ? portalNav : allNav;
    const g = n.group ?? src.slice(0, src.indexOf(n) + 1).reverse().find((x) => x.group)?.group ?? '';
    const show = g !== lastGroup;
    lastGroup = g;
    return { ...n, group: show ? g : undefined };
  });

  const guard = (area: Area | 'admin', el: ReactNode) =>
    (area === 'admin' ? user.role === 'admin' : canArea(user, area)) ? (
      el
    ) : (
      <div className="page">
        <div className="alert warn">Für diesen Bereich fehlt Ihnen die Berechtigung. Bitte an die Administration wenden.</div>
      </div>
    );

  const page = useMemo(() => {
    const ch = path.slice(1);
    if (ch === 'email' || ch === 'linkedin' || ch === 'leserbrief' || ch === 'kommentar') return guard('kommunikation', <ChannelPage key={ch} channel={ch} />);
    if (path.startsWith('/entwurf/')) return guard('kommunikation', <Editor key={path} id={path.split('/')[2]} />);
    switch (path) {
      case '/portal':
      case '/portal/karte':
        return <PortalMapPage />;
      case '/portal/verantwortliche':
        return <PortalGvPage />;
      case '/portal/gemeinden':
        return <PortalGemeindenPage />;
      case '/portal/eingang':
        return <PortalEingangPage />;
      case '/portal/auswertung':
        return <PortalAuswertungPage />;
      case '/dashboard':
        return <Dashboard />;
      case '/grundrechtsinitiative':
        return guard('initiative', <InfoPage />);
      case '/strategie':
        return guard('initiative', <StrategyPage key="strat" />);
      case '/strategie/argumentation':
        return guard('initiative', <StrategyPage key="strat-a" focus="argumentation" />);
      case '/strategie/initiativtext':
        return guard('initiative', <DocPage key="it-i" docKey="initiativtext" title="Initiativtext" section="Initiative" />);
      case '/strategie/fragen':
        return guard('initiative', <StrategyPage key="strat-f" focus="fragen" />);
      case '/initiative/initiativtext':
        return guard('initiative', <DocPage key="it-i" docKey="initiativtext" title="Initiativtext" section="Initiative" />);
      case '/medienanfragen':
        return guard('medienanfragen', <RequestsPage />);
      case '/tournee':
        return guard('tournee', <TourPage />);
      case '/innovation/marketing':
        return guard('innovation', <InnovationPage />);
      case '/bilddatenbank':
      case '/bildgenerator':
        return guard('bildgenerator', <ImagePage />);
      case '/admin':
        return guard('admin', <AdminPage tab={params.get('tab') ?? 'benutzer'} />);
      case '/medien':
        return guard('kommunikation', <MediaPage />);
      case '/artikel':
        return guard('daten', <ArticlesPage />);
      case '/kontakte':
        return guard('daten', <ContactsPage />);
      case '/social-media':
        return guard('daten', <SocialPage />);
      case '/entwuerfe':
        return guard('kommunikation', <ChannelPage channel={null} />);
      case '/statistik':
        return guard('daten', <StatsPage />);
      case '/papierkorb':
        return <TrashPage />;
      case '/verlauf':
        return <HistoryPage />;
      case '/einstellungen':
        return <SettingsPage tab={params.get('tab') ?? 'allgemein'} />;
      case '/hilfe':
        return <HelpPage />;
      default:
        return <Dashboard />;
    }
  }, [path, params, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTheme = async () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    const next = { ...user, settings: { ...user.settings, theme: dark ? ('light' as const) : ('dark' as const) } };
    applyTheme(next);
    session.setUser(next);
    try {
      await save<User>('users', next, { perm: 'edit', note: 'Darstellung' });
    } catch {
      /* Nur-Lesen-Benutzer: nur für diese Sitzung */
    }
  };

  const us = undoState();
  const isCurrent = (to: string) => path === to || (to === '/entwuerfe' && path.startsWith('/entwurf/')) || (to === '/strategie' && path.startsWith('/strategie/'));
  return (
    <div className={`app ${collapsed ? 'collapsed' : ''} ${menuOpen ? 'menu-open' : ''}`}>
      <a href="#main" className="skip" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
        Zum Inhalt springen
      </a>
      <header className="topbar">
        <button className="btn ghost icon" aria-label={collapsed ? 'Menü ausklappen' : 'Menü einklappen'} onClick={() => (window.innerWidth < 760 ? setMenuOpen((o) => !o) : (setCollapsed(!collapsed), localStorage.setItem('hwa.sidebar', collapsed ? '0' : '1')))}>
          {window.innerWidth < 760 ? <LuMenu /> : <LuPanelLeft />}
        </button>
        <a className="brand" href={portal ? '#/portal/karte' : '#/dashboard'}>
          <img className="brand-logo" src="logo.png" alt="Grundrechtsinitiative" width={150} height={23} />
        </a>
        <nav className="area-switch" aria-label="Bereich wechseln">
          <a href="#/dashboard" aria-current={!portal ? 'page' : undefined}>
            <span className="as-long">Medien- und PR-Assistent</span>
            <span className="as-short">PR-Assistent</span>
            <span className="as-tiny">PR</span>
          </a>
          <a href="#/portal/karte" aria-current={portal ? 'page' : undefined}>
            <span className="as-long">Unterschriften-Portal</span>
            <span className="as-short">Unterschriften</span>
          </a>
        </nav>
        <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Suchen und Befehle (Strg+K)">
          <LuSearch aria-hidden /> <span className="st-label">Suchen in allen Bereichen …</span>
          <kbd>Strg K</kbd>
        </button>
        <span className="spacer" />
        <button className="btn ghost icon undo-btn" disabled={!us.canUndo} onClick={doUndo} title={us.undoLabel ? `Rückgängig: ${us.undoLabel} (Strg+Z)` : 'Rückgängig (Strg+Z)'} aria-label="Rückgängig">
          <LuUndo2 />
        </button>
        <button className="btn ghost icon undo-btn" disabled={!us.canRedo} onClick={doRedo} title="Wiederholen (Strg+Y)" aria-label="Wiederholen">
          <LuRedo2 />
        </button>
        <button className="btn ghost icon" onClick={toggleTheme} aria-label="Hell/Dunkel umschalten" title="Hell/Dunkel umschalten">
          {document.documentElement.dataset.theme === 'dark' ? <LuSun /> : <LuMoon />}
        </button>
        <button className="user-btn" onClick={() => setUserDlg('menu')} aria-label={`Angemeldet als ${user.name}. Konto`}>
          <Avatar name={user.name} src={user.avatar} />
          <span className="truncate user-name" style={{ maxWidth: 140 }}>
            {user.name}
          </span>
        </button>
      </header>
      <nav className="sidebar" aria-label="Hauptnavigation">
        {navWithGroups.map((n, i) => (
          <div key={`${n.to}-${n.label}-${i}`}>
            {n.group && <div className="nav-group">{n.group}</div>}
            <a className={`nav-link ${n.sub ? 'sub' : ''}`} href={`#${n.to}`} aria-current={!n.sub && n.icon && navWithGroups.some((x) => x.sub && x.to === n.to) ? undefined : isCurrent(n.to) ? 'page' : undefined} title={n.label}>
              {n.icon ?? <span className="sub-dot" aria-hidden />}
              <span>{n.label}</span>
              {!!n.count && <span className="count">{n.count}</span>}
            </a>
          </div>
        ))}
      </nav>
      <main className="main" id="main" tabIndex={-1}>
        <SharedNotices />
        {page}
      </main>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {userDlg === 'menu' && (
        <Modal title={user.name} onClose={() => setUserDlg(null)}>
          <div className="stack">
            <div className="small muted">
              {user.email} · persönliches Konto auf diesem Computer
            </div>
            <a className="btn" style={{ justifyContent: 'flex-start' }} href="#/einstellungen?tab=profil" onClick={() => setUserDlg(null)}>
              <LuSettings /> Profil, Signatur und Darstellung
            </a>
            <button className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => setUserDlg('password')}>
              <LuKeyRound /> Passwort ändern
            </button>
            <button className="btn" style={{ justifyContent: 'flex-start' }} onClick={onLogout}>
              <LuLogOut /> Abmelden
            </button>
          </div>
        </Modal>
      )}
      {userDlg === 'password' && (
        <Modal title="Passwort ändern" onClose={() => setUserDlg(null)}>
          <ChangePassword
            forced={false}
            account={{ id: user.id, name: user.name, email: user.email ?? '', role: user.role, areas: user.areas ?? null, locked: false, mustChange: false, master: false, createdAt: '', updatedAt: '', lastLogin: null }}
            onCancel={() => setUserDlg(null)}
            onDone={() => (toast('Passwort geändert'), setUserDlg(null))}
          />
        </Modal>
      )}
      {shortcuts && <ShortcutHelp onClose={() => setShortcuts(false)} />}
      <Toasts />
      <ConfirmHost />
      <ContextMenuHost />
    </div>
  );
}

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const rows = [
    ['Strg + K', 'Suchen und Befehle'],
    ['Strg + Z', 'Rückgängig'],
    ['Strg + Y', 'Wiederholen'],
    ['Strg + S', 'Speichern (in Editoren)'],
    ['Alt + 1 … 9', 'Übersicht, E-Mail, LinkedIn, Leserbriefe, Kommentare, Mediensuche, Artikel, Kontakte, Statistik'],
    ['Umschalt + Klick', 'Bereich in Tabellen auswählen'],
    ['Rechtsklick', 'Kontextmenü in Tabellen'],
    ['?', 'Diese Übersicht'],
  ];
  return (
    <Modal title="Tastenkombinationen" onClose={onClose}>
      <table className="data">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td className="nowrap">
                <kbd>{k}</kbd>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

export { setSetting };
