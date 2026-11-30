import { useEffect, useState } from 'react';
import { LuImage } from 'react-icons/lu';
import { listSources, sourceFile, type SourceFile } from '../lib/sources';
import { Empty, Modal, toastError } from './ui';

/** Auswahl eines Bildes aus der Bilddatenbank (Quellenordner «Bilder»). */
export function ImagePicker({ onClose, onPick }: { onClose: () => void; onPick: (f: File) => void }) {
  const [files, setFiles] = useState<SourceFile[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    listSources()
      .then((l) => setFiles(l.folders.bilder.files))
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <Modal title="Bild aus der Bilddatenbank wählen" onClose={onClose} wide>
      {err ? (
        <div className="alert warn small">{err}</div>
      ) : files === null ? (
        <p className="muted">Lade …</p>
      ) : files.length ? (
        <div className="gallery">
          {files.map((f) => (
            <FolderThumb
              key={f.name}
              f={f}
              onClick={async () => {
                try {
                  const b = await sourceFile('bilder', f.name);
                  onPick(new File([b], f.name, { type: b.type || 'image/jpeg' }));
                } catch (e) {
                  toastError(e);
                }
              }}
            />
          ))}
        </div>
      ) : (
        <Empty icon={<LuImage />} title="Keine Bilder im Ordner «Bilder»" />
      )}
    </Modal>
  );
}

/** Vorschaubild einer Datei im Quellenordner (wird mit Anmeldung geladen). */
export function FolderThumb({ f, onClick, label }: { f: SourceFile; onClick: () => void; label?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let u = '';
    let alive = true;
    sourceFile('bilder', f.name)
      .then((b) => {
        if (!alive) return;
        u = URL.createObjectURL(b);
        setUrl(u);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [f.name, f.mtime]);
  return (
    <figure className="gallery-item">
      <button className="thumb" onClick={onClick} aria-label={label ?? `Bild ${f.name}`}>
        {url ? <img src={url} alt="" loading="lazy" /> : <LuImage aria-hidden />}
      </button>
      <figcaption className="small truncate">{f.name}</figcaption>
    </figure>
  );
}
