import { useEffect, useState } from 'react';
import { LuCopy, LuExternalLink, LuEye, LuEyeOff, LuKeyRound, LuLock, LuLockOpen, LuPencil, LuPlus, LuShieldCheck, LuTrash2, LuUserCheck, LuUserX } from 'react-icons/lu';
import { useLive } from '../components/hooks';
import { confirmDialog, Field, Modal, toast, toastError } from '../components/ui';
import { can, isActive, isLive, save, session, trash } from '../lib/repo';
import { ACCOUNT_STATUS_LABEL, SOCIAL_PLATFORMS, TWO_FACTOR_LABEL, type AccountStatus, type SocialAccount, type SocialPlatform, type TwoFactor, type VaultMember } from '../lib/types';
import { canReveal, grant, knownKids, lock, missingFor, onVaultChange, reveal, revoke, seal, unlock, vaultState } from '../lib/vault';

const ch = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
const platformLabel = (p: SocialPlatform) => SOCIAL_PLATFORMS.find((x) => x.id === p)?.label ?? p;
const BADGE: Record<AccountStatus, string> = { aktiv: 'ok', geplant: 'info', inaktiv: '' };

function useVault() {
  const [, force] = useState(0);
  useEffect(() => onVaultChange(() => force((x) => x + 1)), []);
  return vaultState();
}

/** Zwischenablage: nach 30 Sekunden wieder leeren. */
async function copySecret(text: string, what: string) {
  await navigator.clipboard.writeText(text);
  toast(`${what} kopiert – die Zwischenablage wird nach 30 Sekunden geleert`);
  setTimeout(() => navigator.clipboard.writeText('').catch(() => undefined), 30000);
}

export function SocialPage() {
  const accounts = useLive<SocialAccount>('socialAccounts', isActive).data;
  const members = useLive<VaultMember>('vaultMembers', isLive).data;
  const vs = useVault();
  const [edit, setEdit] = useState<Partial<SocialAccount> | null>(null);
  const [shown, setShown] = useState<Record<string, string>>({});
  useEffect(() => {
    if (vs !== 'offen') setShown({});
  }, [vs]);

  const toggleShow = async (a: SocialAccount) => {
    if (shown[a.id] !== undefined) return setShown(({ [a.id]: _, ...rest }) => rest);
    try {
      const pw = await reveal(a.password);
      setShown((s) => ({ ...s, [a.id]: pw }));
      setTimeout(() => setShown(({ [a.id]: _, ...rest }) => rest), 30000);
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Social-Media-Accounts</h1>
          <div className="sub">Zugangsdaten der Social-Media-Accounts der Grundrechtsinitiative. Passwörter und Wiederherstellungscodes liegen verschlüsselt im Passwort-Tresor, der sich nur mit dem eigenen Login-Passwort öffnen lässt.</div>
        </div>
        <div className="actions">
          <button className="btn primary" disabled={!can('edit')} onClick={() => setEdit({ platform: 'linkedin' })}>
            <LuPlus /> Account erfassen
          </button>
        </div>
      </div>

      <VaultBar state={vs} members={members} />

      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table className="data" aria-label="Social-Media-Accounts">
            <thead>
              <tr>
                <th>Plattform</th>
                <th>Account</th>
                <th>Login</th>
                <th>Passwort</th>
                <th>Zwei-Faktor</th>
                <th>Verantwortlich</th>
                <th>Status</th>
                <th aria-label="Aktionen" />
              </tr>
            </thead>
            <tbody>
              {SOCIAL_PLATFORMS.map((p) => {
                const list = accounts.filter((a) => a.platform === p.id).sort((a, b) => a.name.localeCompare(b.name, 'de-CH'));
                if (!list.length)
                  return (
                    <tr key={p.id} data-platform={p.id}>
                      <td>
                        <strong>{p.label}</strong>
                      </td>
                      <td colSpan={6} className="muted small">
                        Noch nicht erfasst
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn sm" disabled={!can('edit')} onClick={() => setEdit({ platform: p.id })} aria-label={`${p.label} erfassen`}>
                          <LuPlus /> Erfassen
                        </button>
                      </td>
                    </tr>
                  );
                return list.map((a, i) => (
                      <tr key={a.id} data-platform={p.id}>
                        <td>{i === 0 && <strong>{p.label}</strong>}</td>
                        <td>
                          <div className="cell-main" onClick={() => setEdit(a)}>
                            {a.name || <span className="muted">ohne Namen</span>}
                          </div>
                          <div className="small muted">
                            {a.handle}
                            {a.url && (
                              <>
                                {a.handle ? ' · ' : ''}
                                <a href={a.url} target="_blank" rel="noopener noreferrer">
                                  Profil <LuExternalLink aria-hidden />
                                </a>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="small">{a.login || '–'}</td>
                        <td className="small nowrap">
                          {!a.password ? (
                            <span className="muted">nicht hinterlegt</span>
                          ) : canReveal(a.password) ? (
                            <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                              <span className="mono" aria-live="polite">
                                {shown[a.id] ?? '••••••••••'}
                              </span>
                              <button className="btn sm icon" title={shown[a.id] !== undefined ? 'Verbergen' : 'Anzeigen (30 Sekunden)'} aria-label={`Passwort ${a.name} ${shown[a.id] !== undefined ? 'verbergen' : 'anzeigen'}`} onClick={() => toggleShow(a)}>
                                {shown[a.id] !== undefined ? <LuEyeOff /> : <LuEye />}
                              </button>
                              <button className="btn sm icon" title="Kopieren" aria-label={`Passwort ${a.name} kopieren`} onClick={() => reveal(a.password).then((pw) => copySecret(pw, 'Passwort')).catch(toastError)}>
                                <LuCopy />
                              </button>
                            </span>
                          ) : (
                            <span className="muted">
                              <LuLock aria-hidden /> {vs === 'offen' ? 'kein Zugriff' : 'gesperrt'}
                            </span>
                          )}
                          {a.passwordChangedAt && <div className="muted">geändert {ch(a.passwordChangedAt)}</div>}
                        </td>
                        <td className="small">
                          {TWO_FACTOR_LABEL[a.twoFactor ?? '']}
                          {a.twoFactorTarget && <div className="muted">{a.twoFactorTarget}</div>}
                        </td>
                        <td className="small">{a.owner || '–'}</td>
                        <td>
                          <span className={`badge ${BADGE[a.status]}`}>{ACCOUNT_STATUS_LABEL[a.status]}</span>
                        </td>
                        <td style={{ textAlign: 'right' }} className="nowrap">
                          <button className="btn sm icon" title="Bearbeiten" aria-label={`${a.name} bearbeiten`} onClick={() => setEdit(a)}>
                            <LuPencil />
                          </button>
                          <button
                            className="btn sm icon"
                            title="In den Papierkorb"
                            aria-label={`${a.name} löschen`}
                            disabled={!can('delete')}
                            onClick={async () => {
                              if (await confirmDialog({ title: 'Account entfernen?', text: `«${platformLabel(a.platform)}: ${a.name}» kommt in den Papierkorb. Der Account auf der Plattform selbst bleibt bestehen.`, confirm: 'In den Papierkorb', danger: true }))
                                trash('socialAccounts', [a.id]).then(() => toast('Im Papierkorb')).catch(toastError);
                            }}
                          >
                            <LuTrash2 />
                          </button>
                        </td>
                      </tr>
                    ));
              })}
            </tbody>
          </table>
        </div>
      </div>
      {edit && <AccountDialog value={edit} vault={vs} onClose={() => setEdit(null)} />}
    </div>
  );
}

function VaultBar({ state, members }: { state: string; members: VaultMember[] }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const me = session.user?.id;
  const others = members.filter((m) => m.id !== me);
  const pending = state === 'offen' ? others.filter((m) => missingFor(m).length) : [];
  const open = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const s = await unlock(pw);
      setPw('');
      toast(s === 'offen' ? 'Passwort-Tresor geöffnet' : 'Zugang eingerichtet – eine Person mit Zugriff muss ihn noch freigeben');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  };
  if (state === 'gesperrt')
    return (
      <form className="alert info" onSubmit={open} style={{ marginBottom: 16 }} aria-label="Passwort-Tresor öffnen">
        <LuLock aria-hidden />
        <div className="grow">
          <strong>Passwort-Tresor gesperrt</strong>
          <div className="small">Zum Anzeigen, Kopieren oder Ändern von Passwörtern mit Ihrem Login-Passwort öffnen. Er sperrt sich nach 15 Minuten wieder.</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="input" type="password" autoComplete="current-password" aria-label="Login-Passwort" placeholder="Login-Passwort" value={pw} onChange={(e) => setPw(e.target.value)} style={{ maxWidth: 260 }} />
            <button className="btn primary" type="submit" disabled={busy || !pw}>
              <LuLockOpen /> {busy ? 'Wird geöffnet …' : 'Tresor öffnen'}
            </button>
          </div>
          {err && (
            <div className="small" role="alert" style={{ marginTop: 6, color: 'var(--err, #b00020)' }}>
              {err}
            </div>
          )}
        </div>
      </form>
    );
  if (state === 'wartet')
    return (
      <div className="alert warn" style={{ marginBottom: 16 }} role="status">
        <LuKeyRound aria-hidden />
        <div className="grow">
          <strong>Warten auf Freigabe</strong>
          <div className="small">Ihr Zugang zum Passwort-Tresor ist eingerichtet. Eine Person mit Zugriff muss ihn auf ihrem Computer freigeben (Social-Media-Accounts → «Freigeben»); danach synchronisieren und den Tresor erneut öffnen.</div>
        </div>
        <button className="btn sm" onClick={lock}>
          Schliessen
        </button>
      </div>
    );
  return (
    <div className="alert ok" style={{ marginBottom: 16 }} role="status">
      <LuShieldCheck aria-hidden />
      <div className="grow">
        <strong>Passwort-Tresor geöffnet</strong>
        <div className="small">
          Zugriff haben: {members.filter((m) => Object.keys(m.keys ?? {}).some((k) => knownKids().includes(k))).map((m) => m.name).join(', ') || '–'}
        </div>
        {pending.map((m) => (
          <div key={m.id} className="row small" style={{ marginTop: 6 }}>
            <span>
              <strong>{m.name}</strong> wartet auf Zugriff.
            </span>
            <button className="btn sm" onClick={() => grant(m).then(() => toast(`Zugriff für ${m.name} freigegeben – bitte synchronisieren`)).catch(toastError)}>
              <LuUserCheck /> Freigeben
            </button>
          </div>
        ))}
        {others
          .filter((m) => !missingFor(m).length && Object.keys(m.keys ?? {}).length)
          .map((m) => (
            <div key={m.id} className="row small" style={{ marginTop: 6 }}>
              <span>{m.name}</span>
              <button
                className="btn sm"
                onClick={async () => {
                  if (await confirmDialog({ title: `Zugriff für ${m.name} entziehen?`, text: 'Die Person kann den Tresor danach nicht mehr öffnen. Passwörter, die sie bereits gesehen hat, sollten auf den Plattformen geändert werden.', confirm: 'Zugriff entziehen', danger: true }))
                    revoke(m).then(() => toast('Zugriff entzogen')).catch(toastError);
                }}
              >
                <LuUserX /> Zugriff entziehen
              </button>
            </div>
          ))}
      </div>
      <button className="btn sm" onClick={lock}>
        <LuLock /> Sperren
      </button>
    </div>
  );
}

function AccountDialog({ value, vault, onClose }: { value: Partial<SocialAccount>; vault: string; onClose: () => void }) {
  const isNew = !value.id;
  const [f, setF] = useState<Partial<SocialAccount>>({ name: '', handle: '', url: '', login: '', twoFactor: '', twoFactorTarget: '', recoveryContact: '', owner: session.user?.name ?? '', status: 'aktiv', notes: '', password: null, recovery: null, ...value });
  const [pw, setPw] = useState<string | null>(null); // null = unverändert
  const [rec, setRec] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ro = !can('edit');
  const open = vault === 'offen';
  const pwEditable = open && (!f.password || canReveal(f.password));
  const recEditable = open && (!f.recovery || canReveal(f.recovery));
  const meta = SOCIAL_PLATFORMS.find((p) => p.id === f.platform);

  useEffect(() => {
    if (!open) return;
    if (f.password && canReveal(f.password)) reveal(f.password).then(setPw).catch(() => undefined);
    if (f.recovery && canReveal(f.recovery)) reveal(f.recovery).then(setRec).catch(() => undefined);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (!f.name?.trim()) return setErr('Bitte den Namen des Accounts eingeben (z. B. «Grundrechtsinitiative»).');
    if (f.url && !/^https?:\/\/\S+$/i.test(f.url.trim())) return setErr('Der Profil-Link muss mit https:// beginnen.');
    try {
      const oldPw = f.password && canReveal(f.password) ? await reveal(f.password) : null;
      const patch: Partial<SocialAccount> = {
        ...f,
        name: f.name.trim(),
        handle: (f.handle ?? '').trim(),
        url: (f.url ?? '').trim(),
        login: (f.login ?? '').trim(),
        owner: (f.owner ?? '').trim(),
      };
      if (pw !== null && pwEditable) {
        patch.password = await seal(pw);
        if (pw !== (oldPw ?? '')) patch.passwordChangedAt = pw ? new Date().toISOString() : null;
      }
      if (rec !== null && recEditable) patch.recovery = await seal(rec.trim());
      await save<SocialAccount>('socialAccounts', patch, { note: isNew ? 'Account erfasst' : undefined });
      toast(isNew ? 'Account erfasst' : 'Gespeichert');
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal
      title={isNew ? 'Social-Media-Account erfassen' : `${platformLabel(f.platform as SocialPlatform)}: ${value.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={ro} onClick={submit}>
            Speichern
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Plattform" htmlFor="sa-p">
          <select id="sa-p" className="select" value={f.platform} disabled={ro} onChange={(e) => setF({ ...f, platform: e.target.value as SocialPlatform })}>
            {SOCIAL_PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status" htmlFor="sa-st">
          <select id="sa-st" className="select" value={f.status} disabled={ro} onChange={(e) => setF({ ...f, status: e.target.value as AccountStatus })}>
            {(Object.keys(ACCOUNT_STATUS_LABEL) as AccountStatus[]).map((s) => (
              <option key={s} value={s}>
                {ACCOUNT_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Name des Accounts" htmlFor="sa-n" help="Seite, Profil, Kanal oder Gruppe">
          <input id="sa-n" className="input" value={f.name} readOnly={ro} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Benutzername / Handle" htmlFor="sa-h">
          <input id="sa-h" className="input" value={f.handle} readOnly={ro} placeholder="@…" onChange={(e) => setF({ ...f, handle: e.target.value })} />
        </Field>
        <Field label="Profil-Link" htmlFor="sa-u" className="full">
          <input id="sa-u" className="input" value={f.url} readOnly={ro} placeholder="https://" onChange={(e) => setF({ ...f, url: e.target.value })} />
        </Field>
        <Field label="Login" htmlFor="sa-l" help={meta?.login}>
          <input id="sa-l" className="input" value={f.login} readOnly={ro} autoComplete="off" onChange={(e) => setF({ ...f, login: e.target.value })} />
        </Field>
        <Field label="Passwort" htmlFor="sa-pw" help={!open ? 'Tresor öffnen, um das Passwort zu ändern.' : pwEditable ? 'Verschlüsselt gespeichert' : 'Kein Zugriff auf diesen Schlüssel.'}>
          <div className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
            <input
              id="sa-pw"
              className="input"
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              value={pwEditable ? (pw ?? '') : f.password ? '••••••••••' : ''}
              disabled={ro || !pwEditable}
              onChange={(e) => setPw(e.target.value)}
            />
            <button type="button" className="btn icon" disabled={!pwEditable} aria-label={showPw ? 'Passwort verbergen' : 'Passwort anzeigen'} onClick={() => setShowPw((x) => !x)}>
              {showPw ? <LuEyeOff /> : <LuEye />}
            </button>
          </div>
        </Field>
        <Field label="Zwei-Faktor-Anmeldung" htmlFor="sa-2f">
          <select id="sa-2f" className="select" value={f.twoFactor} disabled={ro} onChange={(e) => setF({ ...f, twoFactor: e.target.value as TwoFactor })}>
            {(Object.keys(TWO_FACTOR_LABEL) as TwoFactor[]).map((k) => (
              <option key={k} value={k}>
                {TWO_FACTOR_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Zweiter Faktor geht an" htmlFor="sa-2t" help="Telefonnummer, E-Mail oder Gerät/App">
          <input id="sa-2t" className="input" value={f.twoFactorTarget} readOnly={ro} onChange={(e) => setF({ ...f, twoFactorTarget: e.target.value })} />
        </Field>
        <Field label="Wiederherstellungs-E-Mail / -Telefon" htmlFor="sa-rc">
          <input id="sa-rc" className="input" value={f.recoveryContact} readOnly={ro} onChange={(e) => setF({ ...f, recoveryContact: e.target.value })} />
        </Field>
        <Field label="Verantwortlich" htmlFor="sa-o">
          <input id="sa-o" className="input" value={f.owner} readOnly={ro} onChange={(e) => setF({ ...f, owner: e.target.value })} />
        </Field>
        <Field label="Wiederherstellungscodes" htmlFor="sa-codes" className="full" help={recEditable ? 'Verschlüsselt gespeichert' : open ? 'Kein Zugriff auf diesen Schlüssel.' : 'Tresor öffnen, um die Codes zu sehen oder zu ändern.'}>
          <textarea id="sa-codes" className="textarea mono" rows={3} value={recEditable ? (rec ?? '') : f.recovery ? '••••••••••' : ''} disabled={ro || !recEditable} onChange={(e) => setRec(e.target.value)} />
        </Field>
        <Field label="Notizen" htmlFor="sa-no" className="full" help="Keine Passwörter hier eintragen – Notizen sind nicht verschlüsselt.">
          <textarea id="sa-no" className="textarea" rows={2} value={f.notes} readOnly={ro} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        {err && (
          <div className="alert err small full" role="alert">
            {err}
          </div>
        )}
      </div>
    </Modal>
  );
}
