// Öffentliche Melde-Seite für Gemeindeverantwortliche: Stand der Unterschriften erfassen und als E-Mail an medien@grundrechtsinitiative.ch senden.
// Es gibt keinen Server: Die Seite speichert nichts ausser dem eigenen letzten Stand im Browser. Geprüft wird die Meldung im Unterschriften-Portal.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import { GemeindePicker } from '../components/GemeindePicker';
import { encodeReport, loadGemeinden, normalizeCode, REPORT_SUBJECT, REPORT_TO, type Gemeinde, type ReportEnvelope } from '../lib/portalformat';

const LS = 'gr.melden.v1';
type Row = { b: number; g: number; e: number; bg: number };
interface State {
  email: string;
  name: string;
  phone: string;
  street: string;
  zip: string;
  city: string;
  note: string;
  rows: Row[];
}
const EMPTY: State = { email: '', name: '', phone: '', street: '', zip: '', city: '', note: '', rows: [] };

function load(): State {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(LS) || '{}') };
  } catch {
    return EMPTY;
  }
}

const fmt = (n: number) => n.toLocaleString('de-CH');

function Melden() {
  const [all, setAll] = useState<Gemeinde[]>([]);
  const [loadErr, setLoadErr] = useState('');
  const [s, setS] = useState<State>(load);
  const [code, setCode] = useState('');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [err, setErr] = useState('');
  const [remember, setRemember] = useState(true);
  const [mailText, setMailText] = useState('');
  const names = useMemo(() => new Map(all.map((g) => [g.b, g])), [all]);

  useEffect(() => {
    loadGemeinden()
      .then(setAll)
      .catch((e) => setLoadErr(e.message));
  }, []);
  useEffect(() => {
    try {
      if (remember) localStorage.setItem(LS, JSON.stringify(s));
      else localStorage.removeItem(LS);
    } catch {
      /* privater Modus */
    }
  }, [s, remember]);

  const set = (k: keyof State) => (e: { target: { value: string } }) => setS({ ...s, [k]: e.target.value });
  const setRow = (b: number, k: keyof Row, v: string) => setS({ ...s, rows: s.rows.map((r) => (r.b === b ? { ...r, [k]: Math.max(0, Math.floor(Number(v) || 0)) } : r)) });
  const setGemeinden = (ids: number[]) => setS({ ...s, rows: ids.map((b) => s.rows.find((r) => r.b === b) ?? { b, g: 0, e: 0, bg: 0 }) });
  const sum = s.rows.reduce((t, r) => t + r.g + r.e + r.bg, 0);

  const next = () => {
    setErr('');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email.trim())) return setErr('Bitte Ihre E-Mail-Adresse eingeben (dieselbe, an die der Zugangscode geschickt wurde).');
    if (normalizeCode(code).length !== 8) return setErr('Der Zugangscode hat 8 Zeichen, z. B. ABCD-EF23.');
    setStep(2);
  };

  const build = () => {
    if (!s.name.trim()) return setErr('Bitte Ihren Namen eingeben.'), null;
    if (!s.rows.length) return setErr('Bitte mindestens eine Gemeinde wählen.'), null;
    setErr('');
    const env: ReportEnvelope = {
      v: 1,
      code: normalizeCode(code),
      email: s.email.trim().toLowerCase(),
      name: s.name.trim(),
      phone: s.phone.trim(),
      street: s.street.trim(),
      zip: s.zip.trim(),
      city: s.city.trim(),
      note: s.note.trim(),
      at: new Date().toISOString(),
      gemeinden: s.rows,
    };
    const text = encodeReport(env, names);
    setMailText(text);
    return { subject: `${REPORT_SUBJECT} – ${env.name}`, text };
  };

  const send = () => {
    const m = build();
    if (!m) return;
    const href = `mailto:${REPORT_TO}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.text.replace(/\n/g, '\r\n'))}`;
    setStep(3);
    window.location.href = href;
  };
  const copy = async () => {
    const m = build();
    if (!m) return;
    try {
      await navigator.clipboard.writeText(m.text);
      setStep(3);
    } catch {
      setStep(3);
    }
  };

  return (
    <div className="melden">
      <header className="melden-head">
        <img src="logo.png" alt="Grundrechtsinitiative" width={180} height={28} />
        <span className="melden-tag">Unterschriften melden</span>
      </header>
      <main className="melden-main">
        <h1>Stand der Unterschriften melden</h1>
        <p className="lead">
          Für Gemeindeverantwortliche der Grundrechtsinitiative. Tragen Sie ein, wie viele Unterschriften sich gerade in welchem Stadium befinden. Die Meldung geht als E-Mail an {REPORT_TO}.
        </p>
        {loadErr && <div className="alert err">{loadErr}</div>}

        {step === 1 && (
          <section className="card card-pad stack" aria-labelledby="s1">
            <h2 id="s1">1. Anmelden</h2>
            <label className="field">
              <span className="label">E-Mail-Adresse</span>
              <input className="input" type="email" autoComplete="email" value={s.email} onChange={set('email')} />
            </label>
            <label className="field">
              <span className="label">Zugangscode</span>
              <input className="input mono" autoComplete="off" spellCheck={false} placeholder="ABCD-EF23" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && next()} />
              <span className="help">Steht in der E-Mail, mit der Sie den Link zu dieser Seite erhalten haben. Bitte nicht weitergeben.</span>
            </label>
            {err && (
              <div className="alert err" role="alert">
                {err}
              </div>
            )}
            <div>
              <button className="btn primary" onClick={next}>
                Weiter
              </button>
            </div>
          </section>
        )}

        {step >= 2 && (
          <>
            <section className="card card-pad stack" aria-labelledby="s2">
              <h2 id="s2">2. Ihre Angaben</h2>
              <div className="form-grid">
                <label className="field">
                  <span className="label">Name</span>
                  <input className="input" autoComplete="name" value={s.name} onChange={set('name')} />
                </label>
                <label className="field">
                  <span className="label">Telefon</span>
                  <input className="input" type="tel" autoComplete="tel" value={s.phone} onChange={set('phone')} />
                </label>
                <label className="field">
                  <span className="label">Strasse und Nr.</span>
                  <input className="input" autoComplete="street-address" value={s.street} onChange={set('street')} />
                </label>
                <label className="field">
                  <span className="label">PLZ und Ort</span>
                  <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <input className="input" style={{ width: 90, flex: 'none' }} inputMode="numeric" autoComplete="postal-code" aria-label="PLZ" value={s.zip} onChange={set('zip')} />
                    <input className="input" style={{ flex: 1, minWidth: 0 }} autoComplete="address-level2" aria-label="Ort" value={s.city} onChange={set('city')} />
                  </span>
                </label>
              </div>
              <div className="small muted">
                Angemeldet als {s.email} ·{' '}
                <button className="linklike" onClick={() => setStep(1)}>
                  ändern
                </button>
              </div>
            </section>

            <section className="card card-pad stack" aria-labelledby="s3">
              <h2 id="s3">3. Gemeinden und Unterschriften</h2>
              <div className="field">
                <span className="label" id="gem-label">
                  Für diese Gemeinden bin ich verantwortlich
                </span>
                <GemeindePicker all={all} value={s.rows.map((r) => r.b)} onChange={setGemeinden} id="gem" />
              </div>
              {s.rows.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table className="data melden-table">
                    <thead>
                      <tr>
                        <th>Gemeinde</th>
                        <th className="num">
                          Gesammelt
                          <div className="help">noch bei mir</div>
                        </th>
                        <th className="num">
                          Eingereicht
                          <div className="help">bei der Gemeinde</div>
                        </th>
                        <th className="num">
                          Beglaubigt
                          <div className="help">bescheinigt</div>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.rows.map((r) => {
                        const g = names.get(r.b);
                        const lbl = g ? `${g.n} (${g.k})` : `BFS ${r.b}`;
                        return (
                          <tr key={r.b}>
                            <td>{lbl}</td>
                            {(['g', 'e', 'bg'] as const).map((k) => (
                              <td key={k} className="num">
                                <input className="input num-input" type="number" min={0} step={1} inputMode="numeric" aria-label={`${lbl}: ${k === 'g' ? 'gesammelt' : k === 'e' ? 'eingereicht' : 'beglaubigt'}`} value={r[k]} onChange={(e) => setRow(r.b, k, e.target.value)} />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>
                          <strong>Total</strong>
                        </td>
                        <td colSpan={3} className="num">
                          <strong>{fmt(sum)}</strong> Unterschriften
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              <p className="small muted">
                Jede Unterschrift zählt in genau einem Stadium: <strong>Gesammelt</strong> = bei Ihnen, noch nicht eingereicht · <strong>Eingereicht</strong> = bei der Gemeinde zur Stimmrechtsbescheinigung · <strong>Beglaubigt</strong> = bescheinigt zurück. Melden Sie immer den aktuellen Stand – er ersetzt Ihre letzte Meldung.
              </p>
              <label className="field">
                <span className="label">Bemerkung (optional)</span>
                <textarea className="textarea" rows={2} value={s.note} onChange={set('note')} />
              </label>
              <label className="row small" style={{ gap: 8 }}>
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Angaben auf diesem Gerät merken (ohne Zugangscode)
              </label>
              {err && (
                <div className="alert err" role="alert">
                  {err}
                </div>
              )}
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn primary" onClick={send}>
                  Meldung senden
                </button>
                <button className="btn" onClick={copy}>
                  E-Mail-Text kopieren
                </button>
              </div>
              <p className="small muted">
                «Meldung senden» öffnet Ihr E-Mail-Programm mit einer fertigen Nachricht an {REPORT_TO}. Bitte senden Sie sie von <strong>{s.email || 'Ihrer Adresse'}</strong> aus und verändern Sie den Teil zwischen «BEGINN MELDUNG» und «ENDE MELDUNG» nicht.
              </p>
            </section>
          </>
        )}

        {step === 3 && mailText && (
          <section className="card card-pad stack" aria-labelledby="s4">
            <h2 id="s4">Fast geschafft</h2>
            <p>
              Ihr E-Mail-Programm sollte sich mit der fertigen Nachricht geöffnet haben – bitte senden Sie sie ab. Hat es nicht geklappt? Dann kopieren Sie den Text unten und senden Sie ihn selbst an <strong>{REPORT_TO}</strong> mit dem Betreff «{REPORT_SUBJECT}».
            </p>
            <textarea className="textarea mono" rows={10} readOnly value={mailText} aria-label="Text der Meldung" onFocus={(e) => e.target.select()} />
          </section>
        )}
      </main>
      <footer className="melden-foot small muted">
        Grundrechtsinitiative · Diese Seite speichert nichts auf einem Server. Gemeindeverzeichnis: BFS, Stand 01.01.2026.
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Melden />);
