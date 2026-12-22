import { LuBookOpen, LuDatabase, LuFolderSync, LuLinkedin, LuMail, LuNewspaper, LuSearch, LuTriangleAlert } from 'react-icons/lu';
import { useLive, useSetting } from '../components/hooks';
import { Empty, Progress } from '../components/ui';
import { BarChart } from '../components/Charts';
import { canArea, isActive, session } from '../lib/repo';
import { activityByDay, byChannel } from '../lib/stats';
import { CHANNEL_LABEL, STATUS_LABEL, type Article, type ChangeEntry, type Conflict, type Contact, type Draft, type Idea, type MediaItem, type MediaRequest, type NewsPlan, type SyncEntry, type TourEvent } from '../lib/types';
import { isOpen, planAlerts } from '../lib/newsplan';
import { PLAN_STATUS_LABEL } from '../lib/types';
import { isOverdue } from '../lib/requests';
import { fmtDate, fmtDateTime } from '../lib/util';
import { useShared } from '../components/KDrive';

export function Dashboard() {
  const drafts = useLive<Draft>('drafts', isActive).data;
  const media = useLive<MediaItem>('media', isActive).data;
  const articles = useLive<Article>('articles', isActive).data;
  const contacts = useLive<Contact>('contacts', (c) => isActive(c) && c.active).data;
  const log = useLive<ChangeEntry>('changelog').data;
  const sync = useLive<SyncEntry>('syncHistory').data;
  const conflicts = useLive<Conflict>('conflicts', (c) => !c.resolvedAt).data;
  const requests = useLive<MediaRequest>('mediaRequests', isActive).data;
  const events = useLive<TourEvent>('events', isActive).data;
  const ideas = useLive<Idea>('ideas', isActive).data;
  const plans = useLive<NewsPlan>('newsPlans', isActive).data;
  const u = session.user;
  const todayYmd = new Date().toLocaleDateString('sv-SE');
  const nextEvents = events.filter((e) => e.date >= todayYmd && e.status !== 'abgesagt').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 4);
  const openPlans = plans.filter((p) => isOpen(p) && p.status !== 'verschoben').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const nextPlan = openPlans.find((p) => p.date >= todayYmd);
  const planAlertCount = openPlans.filter((p) => planAlerts(p, todayYmd, drafts.find((d) => d.id === p.draftId)).some((a) => a.kind !== 'ohne_entwurf')).length;
  const openReq = requests.filter((r) => r.status === 'neu' || r.status === 'in_bearbeitung');
  const [lastBackup] = useSetting<string | null>('lastBackupAt', null);
  const [interval] = useSetting<number>('backupIntervalDays', 7);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const sentMonth = drafts.filter((d) => d.sentAt && d.sentAt >= monthStart.toISOString()).length;
  const openDrafts = drafts.filter((d) => d.status === 'entwurf' || d.status === 'bereit');
  const mediaTotal = media.length * 2;
  const mediaDone = media.reduce((n, m) => n + (m.state.leserbrief !== 'offen' ? 1 : 0) + (m.state.kommentar !== 'offen' ? 1 : 0), 0);
  const recent = [...drafts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  const activity = [...log].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  const shared = useShared();
  const backupDue = interval > 0 && (!lastBackup || Date.now() - new Date(lastBackup).getTime() > interval * 86400000);
  const openMedia = (k: 'leserbrief' | 'kommentar') => media.filter((m) => m.state[k] === 'offen').length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Guten Tag, {session.user?.name.split(' ')[0]}</h1>
          <div className="sub">Übersicht vom {fmtDate(new Date().toISOString())}</div>
        </div>
        <div className="actions">
          <a className="btn" href="#/medien">
            <LuSearch /> Medien suchen
          </a>
          <a className="btn" href="#/linkedin?neu=1">
            <LuLinkedin /> LinkedIn-Beitrag
          </a>
          <a className="btn primary" href="#/email?neu=1">
            <LuMail /> Neue E-Mail
          </a>
        </div>
      </div>

      {(backupDue || conflicts.length > 0 || articles.length === 0) && (
        <div className="stack" style={{ marginBottom: 16 }}>
          {articles.length === 0 && (
            <div className="alert info">
              <LuBookOpen aria-hidden />
              <div className="grow">
                <strong>Noch keine Grundpositionen geladen.</strong> Alle Entwürfe entstehen aus den Grundpositionen im Quellenordner (Word, PDF). Der lokale Helfer muss laufen.
              </div>
              <a className="btn sm" href="#/artikel">
                Grundpositionen öffnen
              </a>
            </div>
          )}
          {conflicts.length > 0 && (
            <div className="alert warn">
              <LuTriangleAlert aria-hidden />
              <div className="grow">
                <strong>{conflicts.length} Konflikt(e)</strong> beim gleichzeitigen Bearbeiten warten auf Ihre Entscheidung.
              </div>
              <a className="btn sm" href="#/einstellungen?tab=sync">
                Konflikte lösen
              </a>
            </div>
          )}
          {backupDue && (
            <div className="alert warn">
              <LuDatabase aria-hidden />
              <div className="grow">{lastBackup ? `Letzte Datensicherung am ${fmtDate(lastBackup)} – älter als ${interval} Tage.` : 'Es wurde noch keine Datensicherung erstellt.'}</div>
              <a className="btn sm" href="#/einstellungen?tab=sicherung">
                Jetzt sichern
              </a>
            </div>
          )}
        </div>
      )}

      {(canArea(u, 'kommunikation') || canArea(u, 'medienanfragen') || canArea(u, 'tournee') || canArea(u, 'innovation')) && (
        <div className="grid g-4" style={{ marginBottom: 16 }}>
          {canArea(u, 'kommunikation') && (
            <a className="card kpi kpi-link" href="#/email">
              <span className="label">Nächste News-E-Mail</span>
              <span className="value">{nextPlan ? nextPlan.date.split('-').reverse().join('.') : '–'}</span>
              <span className="hint truncate">
                {planAlertCount ? (
                  <span className="badge err">{planAlertCount} Versand/Entwurf überfällig</span>
                ) : nextPlan ? (
                  `${nextPlan.topic || 'Thema offen'} · ${PLAN_STATUS_LABEL[nextPlan.status]}`
                ) : (
                  'Kein Versand geplant'
                )}
              </span>
            </a>
          )}
          {canArea(u, 'medienanfragen') && (
            <a className="card kpi kpi-link" href="#/medienanfragen">
              <span className="label">Offene Medienanfragen</span>
              <span className="value">{openReq.length}</span>
              <span className="hint">{openReq.filter(isOverdue).length ? <span className="badge err">{openReq.filter(isOverdue).length} Frist überschritten</span> : `${requests.filter((r) => r.status === 'neu').length} neu`}</span>
            </a>
          )}
          {canArea(u, 'tournee') && (
            <a className="card kpi kpi-link" href="#/tournee">
              <span className="label">Schweizer Tournee</span>
              <span className="value">{events.filter((e) => e.date >= todayYmd && e.status !== 'abgesagt').length}</span>
              <span className="hint truncate">{nextEvents[0] ? `Nächster: ${nextEvents[0].name}, ${nextEvents[0].date.split('-').reverse().join('.')}${nextEvents[0].time ? ` ${nextEvents[0].time}` : ''}` : 'Keine kommenden Veranstaltungen'}</span>
            </a>
          )}
          {canArea(u, 'innovation') && (
            <a className="card kpi kpi-link" href="#/innovation/marketing">
              <span className="label">Ideen weiterverfolgen</span>
              <span className="value">{ideas.filter((i) => i.rating === 'weiterverfolgen').length}</span>
              <span className="hint">{ideas.filter((i) => i.rating === 'offen').length} noch nicht bewertet</span>
            </a>
          )}
        </div>
      )}

      <div className="grid g-4" style={{ marginBottom: 16 }}>
        <a className="card kpi kpi-link" href="#/entwuerfe">
          <span className="label">Offene Entwürfe</span>
          <span className="value">{openDrafts.length}</span>
          <span className="hint">{drafts.length} Entwürfe insgesamt</span>
        </a>
        <a className="card kpi kpi-link" href="#/statistik">
          <span className="label">Versendet diesen Monat</span>
          <span className="value">{sentMonth}</span>
          <span className="hint">E-Mails, Beiträge, Leserbriefe</span>
        </a>
        <a className="card kpi kpi-link" href="#/leserbrief">
          <span className="label">Medienartikel offen</span>
          <span className="value">{openMedia('leserbrief') + openMedia('kommentar')}</span>
          <span className="hint">
            {openMedia('leserbrief')} Leserbrief · {openMedia('kommentar')} Kommentar
          </span>
        </a>
        <a className="card kpi kpi-link" href="#/artikel">
          <span className="label">Grundlagen</span>
          <span className="value">{articles.length}</span>
          <span className="hint">
            Grundpositionen · {contacts.length} aktive Kontakte
          </span>
        </a>
      </div>

      <div className="grid g-main">
        <div className="stack">
          <section className="card" aria-labelledby="d-recent">
            <div className="card-head">
              <h2 id="d-recent">Zuletzt bearbeitet</h2>
              <div className="actions">
                <a className="btn sm ghost" href="#/entwuerfe">
                  Alle anzeigen
                </a>
              </div>
            </div>
            {recent.length ? (
              <ul className="list">
                {recent.map((d) => (
                  <li key={d.id}>
                    <div className="grow">
                      <a href={`#/entwurf/${d.id}`} style={{ fontWeight: 600, color: 'var(--text-strong)', textDecoration: 'none' }}>
                        {d.title || '(ohne Titel)'}
                      </a>
                      <div className="small muted">
                        {CHANNEL_LABEL[d.channel]} · geändert {fmtDateTime(d.updatedAt)}
                      </div>
                    </div>
                    <span className={`badge ${d.status === 'entwurf' ? '' : d.status === 'bereit' ? 'info' : 'ok'}`}>{STATUS_LABEL[d.status]}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Noch keine Entwürfe">Beginnen Sie mit einer E-Mail, einem LinkedIn-Beitrag oder einem Leserbrief.</Empty>
            )}
          </section>
          <section className="card" aria-labelledby="d-stats">
            <div className="card-head">
              <h2 id="d-stats">Aktivität der letzten 30 Tage</h2>
              <div className="actions">
                <a className="btn sm ghost" href="#/statistik">
                  Zur Statistik
                </a>
              </div>
            </div>
            <div className="card-pad">
              <BarChart data={activityByDay(log, 30).map((b, i) => ({ ...b, label: i % 5 === 0 ? b.label : '' }))} height={160} />
              <div className="grid g-4" style={{ marginTop: 12 }}>
                {byChannel(drafts).map((b) => (
                  <div key={b.key}>
                    <div className="small muted">{b.label}</div>
                    <strong style={{ fontSize: '1.2rem' }}>{b.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
        <div className="stack">
          <section className="card card-pad" aria-labelledby="d-progress">
            <h2 id="d-progress" style={{ marginBottom: 12 }}>
              Medienartikel bearbeitet
            </h2>
            <Progress value={mediaTotal ? (mediaDone / mediaTotal) * 100 : 0} label="Anteil bearbeiteter Medienartikel" />
            <div className="small muted" style={{ marginTop: 6 }}>
              {mediaTotal ? `${Math.round((mediaDone / mediaTotal) * 100)} % · ${mediaDone} von ${mediaTotal} Entscheidungen (Leserbrief und Kommentar)` : 'Noch keine Medienartikel gefunden.'}
            </div>
          </section>
          <section className="card card-pad" aria-labelledby="d-open">
            <h2 id="d-open" style={{ marginBottom: 10 }}>
              Offene Vorgänge
            </h2>
            <ul className="list" style={{ margin: '0 -20px' }}>
              {(['email', 'linkedin', 'leserbrief', 'kommentar'] as const).map((c) => {
                const n = openDrafts.filter((d) => d.channel === c).length;
                return (
                  <li key={c}>
                    <a className="grow" href={`#/${c}`} style={{ color: 'var(--text-strong)', textDecoration: 'none' }}>
                      {CHANNEL_LABEL[c]}
                    </a>
                    <span className="badge">{n} offen</span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="card card-pad" aria-labelledby="d-sys">
            <h2 id="d-sys" style={{ marginBottom: 10 }}>
              kDrive & Sicherung
            </h2>
            <div className="stack small">
              <div className="row">
                <LuFolderSync aria-hidden />
                <span className="grow" style={{ flex: 1 }}>
                  Gemeinsame Daten
                </span>
                <strong>{shared.active ? (shared.online ? `verbunden${shared.lastPullAt ? `, ${fmtDateTime(shared.lastPullAt)}` : ''}` : 'nur lesen') : 'nicht verbunden'}</strong>
              </div>
              <div className="row">
                <LuDatabase aria-hidden />
                <span style={{ flex: 1 }}>Letzte Datensicherung</span>
                <strong>
                  <span className={`dot ${backupDue ? 'warn' : 'ok'}`} />
                  {lastBackup ? fmtDateTime(lastBackup) : 'noch nie'}
                </strong>
              </div>
              <div className="row">
                <a className="btn sm" href="#/einstellungen?tab=sync">
                  kDrive
                </a>
                <a className="btn sm" href="#/einstellungen?tab=sicherung">
                  Sichern
                </a>
              </div>
            </div>
          </section>
          <section className="card" aria-labelledby="d-act">
            <div className="card-head">
              <h2 id="d-act">Aktuelle Aktivitäten</h2>
              <div className="actions">
                <a className="btn sm ghost" href="#/verlauf">
                  Verlauf
                </a>
              </div>
            </div>
            {activity.length ? (
              <ul className="list small">
                {activity.map((e) => (
                  <li key={e.id}>
                    <div className="grow">
                      <div className="truncate">
                        <strong>{e.userName ?? 'System'}</strong> · {e.action} · {e.recordLabel}
                      </div>
                      <div className="muted">{fmtDateTime(e.at)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Keine Aktivitäten" />
            )}
          </section>
        </div>
      </div>
      <p className="small muted" style={{ marginTop: 16 }}>
        <LuNewspaper aria-hidden style={{ verticalAlign: -2 }} /> Leserbriefe und Kommentare entstehen aus gefundenen Medienartikeln – siehe «Mediensuche».
      </p>
    </div>
  );
}
