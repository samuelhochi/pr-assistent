import { useState } from 'react';
import { LuUpload } from 'react-icons/lu';
import { commitImport, previewImport, type ImportPreview, type ImportTable } from '../lib/dataio';
import { Dropzone, Modal, toast, toastError } from './ui';

const LABEL: Record<ImportTable, string> = { contacts: 'Kontakte', articles: 'Grundposition', media: 'Medienartikel' };
const HINT: Record<ImportTable, string> = {
  contacts: 'Spalten: Name, E-Mail, Gruppe (optional), Bemerkung (optional).',
  articles: 'Spalten: Titel, Text, Datum (TT.MM.JJJJ, optional), Adresse (optional), Schlagwörter (optional).',
  media: 'Spalten: Titel, Adresse, Quelle (optional), Datum (optional), Redaktion E-Mail (optional).',
};

/** Import mit Prüfung und Vorschau – erst nach Bestätigung wird gespeichert. */
export function ImportDialog({ table, onClose }: { table: ImportTable; onClose: () => void }) {
  const [prev, setPrev] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const onFiles = async (fs: File[]) => {
    setBusy(true);
    try {
      setPrev(await previewImport(fs[0], table));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!prev) return;
    setBusy(true);
    try {
      const n = await commitImport(prev);
      toast(`${n} ${LABEL[table]} importiert.`);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${LABEL[table]} importieren`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!prev?.valid.length || busy} onClick={commit}>
            <LuUpload /> {prev ? `${prev.valid.length} übernehmen` : 'Übernehmen'}
          </button>
        </>
      }
    >
      <div className="stack">
        <Dropzone accept=".csv,.xlsx,.json,.txt" onFiles={onFiles}>
          CSV-, Excel- (XLSX) oder JSON-Datei hierher ziehen.
          <div className="small">{HINT[table]}</div>
        </Dropzone>
        {busy && <p className="muted">Datei wird geprüft …</p>}
        {prev && (
          <div className="stack">
            <div className="row">
              <span className="badge ok">{prev.valid.length} gültig</span>
              {prev.duplicates > 0 && <span className="badge warn">{prev.duplicates} Duplikate übersprungen</span>}
              {prev.errors.length > 0 && <span className="badge err">{prev.errors.length} fehlerhaft</span>}
              <span className="small muted">{prev.fileName}</span>
            </div>
            {prev.errors.length > 0 && (
              <div className="alert err small">
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {prev.errors.slice(0, 10).map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                  {prev.errors.length > 10 && <li>… und {prev.errors.length - 10} weitere</li>}
                </ul>
              </div>
            )}
            {prev.valid.length > 0 && (
              <div className="table-wrap" style={{ maxHeight: 240 }}>
                <table className="data">
                  <tbody>
                    {prev.valid.slice(0, 20).map((r) => {
                      const o = r as unknown as Record<string, string>;
                      return (
                        <tr key={r.id}>
                          <td>{o.name ?? o.title}</td>
                          <td className="muted small">{o.email ?? o.url ?? (o.body ? `${o.body.slice(0, 80)}…` : '')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="small muted">Vor dem Import wird automatisch ein Wiederherstellungspunkt angelegt.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
