import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuArrowLeft,
  LuBold,
  LuCheck,
  LuClipboardCopy,
  LuCopy,
  LuExternalLink,
  LuFileDown,
  LuHighlighter,
  LuImage,
  LuPlug,
  LuScissors,
  LuSend,
  LuTestTube,
  LuTrash2,
  LuWand,
  LuX,
} from 'react-icons/lu';
import * as db from '../lib/db';
import { navigate, useHotkey, useLive } from '../components/hooks';
import { confirmDialog, Dropzone, Empty, Field, Modal, toast, toastError } from '../components/ui';
import {
  buildChatPrompt,
  buildImagePrompt,
  buildTemplate,
  cleanPastedAnswer,
  countChars,
  fitToLimit,
  fullLetter,
  stripMarkup,
  toHtml,
  toLinkedInText,
} from '../lib/compose';
import { getDefaults, markDone, logSend, type Defaults } from '../lib/drafts';
import * as helper from '../lib/helper';
import { letterPdf } from '../lib/pdfLazy';
import { can, isActive, log, save, session, trash } from '../lib/repo';
import { CHANNEL_LABEL, LIMITS, STATUS_LABEL, type Article, type ChangeEntry, type Contact, type Draft, type FileRec, type MediaItem } from '../lib/types';
import { blobToBase64, download, fmtDate, fmtDateTime, nowIso, uuid, plural } from '../lib/util';
import { isEmail, validateDraft } from '../lib/validate';
import { sanitizeSignature, signatureText } from '../components/SignatureEditor';
import { ImagePicker } from '../components/ImagePicker';

export function Editor({ id }: { id: string }) {
  const [d, setD] = useState<Draft | null>(null);
  const [missing, setMissing] = useState(false);
  const baseline = useRef<Draft | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [defs, setDefs] = useState<Defaults | null>(null);
  const articles = useLive<Article>('articles', isActive).data;
  const contacts = useLive<Contact>('contacts', (c) => isActive(c) && c.active).data;
  const [media, setMedia] = useState<MediaItem | null>(null);
  const [image, setImage] = useState<FileRec | null>(null);
  const [helperState, setHelperState] = useState<helper.HelperStatus | null | 'offline'>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState<null | 'email' | 'test' | 'linkedin' | 'leserbrief'>(null);
  const [busy, setBusy] = useState(false);
  const [recQ, setRecQ] = useState('');
  const [pickImg, setPickImg] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const readonly = !can('edit') || (d ? d.status === 'gesendet' || d.status === 'veroeffentlicht' : false);
  const history = useLive<ChangeEntry>('changelog', (e) => e.recordId === id).data.sort((a, b) => b.at.localeCompare(a.at));

  useEffect(() => {
    (async () => {
      const x = await db.get<Draft>('drafts', id);
      if (!x || x.purgedAt) return setMissing(true);
      setD(x);
      baseline.current = x;
      setDefs(await getDefaults());
      if (x.mediaId) setMedia((await db.get<MediaItem>('media', x.mediaId)) ?? null);
      if (x.imageFileId) setImage((await db.get<FileRec>('files', x.imageFileId)) ?? null);
    })();
    helper
      .status()
      .then(setHelperState)
      .catch(() => setHelperState('offline'));
  }, [id]);

  // Automatisches Speichern (leise), Protokolleintrag beim Verlassen bzw. bei «Speichern».
  useEffect(() => {
    if (!d || readonly || d === baseline.current) return;
    const t = setTimeout(async () => {
      await db.put('drafts', { ...d, updatedAt: nowIso(), updatedBy: session.user?.id });
      setSavedAt(nowIso());
    }, 600);
    return () => clearTimeout(t);
  }, [d, readonly]);

  const commit = async (note?: string) => {
    if (!d || !baseline.current || readonly) return;
    const cur = { ...d, updatedAt: nowIso(), updatedBy: session.user?.id };
    if (JSON.stringify({ ...baseline.current, updatedAt: 0, updatedBy: 0 }) !== JSON.stringify({ ...cur, updatedAt: 0, updatedBy: 0 })) {
      await db.put('drafts', cur);
      await log('drafts', cur as never, 'geändert', baseline.current, cur, note);
      baseline.current = cur;
      setSavedAt(cur.updatedAt);
    }
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => void commitRef.current('Editor geschlossen'), []);

  useHotkey('mod+s', () => commit('Gespeichert').then(() => toast('Gespeichert')), { allowInInput: true });

  const selectedArticles = useMemo(() => articles.filter((a) => d?.articleIds.includes(a.id)), [articles, d?.articleIds]);

  if (missing)
    return (
      <div className="page">
        <Empty title="Entwurf nicht gefunden">
          <a className="btn" href="#/entwuerfe">
            Zu den Entwürfen
          </a>
        </Empty>
      </div>
    );
  if (!d || !defs) return null;

  const set = (patch: Partial<Draft>) => setD((x) => (x ? { ...x, ...patch } : x));
  const chars = countChars(d);
  const over = chars > d.limit;
  const isLetter = d.channel === 'email' || d.channel === 'leserbrief';
  const limits = LIMITS[d.channel];
  const limitOptions: number[] = [];
  for (let n = limits.min; n <= limits.max; n += 100) limitOptions.push(n);
  const recipients = contacts.filter((c) => d.recipientIds.includes(c.id));
  const newRecipients = recipients.filter((c) => !(d.sentTo ?? []).includes(c.email.toLowerCase()));
  const groups = [...new Set(contacts.map((c) => c.group))].sort();
  const sheets = [...new Set(groups.map((g) => g.split(' – ')[0]))].filter((x) => groups.some((g) => g !== x && g.startsWith(`${x} – `)));
  const recNeedle = recQ.trim().toLowerCase();
  const recList = contacts.filter((c) => !recNeedle || `${c.name} ${c.email} ${c.group} ${c.organisation ?? ''}`.toLowerCase().includes(recNeedle));
  const recShown = [...recList].sort((a, b) => Number(d.recipientIds.includes(b.id)) - Number(d.recipientIds.includes(a.id))).slice(0, 300);
  const topics = defs.topics;

  const tplInput = () => ({ channel: d.channel, articles: selectedArticles.length ? selectedArticles : articles, media, topics, limit: d.limit, salutation: d.salutation, closing: d.closing, sender: d.sender });

  const generate = async () => {
    if (!articles.length) return toast('Keine Grundpositionen vorhanden. Bitte den Quellenordner prüfen (Menü «Grundpositionen»).', 'err');
    if (d.body.trim() && !(await confirmDialog({ title: 'Text ersetzen?', text: 'Der aktuelle Text wird durch die neue Vorlage ersetzt. Mit Strg+Z im Textfeld können Sie zurück.', confirm: 'Ersetzen' }))) return;
    const body = buildTemplate(tplInput());
    if (!body) return toast('In den gewählten Grundpositionen wurden keine passenden Sätze gefunden.', 'err');
    set({ body, mode: 'vorlage' });
    toast('Vorlage aus den Grundpositionen erstellt. Bitte prüfen und anpassen.');
  };

  const wrap = (open: string, close: string, singleKey = false) => {
    const el = ta.current;
    if (!el || readonly) return;
    const { selectionStart: s, selectionEnd: e } = el;
    if (s === e) return toast('Bitte zuerst einen Satz im Text markieren.', 'info');
    let body = d.body;
    let shift = 0;
    if (singleKey) {
      const before = body.slice(0, s);
      const removedBefore = (before.match(/\[\[|\]\]/g) ?? []).length * 2;
      body = body.replace(/\[\[(.+?)\]\]/gs, '$1');
      shift = -removedBefore;
    }
    const a = s + shift;
    const b = e + shift;
    const sel = body.slice(a, b).replace(/^\*\*|\*\*$/g, '');
    body = body.slice(0, a) + open + sel + close + body.slice(b);
    set({ body });
    requestAnimationFrame(() => el.setSelectionRange(a, a + open.length + sel.length + close.length));
  };

  const copy = async (text: string, msg = 'In die Zwischenablage kopiert') => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast('Kopieren nicht möglich. Bitte den Text markieren und mit Strg+C kopieren.', 'err');
    }
  };

  const onImage = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    if (!/^image\/(jpeg|png)$/.test(f.type)) return toast('Bitte ein JPEG- oder PNG-Bild wählen.', 'err');
    try {
      const blob = await resizeImage(f, 1600);
      const rec = await save<FileRec>('files', { id: uuid(), name: f.name, type: blob.type, size: blob.size, blob, refStore: 'drafts', refId: d.id } as FileRec);
      setImage(rec);
      set({ imageFileId: rec.id });
      toast(blob.size < f.size ? 'Bild verkleinert und gespeichert' : 'Bild gespeichert');
    } catch (e) {
      toastError(e);
    }
  };

  // ---------- Versand ----------
  const ensureValid = () => {
    const errs = validateDraft(d);
    if (Object.keys(errs).length) {
      toast(Object.values(errs)[0], 'err');
      return false;
    }
    if (over) {
      toast(`Der Text ist ${chars - d.limit} Zeichen zu lang.`, 'err');
      return false;
    }
    return true;
  };

  const sendEmail = async (test: boolean) => {
    if (!ensureValid()) return;
    setBusy(true);
    try {
      await commit('Vor Versand');
      const to = test ? [await testAddress()] : d.channel === 'leserbrief' ? [d.recipientEmail!] : newRecipients.map((c) => c.email);
      if (!to[0]) throw new Error('Keine Empfänger.');
      const html = `<div style="font-family:'DM Sans',Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#383838">${withSig(toHtml(fullLetter(d)))}</div>`;
      const text = [stripMarkup(fullLetter(d)), sigHtml ? `--\n${signatureText(sigHtml)}` : ''].filter(Boolean).join('\n\n');
      const res = await helper.sendMail({ draftId: d.id, to, subject: (test ? '[Test] ' : '') + (d.subject || d.title || 'Nachricht'), html, text, test });
      if (test) {
        toast(`Testmail an ${to[0]} gesendet.`);
      } else {
        const next = await markDone({ ...d }, 'gesendet', res.sent.map((x) => x.toLowerCase()));
        await logSend(next, `${plural(res.sent.length, 'Empfänger', 'Empfänger')}${res.skipped.length ? `, ${res.skipped.length} übersprungen (bereits erhalten)` : ''}`);
        setD(next);
        baseline.current = next;
        toast(`Gesendet an ${plural(res.sent.length, 'Empfänger', 'Empfänger')}.`);
      }
      setSendOpen(null);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const testAddress = async () => {
    const st = helperState && helperState !== 'offline' ? helperState : null;
    return session.user?.email || st?.mailFrom || '';
  };

  const publishLinkedIn = async () => {
    if (!ensureValid()) return;
    setBusy(true);
    try {
      await commit('Vor Veröffentlichung');
      const img = image?.blob?.size ? { type: image.type, b64: await blobToBase64(image.blob) } : null;
      const res = await helper.postLinkedIn({ draftId: d.id, text: toLinkedInText(d.body), image: img });
      const next = await markDone(d, 'veroeffentlicht');
      await logSend(next, `LinkedIn-Beitrag ${res.id}`);
      setD(next);
      baseline.current = next;
      toast('Auf LinkedIn veröffentlicht.', 'ok', res.url ? { label: 'Öffnen', run: () => window.open(res.url, '_blank', 'noopener') } : undefined);
      setSendOpen(null);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const pdfLetter = async () => {
    if (!ensureValid()) return;
    await commit('PDF-Brief erstellt');
    const blob = await letterPdf({
      senderBlock: [d.sender, defs.senderAddress].filter(Boolean).join('\n'),
      recipientBlock: ['Redaktion', media?.source ?? '', d.recipientEmail ?? ''].filter(Boolean).join('\n'),
      place: defs.place,
      subject: d.subject || d.title,
      salutation: d.salutation,
      body: d.body,
      closing: d.closing,
      sender: d.sender,
    });
    download(blob, `leserbrief-${(media?.source ?? 'redaktion').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${fmtDate(nowIso()).replace(/\./g, '-')}.pdf`);
    if (await confirmDialog({ title: 'Als erledigt markieren?', text: 'Der PDF-Brief wurde erstellt. Möchten Sie den Leserbrief als erledigt markieren (z. B. nach dem Versand per Post)?', confirm: 'Als erledigt markieren' })) {
      const next = await markDone(d, 'erledigt');
      setD(next);
      baseline.current = next;
    }
  };

  const markCommentDone = async () => {
    if (!ensureValid()) return;
    await commit();
    const next = await markDone(d, 'erledigt');
    setD(next);
    baseline.current = next;
    toast('Kommentar als erledigt markiert.');
  };

  const sigHtml = isLetter && d.signature !== false ? sanitizeSignature(session.user?.settings.signatureHtml ?? '') : '';
  const withSig = (html: string) => (sigHtml ? `${html}<div class="signature" style="margin-top:18px">${sigHtml}</div>` : html);
  const helperOk = !!helperState && helperState !== 'offline';
  const liReady = !!helperState && helperState !== 'offline' && helperState.linkedin;
  const mailReady = !!helperState && helperState !== 'offline' && helperState.mail;
  const helperHint =
    helperState === 'offline' ? (
      <div className="alert warn small">
        <LuPlug aria-hidden />
        <div className="grow">
          Der lokale Helfer läuft nicht. Für Versand und Veröffentlichung «Helfer starten» ausführen. <a href="#/hilfe">Anleitung</a>
        </div>
      </div>
    ) : null;

  const done = d.status === 'gesendet' || d.status === 'veroeffentlicht' || d.status === 'erledigt';

  return (
    <div className="page composer">
      <div className="page-head">
        <button className="btn ghost icon" aria-label="Zurück" onClick={() => (commit(), navigate(`/${d.channel}`))}>
          <LuArrowLeft />
        </button>
        <div style={{ flex: 1, minWidth: 260 }}>
          <label className="sr-only" htmlFor="ed-title">
            Titel des Entwurfs
          </label>
          <input
            id="ed-title"
            className="input"
            style={{ fontSize: '1.25rem', fontWeight: 700, border: 0, padding: '2px 0', background: 'transparent' }}
            placeholder="Titel des Entwurfs (nur intern)"
            value={d.title}
            readOnly={readonly}
            onChange={(e) => set({ title: e.target.value })}
          />
          <div className="row small muted">
            <span className="badge dark">{CHANNEL_LABEL[d.channel]}</span>
            <span className={`badge ${done ? 'ok' : d.status === 'bereit' ? 'info' : ''}`}>{STATUS_LABEL[d.status]}</span>
            {d.sentAt && <span>versendet {fmtDateTime(d.sentAt)}</span>}
            <span>{savedAt ? `Automatisch gespeichert ${fmtDateTime(savedAt)}` : `Zuletzt geändert ${fmtDateTime(d.updatedAt)}`}</span>
          </div>
        </div>
        <div className="actions">
          {!readonly && d.status === 'entwurf' && (
            <button className="btn" onClick={() => set({ status: 'bereit' })}>
              <LuCheck /> Als bereit markieren
            </button>
          )}
          {can('delete') && (
            <button
              className="btn ghost icon"
              aria-label="In den Papierkorb"
              title="In den Papierkorb"
              onClick={async () => {
                if (await confirmDialog({ title: 'Entwurf löschen?', text: 'Der Entwurf wird in den Papierkorb gelegt und kann dort wiederhergestellt werden.', confirm: 'In den Papierkorb', danger: true })) {
                  await commit();
                  await trash('drafts', [d.id]);
                  navigate(`/${d.channel}`);
                }
              }}
            >
              <LuTrash2 />
            </button>
          )}
        </div>
      </div>

      {(d.status === 'gesendet' || d.status === 'veroeffentlicht') && (
        <div className="alert ok" style={{ marginBottom: 16 }}>
          <LuCheck aria-hidden />
          <div className="grow">
            Dieser Entwurf wurde am {fmtDateTime(d.sentAt)} {d.status === 'gesendet' ? 'versendet' : 'veröffentlicht'} und ist zum Schutz vor Doppelversand gesperrt. Für eine neue Fassung bitte im Bereich «{CHANNEL_LABEL[d.channel]}» über Rechtsklick › «Duplizieren» eine Kopie erstellen.
          </div>
        </div>
      )}

      <div className="grid g-compose">
        <div className="stack">
          {media && (
            <section className="card card-pad">
              <h2 style={{ marginBottom: 6 }}>Medienartikel</h2>
              <a href={media.url} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>
                {media.title} <LuExternalLink style={{ verticalAlign: -2, width: 13 }} aria-label="(öffnet in neuem Fenster)" />
              </a>
              <div className="small muted">
                {media.source} · {fmtDate(media.publishedAt ?? media.createdAt)}
              </div>
              {media.snippet && <p className="small" style={{ marginTop: 6 }}>{media.snippet}</p>}
            </section>
          )}

          <section className="card card-pad stack">
            <div className="row">
              <h2 style={{ flex: 1 }}>Grundlage: Grundpositionen</h2>
              <span className="small muted">{d.articleIds.length ? `${d.articleIds.length} gewählt` : 'alle Grundpositionen'}</span>
            </div>
            {articles.length ? (
              <div className="row" role="group" aria-label="Grundpositionen auswählen">
                {articles.map((a) => (
                  <button
                    key={a.id}
                    className="chip"
                    aria-pressed={d.articleIds.includes(a.id)}
                    disabled={readonly}
                    onClick={() => set({ articleIds: d.articleIds.includes(a.id) ? d.articleIds.filter((x) => x !== a.id) : [...d.articleIds, a.id] })}
                  >
                    {d.articleIds.includes(a.id) && <LuCheck aria-hidden />}
                    {a.title}
                  </button>
                ))}
              </div>
            ) : (
              <div className="alert info small">
                Noch keine Grundpositionen geladen. Sie werden aus dem Quellenordner übernommen, sobald der Helfer läuft. <a href="#/artikel">Grundpositionen</a>
              </div>
            )}
            {!readonly && (
              <div className="row">
                <button className="btn" onClick={generate}>
                  <LuWand /> Vorlage aus Grundpositionen (ohne KI)
                </button>
                <button className="btn" onClick={() => setChatOpen(true)}>
                  <LuClipboardCopy /> Mit Chat-Konto (manuell)
                </button>
                <label className="row small" style={{ marginLeft: 'auto' }}>
                  Limit
                  <select className="select" style={{ width: 'auto' }} value={d.limit} onChange={(e) => set({ limit: Number(e.target.value) })} aria-label="Zeichenlimit">
                    {limitOptions.map((n) => (
                      <option key={n} value={n}>
                        {n} Zeichen
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </section>

          <section className="card card-pad stack">
            {isLetter && (
              <div className="form-grid">
                <Field label="Betreff" htmlFor="ed-subj" className={d.channel === 'leserbrief' ? '' : 'full'}>
                  <input id="ed-subj" className="input" value={d.subject ?? ''} readOnly={readonly} onChange={(e) => set({ subject: e.target.value })} />
                </Field>
                {d.channel === 'leserbrief' && (
                  <Field label="E-Mail der Redaktion" htmlFor="ed-red" error={d.recipientEmail && !isEmail(d.recipientEmail) ? 'Ungültige E-Mail-Adresse' : undefined} help="Für den Versand per E-Mail">
                    <input id="ed-red" className="input" type="email" value={d.recipientEmail ?? ''} readOnly={readonly} onChange={(e) => set({ recipientEmail: e.target.value.trim() })} placeholder="leserbriefe@zeitung.ch" />
                  </Field>
                )}
                <Field label="Anrede" htmlFor="ed-sal" className="full">
                  <input id="ed-sal" className="input" value={d.salutation} readOnly={readonly} onChange={(e) => set({ salutation: e.target.value })} />
                </Field>
              </div>
            )}
            <div className="field">
              <div className="row">
                <label htmlFor="ed-body" className="label" style={{ flex: 1 }}>
                  Text
                </label>
                {!readonly && (
                  <div className="row">
                    <button className="btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => wrap('**', '**')} title="Markierten Satz fett">
                      <LuBold /> Fett
                    </button>
                    {d.channel !== 'linkedin' && (
                      <button className="btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => wrap('[[', ']]', true)} title="Markierten Satz als Schlüsselsatz (fett und blau)">
                        <LuHighlighter /> Schlüsselsatz
                      </button>
                    )}
                    <button className="btn sm" disabled={!over} onClick={() => set({ body: fitToLimit(d, d.limit) })} title="Text am Satzende auf das Limit kürzen">
                      <LuScissors /> Kürzen
                    </button>
                  </div>
                )}
              </div>
              <textarea
                id="ed-body"
                ref={ta}
                className="textarea"
                value={d.body}
                readOnly={readonly}
                aria-invalid={over}
                aria-describedby="ed-count"
                onChange={(e) => set({ body: e.target.value })}
                placeholder="Text schreiben oder über «Vorlage aus Grundpositionen» erzeugen. **fett**, [[Schlüsselsatz]]"
                spellCheck
                lang="de-CH"
              />
              <div className="counter" id="ed-count" aria-live="polite">
                <div className={`meter ${over ? 'over' : ''}`} aria-hidden>
                  <i style={{ width: `${Math.min(100, (chars / d.limit) * 100)}%` }} />
                </div>
                <span className={over ? 'badge err' : ''}>
                  {chars} / {d.limit} Zeichen{isLetter ? ' (inkl. Anrede, Gruss, Absender)' : ''}
                  {over ? ` – ${chars - d.limit} zu viel` : ''}
                </span>
              </div>
            </div>
            {isLetter && (
              <div className="form-grid">
                <div className="field full">
                  <label className="check">
                    <input type="checkbox" disabled={readonly} checked={d.signature !== false} onChange={(e) => set({ signature: e.target.checked })} />
                    E-Mail-Signatur anfügen {!session.user?.settings.signatureHtml && <a href="#/einstellungen?tab=profil" className="small">(noch keine Signatur hinterlegt)</a>}
                  </label>
                </div>
                <Field label="Gruss" htmlFor="ed-clo">
                  <input id="ed-clo" className="input" value={d.closing} readOnly={readonly} onChange={(e) => set({ closing: e.target.value })} />
                </Field>
                <Field label="Absender" htmlFor="ed-snd">
                  <textarea id="ed-snd" className="textarea" rows={2} value={d.sender} readOnly={readonly} onChange={(e) => set({ sender: e.target.value })} />
                </Field>
              </div>
            )}
          </section>

          {d.channel === 'linkedin' && (
            <section className="card card-pad stack">
              <h2>Bild (optional)</h2>
              {image?.blob?.size ? (
                <div className="row">
                  <ImagePreview blob={image.blob} />
                  {!readonly && (
                    <button className="btn sm" onClick={() => (setImage(null), set({ imageFileId: null }))}>
                      <LuX /> Bild entfernen
                    </button>
                  )}
                </div>
              ) : (
                !readonly && (
                  <>
                    <Dropzone accept="image/jpeg,image/png" onFiles={onImage}>
                      <LuImage aria-hidden /> Bild hierher ziehen (JPEG oder PNG). Grosse Bilder werden verkleinert.
                    </Dropzone>
                    <button className="btn" onClick={() => setPickImg(true)}>
                      <LuImage /> Aus der Bilddatenbank wählen
                    </button>
                  </>
                )
              )}
              <details>
                <summary className="small">Bildauftrag nach Ihren Designregeln</summary>
                <pre className="small mono" style={{ whiteSpace: 'pre-wrap' }}>
                  {buildImagePrompt(defs.linkedinDesign, d.body)}
                </pre>
                <button className="btn sm" onClick={() => copy(buildImagePrompt(defs.linkedinDesign, d.body), 'Bildauftrag kopiert')}>
                  <LuCopy /> Bildauftrag kopieren
                </button>
                <span className="small muted"> Designregeln ändern unter Einstellungen › Standardwerte.</span>
              </details>
            </section>
          )}

          {d.channel === 'email' && (
            <section className="card card-pad stack">
              <div className="row">
                <h2 style={{ flex: 1 }}>Empfänger</h2>
                <span className="small muted">{plural(recipients.length, 'Kontakt', 'Kontakte')} gewählt</span>
              </div>
              {contacts.length ? (
                <>
                  {!readonly && (
                    <div className="row">
                      <span className="small muted">Hinzufügen:</span>
                      {sheets.map((sh) => (
                        <button key={sh} className="chip" style={{ fontWeight: 700 }} onClick={() => set({ recipientIds: [...new Set([...d.recipientIds, ...contacts.filter((c) => c.group === sh || c.group.startsWith(`${sh} – `)).map((c) => c.id)])] })}>
                          + {sh} (alle)
                        </button>
                      ))}
                      {groups.map((g) => (
                        <button key={g} className="chip" onClick={() => set({ recipientIds: [...new Set([...d.recipientIds, ...contacts.filter((c) => c.group === g).map((c) => c.id)])] })}>
                          + {g}
                        </button>
                      ))}
                      {d.recipientIds.length > 0 && (
                        <button className="chip" onClick={() => set({ recipientIds: [] })}>
                          Alle entfernen
                        </button>
                      )}
                    </div>
                  )}
                  <input className="input" placeholder="Empfänger suchen (Name, Organisation, E-Mail, Gruppe) …" aria-label="Empfänger suchen" value={recQ} onChange={(e) => setRecQ(e.target.value)} />
                  {!readonly && recNeedle && recList.length > 0 && (
                    <div className="row">
                      <button className="chip" onClick={() => set({ recipientIds: [...new Set([...d.recipientIds, ...recList.map((c) => c.id)])] })}>
                        + alle {recList.length} Treffer
                      </button>
                      <button className="chip" onClick={() => set({ recipientIds: d.recipientIds.filter((id) => !recList.some((c) => c.id === id)) })}>
                        − Treffer entfernen
                      </button>
                    </div>
                  )}
                  <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border-soft)', borderRadius: 4 }}>
                    {recShown.map((c) => (
                      <label key={c.id} className="check" style={{ display: 'flex', padding: '6px 10px', borderBottom: '1px solid var(--border-soft)' }}>
                        <input
                          type="checkbox"
                          disabled={readonly}
                          checked={d.recipientIds.includes(c.id)}
                          onChange={(e) => set({ recipientIds: e.target.checked ? [...d.recipientIds, c.id] : d.recipientIds.filter((x) => x !== c.id) })}
                        />
                        <span style={{ flex: 1, minWidth: 0 }} className="truncate">
                          {c.name}
                          {c.organisation && c.organisation !== c.name ? <span className="small muted"> · {c.organisation}</span> : null}
                        </span>
                        <span className="small muted truncate" style={{ maxWidth: 220 }}>{c.email}</span>
                        {(d.sentTo ?? []).includes(c.email.toLowerCase()) && <span className="badge ok">erhalten</span>}
                      </label>
                    ))}
                  </div>
                  {recList.length > recShown.length && <span className="small muted">{recList.length - recShown.length} weitere – bitte Suche verfeinern.</span>}
                </>
              ) : (
                <div className="alert info small">
                  Noch keine Kontakte. Sie werden aus der Excel-Versandliste im Quellenordner übernommen. <a href="#/kontakte">Kontakte</a>
                </div>
              )}
            </section>
          )}
        </div>

        <div className="stack" style={{ position: 'sticky', top: 0 }}>
          <section className="card card-pad stack">
            <h2>Vorschau</h2>
            {d.channel === 'linkedin' ? (
              <div className="preview linkedin" aria-label="Vorschau LinkedIn">
                {toLinkedInText(d.body) || <span className="muted">Noch kein Text.</span>}
                {image?.blob?.size ? <ImagePreview blob={image.blob} /> : null}
              </div>
            ) : (
              <div className="preview" aria-label="Vorschau" dangerouslySetInnerHTML={{ __html: d.body.trim() || d.salutation ? withSig(toHtml(fullLetter(d)).replace(/color:#045cb4/g, 'color:var(--key)')) : '<p class="muted">Noch kein Text.</p>' }} />
            )}
            <p className="small muted">
              {d.channel === 'linkedin' ? 'LinkedIn kennt keine Farben: Fett wird als Unicode-Fettschrift dargestellt.' : 'Fett und Blau erscheinen so in E-Mail und PDF. Markierungen zählen nicht zum Limit.'}
            </p>
          </section>

          <section className="card card-pad stack">
            <h2>{d.channel === 'kommentar' ? 'Abschliessen' : 'Senden & Veröffentlichen'}</h2>
            {d.channel !== 'kommentar' && helperHint}
            {helperOk && !mailReady && (d.channel === 'email' || d.channel === 'leserbrief') && <span className="small muted">Das E-Mail-Konto ist im Helfer nicht eingerichtet (Admin › Zugangsdaten).</span>}
            {d.channel === 'email' && (
              <>
                <button className="btn" disabled={!mailReady || busy || !can('send') || !d.body.trim()} onClick={() => setSendOpen('test')}>
                  <LuTestTube /> Testmail an mich
                </button>
                <button className="btn primary" disabled={!mailReady || busy || !can('send') || !newRecipients.length || d.status === 'gesendet'} onClick={() => setSendOpen('email')}>
                  <LuSend /> An {plural(newRecipients.length, 'Kontakt', 'Kontakte')} senden …
                </button>
                {recipients.length > newRecipients.length && <span className="small muted">{recipients.length - newRecipients.length} gewählte Kontakte haben diese E-Mail bereits erhalten und werden übersprungen.</span>}
              </>
            )}
            {d.channel === 'linkedin' && (
              <>
                <button className="btn" onClick={() => copy(toLinkedInText(d.body), 'Beitragstext kopiert')} disabled={!d.body.trim()}>
                  <LuCopy /> Text kopieren
                </button>
                <button className="btn primary" disabled={!liReady || busy || !can('send') || d.status === 'veroeffentlicht'} onClick={() => setSendOpen('linkedin')}>
                  <LuSend /> Auf LinkedIn veröffentlichen …
                </button>
                {helperOk && !liReady && <span className="small muted">LinkedIn ist im Helfer nicht eingerichtet (siehe Hilfe).</span>}
              </>
            )}
            {d.channel === 'leserbrief' && (
              <>
                <button className="btn" onClick={pdfLetter} disabled={!d.body.trim()}>
                  <LuFileDown /> PDF-Brief herunterladen
                </button>
                <button className="btn primary" disabled={!mailReady || busy || !can('send') || !d.recipientEmail || !isEmail(d.recipientEmail) || d.status === 'gesendet'} onClick={() => setSendOpen('leserbrief')}>
                  <LuSend /> Per E-Mail an die Redaktion …
                </button>
              </>
            )}
            {d.channel === 'kommentar' && (
              <>
                <button className="btn" onClick={() => copy(stripMarkup(d.body), 'Kommentar kopiert')} disabled={!d.body.trim()}>
                  <LuCopy /> Text kopieren
                </button>
                {media && (
                  <a className="btn" href={media.url} target="_blank" rel="noopener noreferrer">
                    <LuExternalLink /> Artikelseite öffnen
                  </a>
                )}
                <button className="btn primary" disabled={readonly || d.status === 'erledigt' || !d.body.trim()} onClick={markCommentDone}>
                  <LuCheck /> Als erledigt markieren
                </button>
              </>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Verlauf dieses Entwurfs</h2>
            </div>
            {history.length ? (
              <ul className="list small">
                {history.slice(0, 12).map((e) => (
                  <li key={e.id}>
                    <div className="grow">
                      <strong>{e.action}</strong> {e.note ? `· ${e.note}` : ''}
                      <div className="muted">
                        {fmtDateTime(e.at)} · {e.userName ?? 'System'}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="card-pad small muted">Noch keine Einträge.</div>
            )}
          </section>
        </div>
      </div>

      {pickImg && (
        <ImagePicker
          onClose={() => setPickImg(false)}
          onPick={async (file) => {
            setPickImg(false);
            await onImage([file]);
          }}
        />
      )}
      {chatOpen && <ChatDialog prompt={buildChatPrompt(tplInput())} onClose={() => setChatOpen(false)} onApply={(text) => (set({ body: text, mode: 'chat' }), setChatOpen(false), toast('Antwort übernommen. Bitte prüfen.'))} copy={copy} />}

      {sendOpen && (
        <Modal
          title={sendOpen === 'test' ? 'Testmail senden' : sendOpen === 'linkedin' ? 'Auf LinkedIn veröffentlichen' : sendOpen === 'leserbrief' ? 'Leserbrief senden' : 'E-Mail senden'}
          onClose={() => !busy && setSendOpen(null)}
          wide
          footer={
            <>
              <button className="btn" onClick={() => setSendOpen(null)} disabled={busy}>
                Abbrechen
              </button>
              <button className="btn primary" disabled={busy} onClick={() => (sendOpen === 'linkedin' ? publishLinkedIn() : sendEmail(sendOpen === 'test'))}>
                <LuSend /> {busy ? 'Wird gesendet …' : sendOpen === 'linkedin' ? 'Jetzt veröffentlichen' : 'Jetzt senden'}
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="small">
              {sendOpen === 'email' && (
                <>
                  <strong>An:</strong> {newRecipients.map((c) => c.name).join(', ')} ({newRecipients.length})
                </>
              )}
              {sendOpen === 'test' && (
                <>
                  <strong>An:</strong> Ihre Adresse (Helfer-Absender oder E-Mail in Ihrem Profil)
                </>
              )}
              {sendOpen === 'leserbrief' && (
                <>
                  <strong>An:</strong> {d.recipientEmail}
                </>
              )}
              {sendOpen !== 'linkedin' && (
                <div>
                  <strong>Betreff:</strong> {(sendOpen === 'test' ? '[Test] ' : '') + (d.subject || d.title)}
                </div>
              )}
            </div>
            {d.channel === 'linkedin' ? (
              <div className="preview linkedin">{toLinkedInText(d.body)}</div>
            ) : (
              <div className="preview" dangerouslySetInnerHTML={{ __html: withSig(toHtml(fullLetter(d)).replace(/color:#045cb4/g, 'color:var(--key)')) }} />
            )}
            {sendOpen !== 'test' && <div className="alert warn small">Nach dem Senden wird der Entwurf gesperrt. Ein Doppelversand an dieselben Empfänger ist ausgeschlossen.</div>}
          </div>
        </Modal>
      )}
    </div>
  );
}

function ChatDialog({ prompt, onClose, onApply, copy }: { prompt: string; onClose: () => void; onApply: (t: string) => void; copy: (t: string, m?: string) => void }) {
  const [answer, setAnswer] = useState('');
  return (
    <Modal
      title="Mit eigenem Chat-Konto (halbautomatisch)"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!answer.trim()} onClick={() => onApply(cleanPastedAnswer(answer))}>
            Antwort übernehmen
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted">Es findet keine automatische Verbindung statt. Sie kopieren den Auftrag selbst in Ihr Chat-Konto und fügen die Antwort hier ein.</p>
        <div className="row">
          <strong>1.</strong>
          <button className="btn" onClick={() => copy(prompt, 'Auftrag kopiert')}>
            <LuCopy /> Auftrag kopieren
          </button>
          <a className="btn" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">
            <LuExternalLink /> ChatGPT öffnen
          </a>
        </div>
        <details>
          <summary className="small">Auftrag anzeigen</summary>
          <pre className="small mono" style={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>
            {prompt}
          </pre>
        </details>
        <Field label="2. Antwort hier einfügen («Code kopieren» in ChatGPT)" htmlFor="chat-ans">
          <textarea id="chat-ans" className="textarea" rows={10} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function ImagePreview({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string>('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img src={url} alt="Gewähltes Bild für den LinkedIn-Beitrag" style={{ maxWidth: 220, borderRadius: 4 }} /> : null;
}

async function resizeImage(file: File, max: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  if (bmp.width <= max && bmp.height <= max && file.size < 3_000_000) return file;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht verkleinert werden.'))), file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88));
}
