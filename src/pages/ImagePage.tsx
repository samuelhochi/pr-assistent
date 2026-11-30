import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { LuCopy, LuDownload, LuExternalLink, LuImage, LuRefreshCw, LuSave, LuTrash2, LuUpload } from 'react-icons/lu';
import { useLive, useSetting } from '../components/hooks';
import { confirmDialog, Dropzone, Empty, Field, Modal, toast, toastError } from '../components/ui';
import { DEFAULTS, type Defaults } from '../lib/drafts';
import { can, isActive, save, trash } from '../lib/repo';
import type { FileRec } from '../lib/types';
import { download, fileStamp, fmtBytes, fmtDateTime, uuid } from '../lib/util';
import { listSources, removeImageFromFolder, saveImageToFolder, sourceFile, type SourceList } from '../lib/sources';
import { FolderThumb } from '../components/ImagePicker';

const toB64 = (f: Blob) =>
  new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] ?? '');
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(f);
  });

const FORMATS = [
  { v: '1:1', label: 'Quadrat 1:1 (1080 × 1080)' },
  { v: '4:5', label: 'Hochformat 4:5 (1080 × 1350)' },
  { v: '16:9', label: 'Breitbild 16:9 (1920 × 1080)' },
  { v: '1.91:1', label: 'LinkedIn/Facebook 1.91:1 (1200 × 627)' },
  { v: '9:16', label: 'Story 9:16 (1080 × 1920)' },
];

export function buildImageGenPrompt(guideline: string, motif: string, format: string, refCount: number): string {
  return `Erstelle ein Bild für die Grundrechtsinitiative (Schweiz).

MOTIV
${motif.trim()}

VERBINDLICHE DESIGNRICHTLINIE
${guideline.trim()}

FORMAT: ${format}
${refCount ? `\nREFERENZBILDER: Ich hänge ${refCount} Referenzbild(er) an. Orientiere dich an deren Bildstil, Strich, Farbgebung und Stimmung, aber kopiere keine Motive oder Bildteile – das neue Bild soll eigenständig sein.` : ''}
Keine Texte, Buchstaben, Logos oder erkennbaren realen Personen im Bild.`;
}

/** Bilder werden über das eigene ChatGPT-Konto erzeugt (manuell); Richtlinie, Referenzbilder und Galerie liegen in der Datenbank. */
export function ImagePage() {
  const files = useLive<FileRec>('files', (f) => isActive(f) && (f.kind === 'referenz' || f.kind === 'generiert')).data;
  const refs = files.filter((f) => f.kind === 'referenz').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const gallery = files.filter((f) => f.kind === 'generiert').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [defs, setDefs] = useSetting<Partial<Defaults>>('defaults', {});
  const guideline = defs.linkedinDesign ?? DEFAULTS.linkedinDesign;
  const [tab, setTab] = useState<'generieren' | 'galerie' | 'referenzen' | 'richtlinie'>('generieren');
  const [motif, setMotif] = useState('');
  const [format, setFormat] = useState(FORMATS[0].v);
  const [view, setView] = useState<FileRec | null>(null);
  const [replaceId, setReplaceId] = useState<string | null>(null);
  const [draftGuide, setDraftGuide] = useState(guideline);
  useEffect(() => setDraftGuide(guideline), [guideline]);
  const prompt = buildImageGenPrompt(guideline, motif || '(Motiv beschreiben)', format, refs.length);
  const [src, setSrc] = useState<SourceList | null>(null);
  const [srcErr, setSrcErr] = useState<string | null>(null);
  const reloadFolder = () =>
    listSources()
      .then((l) => (setSrc(l), setSrcErr(null)))
      .catch((e) => setSrcErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => void reloadFolder(), []);
  const folderImgs = [...(src?.folders.bilder.files ?? [])].sort((a, b) => b.mtime - a.mtime);
  const [folderView, setFolderView] = useState<{ name: string; url: string } | null>(null);
  const openFolderImg = async (name: string) => {
    try {
      const b = await sourceFile('bilder', name);
      setFolderView({ name, url: URL.createObjectURL(b) });
    } catch (e) {
      toastError(e);
    }
  };

  const addImages = async (fs: File[], kind: 'referenz' | 'generiert') => {
    let n = 0;
    for (const f of fs) {
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
        toast(`«${f.name}» ist kein JPEG-, PNG- oder WebP-Bild.`, 'err');
        continue;
      }
      if (f.size > 15_000_000) {
        toast(`«${f.name}» ist grösser als 15 MB.`, 'err');
        continue;
      }
      if (kind === 'generiert') {
        // Bilddatenbank = Quellenordner «Bilder». Ohne Helfer bleibt das Bild in der App gespeichert.
        try {
          const saved = await saveImageToFolder(f.name, await toB64(f));
          if (saved.name !== f.name) toast(`Gespeichert als «${saved.name}» (Name war schon vorhanden).`, 'info');
          n++;
          continue;
        } catch (e) {
          toast(`Ordner «Bilder» nicht erreichbar (${e instanceof Error ? e.message : String(e)}). Bild wird nur in der App gespeichert.`, 'err');
        }
      }
      await save<FileRec>('files', { id: uuid(), name: f.name, type: f.type, size: f.size, blob: f, kind, motif: kind === 'generiert' ? motif.trim() : undefined, prompt: kind === 'generiert' ? prompt : undefined });
      n++;
    }
    if (n) toast(kind === 'referenz' ? `${n} Referenzbild(er) hinzugefügt` : `${n} Bild(er) in der Galerie gespeichert`);
    if (n && kind === 'generiert') {
      await reloadFolder();
      setTab('galerie');
    }
  };

  const replaceRef = async (id: string, f: File) => {
    const cur = refs.find((r) => r.id === id);
    if (!cur || !/^image\//.test(f.type)) return;
    await save<FileRec>('files', { ...cur, name: f.name, type: f.type, size: f.size, blob: f }, { note: 'Referenzbild ausgetauscht' });
    toast('Referenzbild ausgetauscht');
  };

  const refsZip = async () => {
    const zip = new JSZip();
    refs.forEach((r, i) => zip.file(`referenz-${i + 1}-${r.name}`, r.blob));
    download(await zip.generateAsync({ type: 'blob' }), `referenzbilder-${fileStamp()}.zip`);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bildgenerator</h1>
          <div className="sub">Einheitliche Bildsprache dank verbindlicher Designrichtlinie und Referenzbildern. Erzeugung manuell über Ihr ChatGPT-Konto.</div>
        </div>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'generieren'} onClick={() => setTab('generieren')}>
          Bild erstellen
        </button>
        <button role="tab" aria-selected={tab === 'galerie'} onClick={() => setTab('galerie')}>
          Bilddatenbank ({folderImgs.length + gallery.length})
        </button>
        <button role="tab" aria-selected={tab === 'referenzen'} onClick={() => setTab('referenzen')}>
          Referenzbilder ({refs.length})
        </button>
        <button role="tab" aria-selected={tab === 'richtlinie'} onClick={() => setTab('richtlinie')}>
          Designrichtlinie
        </button>
      </div>

      {tab === 'generieren' && (
        <div className="grid g-2">
          <section className="card card-pad stack">
            <h2>1. Motiv beschreiben</h2>
            <Field label="Motiv" htmlFor="ig-m" help="Was soll zu sehen sein? Stil und Farben kommen aus der Designrichtlinie.">
              <textarea id="ig-m" className="textarea" rows={5} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="z. B. Bürgerinnen und Bürger halten gemeinsam ein grosses Schutzschild vor dem Bundeshaus" />
            </Field>
            <Field label="Format" htmlFor="ig-f">
              <select id="ig-f" className="select" value={format} onChange={(e) => setFormat(e.target.value)}>
                {FORMATS.map((f) => (
                  <option key={f.v} value={f.v}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
            <h2>2. Auftrag an ChatGPT</h2>
            <pre className="small mono prompt-box">{prompt}</pre>
            <div className="row">
              <button className="btn primary" disabled={!motif.trim()} onClick={() => navigator.clipboard.writeText(prompt).then(() => toast('Bildauftrag kopiert'))}>
                <LuCopy /> Auftrag kopieren
              </button>
              <button className="btn" disabled={!refs.length} onClick={() => refsZip().catch(toastError)}>
                <LuDownload /> Referenzbilder (ZIP)
              </button>
              <a className="btn" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">
                <LuExternalLink /> ChatGPT öffnen
              </a>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              {refs.length ? 'Hängen Sie die Referenzbilder in ChatGPT an den Auftrag an.' : 'Noch keine Referenzbilder hinterlegt (Register «Referenzbilder»).'}
            </p>
          </section>
          <section className="card card-pad stack">
            <h2>3. Erzeugtes Bild speichern</h2>
            <p className="small muted" style={{ margin: 0 }}>Bild in ChatGPT herunterladen und hier hineinziehen. Motiv und Auftrag werden mitgespeichert.</p>
            {can('edit') ? (
              <Dropzone accept="image/jpeg,image/png,image/webp" multiple onFiles={(fs) => addImages(fs, 'generiert').catch(toastError)}>
                <LuUpload aria-hidden /> Bild(er) hierher ziehen (JPEG, PNG, WebP)
              </Dropzone>
            ) : (
              <div className="alert info small">Nur lesen: Speichern nicht möglich.</div>
            )}
            <p className="small muted" style={{ margin: 0 }}>Ziel: <span className="mono">{src?.folders.bilder.path ?? 'Quellenordner\\Bilder'}</span></p>
          </section>
        </div>
      )}

      {tab === 'galerie' && (
        <section className="card card-pad stack">
          <div className="row">
            <span className="mono small" style={{ flex: 1, overflowWrap: 'anywhere' }}>
              {src?.folders.bilder.path ?? 'Quellenordner\\Bilder'}
            </span>
            <button className="btn sm" onClick={() => reloadFolder()}>
              <LuRefreshCw /> Neu laden
            </button>
          </div>
          {srcErr && <div className="alert warn small">Bildordner nicht lesbar: {srcErr}</div>}
          {src && !src.folders.bilder.exists && <div className="alert warn small">Der Ordner «Bilder» existiert nicht.</div>}
          {folderImgs.length ? (
            <div className="gallery">
              {folderImgs.map((f) => (
                <div key={f.name}>
                  <FolderThumb f={f} onClick={() => openFolderImg(f.name)} />
                  <div className="small muted">
                    {fmtBytes(f.size)} · {fmtDateTime(new Date(f.mtime).toISOString())}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !srcErr && <Empty icon={<LuImage />} title="Keine Bilder im Ordner">Legen Sie Bilder in den Ordner oder speichern Sie sie unter «Bild erstellen».</Empty>
          )}
          {gallery.length > 0 && (
            <>
              <h2>Nur in der App gespeichert ({gallery.length})</h2>
              <div className="gallery">
                {gallery.map((g) => (
                  <figure key={g.id} className="gallery-item">
                    <Thumb f={g} onClick={() => setView(g)} />
                    <figcaption className="small">
                      <div className="truncate">{g.motif || g.name}</div>
                      <div className="muted">{fmtDateTime(g.createdAt)}</div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'referenzen' && (
        <section className="card card-pad stack">
          <p className="small muted" style={{ margin: 0 }}>Referenzbilder zeigen den gewünschten Bildstil. Sie werden bei jedem Auftrag berücksichtigt (als Anhang), aber nicht kopiert.</p>
          {can('edit') && (
            <Dropzone accept="image/jpeg,image/png,image/webp" multiple onFiles={(fs) => addImages(fs, 'referenz').catch(toastError)}>
              <LuUpload aria-hidden /> Referenzbilder hierher ziehen
            </Dropzone>
          )}
          {refs.length ? (
            <div className="gallery">
              {refs.map((r) => (
                <figure key={r.id} className="gallery-item">
                  <Thumb f={r} onClick={() => setView(r)} />
                  <figcaption className="row small">
                    <span className="truncate" style={{ flex: 1 }}>
                      {r.name}
                    </span>
                    {can('edit') && (
                      <>
                        <button className="btn ghost icon sm" aria-label={`${r.name} austauschen`} title="Austauschen" onClick={() => setReplaceId(r.id)}>
                          <LuRefreshCw />
                        </button>
                        <button
                          className="btn ghost icon sm"
                          aria-label={`${r.name} entfernen`}
                          title="Entfernen"
                          onClick={async () => {
                            if (await confirmDialog({ title: 'Referenzbild entfernen?', text: 'Das Bild wird in den Papierkorb gelegt.', confirm: 'Entfernen', danger: true })) trash('files', [r.id]).catch(toastError);
                          }}
                        >
                          <LuTrash2 />
                        </button>
                      </>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <Empty title="Noch keine Referenzbilder" />
          )}
        </section>
      )}

      {tab === 'richtlinie' && (
        <section className="card card-pad stack">
          <Field label="Verbindliche Designrichtlinie" htmlFor="ig-dl" help="Bildstil, Farbgebung, Gestaltung, Verbote. Gilt automatisch für jeden Bildauftrag und für LinkedIn-Bilder.">
            <textarea id="ig-dl" className="textarea" rows={14} readOnly={!can('edit')} value={draftGuide} onChange={(e) => setDraftGuide(e.target.value)} />
          </Field>
          {can('edit') && (
            <div className="row end">
              <button className="btn" disabled={draftGuide === guideline} onClick={() => setDraftGuide(guideline)}>
                Zurücksetzen
              </button>
              <button className="btn primary" disabled={draftGuide === guideline || !draftGuide.trim()} onClick={() => setDefs({ ...defs, linkedinDesign: draftGuide.trim() }).then(() => toast('Designrichtlinie gespeichert'))}>
                <LuSave /> Speichern
              </button>
            </div>
          )}
        </section>
      )}

      {folderView && (
        <Modal
          title={folderView.name}
          wide
          onClose={() => (URL.revokeObjectURL(folderView.url), setFolderView(null))}
          footer={
            <>
              <a className="btn" href={folderView.url} download={folderView.name}>
                <LuDownload /> Herunterladen
              </a>
              {can('delete') && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (!(await confirmDialog({ title: 'Bild entfernen?', text: `«${folderView.name}» wird in den Unterordner «Bilder\\_Papierkorb» verschoben.`, confirm: 'Entfernen', danger: true }))) return;
                    try {
                      await removeImageFromFolder(folderView.name);
                      URL.revokeObjectURL(folderView.url);
                      setFolderView(null);
                      toast('Bild nach «_Papierkorb» verschoben');
                      reloadFolder();
                    } catch (e) {
                      toastError(e);
                    }
                  }}
                >
                  <LuTrash2 /> Entfernen
                </button>
              )}
            </>
          }
        >
          <img src={folderView.url} alt={folderView.name} style={{ maxWidth: '100%', maxHeight: '70vh', display: 'block', margin: '0 auto' }} />
        </Modal>
      )}
      {view && <ImageView f={view} onClose={() => setView(null)} />}
      {replaceId && (
        <Modal title="Referenzbild austauschen" onClose={() => setReplaceId(null)}>
          <Dropzone
            accept="image/jpeg,image/png,image/webp"
            onFiles={(fs) =>
              replaceRef(replaceId, fs[0])
                .then(() => setReplaceId(null))
                .catch(toastError)
            }
          >
            Neues Bild hierher ziehen
          </Dropzone>
        </Modal>
      )}
    </div>
  );
}

function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob?.size) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function Thumb({ f, onClick }: { f: FileRec; onClick: () => void }) {
  const url = useObjectUrl(f.blob);
  return (
    <button className="thumb" onClick={onClick} aria-label={`Vorschau: ${f.motif || f.name}`}>
      {url ? <img src={url} alt="" loading="lazy" /> : <LuImage aria-hidden />}
    </button>
  );
}

function ImageView({ f, onClose }: { f: FileRec; onClose: () => void }) {
  const url = useObjectUrl(f.blob);
  return (
    <Modal
      title={f.motif || f.name}
      onClose={onClose}
      wide
      footer={
        <>
          {can('delete') && (
            <button
              className="btn danger"
              style={{ marginRight: 'auto' }}
              onClick={async () => {
                if (await confirmDialog({ title: 'Bild löschen?', text: 'Das Bild wird in den Papierkorb gelegt.', confirm: 'Löschen', danger: true })) {
                  await trash('files', [f.id]);
                  onClose();
                }
              }}
            >
              <LuTrash2 /> Löschen
            </button>
          )}
          <button className="btn primary" onClick={() => download(f.blob, f.name)}>
            <LuDownload /> Herunterladen
          </button>
        </>
      }
    >
      <div className="stack">
        {url && <img src={url} alt={f.motif || f.name} style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain', borderRadius: 4, alignSelf: 'center' }} />}
        <div className="small muted">
          {f.name} · {fmtBytes(f.size)} · {fmtDateTime(f.createdAt)}
        </div>
        {f.prompt && (
          <details>
            <summary className="small">Verwendeter Auftrag</summary>
            <pre className="small mono prompt-box">{f.prompt}</pre>
          </details>
        )}
      </div>
    </Modal>
  );
}
