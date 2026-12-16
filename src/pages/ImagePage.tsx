import { useEffect, useState } from 'react';
import { LuDownload, LuImage, LuRefreshCw, LuTrash2 } from 'react-icons/lu';
import { useLive } from '../components/hooks';
import { confirmDialog, Dropzone, Empty, Modal, toast, toastError } from '../components/ui';
import { can, isActive, trash } from '../lib/repo';
import type { FileRec } from '../lib/types';
import { download, fmtBytes, fmtDateTime } from '../lib/util';
import { listSources, removeImageFromFolder, saveImageToFolder, sourceFile, type SourceList } from '../lib/sources';
import { FolderThumb } from '../components/ImagePicker';

const toB64 = (f: Blob) =>
  new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] ?? '');
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(f);
  });

/** Bilddatenbank: die Bilder im Quellenordner «Bilder». */
export function ImagePage() {
  // Ältere Bilder, die früher nur in der App gespeichert wurden, bleiben sichtbar.
  const appOnly = useLive<FileRec>('files', (f) => isActive(f) && (f.kind === 'referenz' || f.kind === 'generiert')).data.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [view, setView] = useState<FileRec | null>(null);
  const [src, setSrc] = useState<SourceList | null>(null);
  const [srcErr, setSrcErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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

  const addImages = async (fs: File[]) => {
    setBusy(true);
    let n = 0;
    try {
      for (const f of fs) {
        if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type)) {
          toast(`«${f.name}» ist kein JPEG-, PNG-, WebP- oder GIF-Bild.`, 'err');
          continue;
        }
        if (f.size > 15_000_000) {
          toast(`«${f.name}» ist grösser als 15 MB.`, 'err');
          continue;
        }
        const saved = await saveImageToFolder(f.name, await toB64(f));
        if (saved.name !== f.name) toast(`Gespeichert als «${saved.name}» (Name war schon vorhanden).`, 'info');
        n++;
      }
      if (n) toast(`${n} Bild(er) in der Bilddatenbank gespeichert`);
    } catch (e) {
      toast(`Ordner «Bilder» nicht erreichbar: ${e instanceof Error ? e.message : String(e)}`, 'err');
    } finally {
      setBusy(false);
      reloadFolder();
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bilddatenbank</h1>
          <div className="sub">Alle Bilder der Grundrechtsinitiative aus dem Quellenordner «Bilder». Für LinkedIn-Beiträge wählen Sie sie direkt im Editor aus.</div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => reloadFolder()}>
            <LuRefreshCw /> Neu laden
          </button>
        </div>
      </div>

      <section className="card card-pad stack">
        <div className="row">
          <span className="mono small" style={{ flex: 1, overflowWrap: 'anywhere' }}>
            {src?.folders.bilder.path ?? 'Quellenordner\\Bilder'}
          </span>
          <span className="small muted">{folderImgs.length} Bild(er)</span>
        </div>
        {srcErr && <div className="alert warn small">Bildordner nicht lesbar: {srcErr}</div>}
        {src && !src.folders.bilder.exists && <div className="alert warn small">Der Ordner «Bilder» existiert nicht.</div>}
        {can('edit') && (
          <Dropzone accept="image/jpeg,image/png,image/webp,image/gif" multiple onFiles={(fs) => addImages(fs)}>
            <LuImage aria-hidden /> {busy ? 'Speichere …' : 'Bilder hierher ziehen oder klicken, um sie zur Bilddatenbank hinzuzufügen (JPEG, PNG, WebP, GIF). Bestehende Bilder werden nie überschrieben.'}
          </Dropzone>
        )}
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
          !srcErr && (
            <Empty icon={<LuImage />} title="Keine Bilder im Ordner">
              Legen Sie Bilder in den Ordner «Bilder» im Quellenordner oder ziehen Sie sie auf die Fläche oben.
            </Empty>
          )
        )}
        {appOnly.length > 0 && (
          <>
            <h2>Nur in der App gespeichert ({appOnly.length})</h2>
            <div className="gallery">
              {appOnly.map((g) => (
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
      </div>
    </Modal>
  );
}
