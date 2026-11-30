import { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { LuBold, LuImage, LuItalic, LuLink, LuSave, LuTrash2 } from 'react-icons/lu';
import { save, session } from '../lib/repo';
import type { User } from '../lib/types';
import { toast, toastError } from './ui';

/** Erlaubtes HTML der Signatur: einfache Formatierung, Links und eingebettete Bilder (Data-URL). */
export function sanitizeSignature(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'div', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 'a', 'img', 'table', 'tbody', 'tr', 'td'],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'width', 'height', 'style', 'target', 'rel'],
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|data:image\/(?:png|jpe?g|gif|webp);base64,)/i,
  });
}

export function signatureText(html: string): string {
  const d = document.createElement('div');
  d.innerHTML = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr)>/gi, '\n');
  return (d.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

async function imageToDataUrl(file: File, maxW = 320): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxW / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9);
}

/** Separates Feld für die E-Mail-Signatur mit Bildern und Logos. Wird automatisch an E-Mails angehängt. */
export function SignatureEditor() {
  const u = session.user!;
  const ref = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [dirty, setDirty] = useState(false);
  const stored = u.settings.signatureHtml ?? '';

  useEffect(() => {
    if (ref.current && !dirty) ref.current.innerHTML = sanitizeSignature(stored);
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps

  const cmd = (c: string, v?: string) => {
    ref.current?.focus();
    document.execCommand(c, false, v);
    setDirty(true);
  };
  const insertImage = async (f: File) => {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) return toast('Bitte ein PNG-, JPEG-, GIF- oder WebP-Bild wählen.', 'err');
    const url = await imageToDataUrl(f);
    ref.current?.focus();
    document.execCommand('insertHTML', false, `<img src="${url}" alt="${f.name.replace(/"/g, '')}" style="max-width:${Math.min(320, 320)}px;height:auto">`);
    setDirty(true);
  };
  const store = async () => {
    const html = sanitizeSignature(ref.current?.innerHTML ?? '');
    if (html.length > 400_000) return toast('Die Signatur ist zu gross (Bilder verkleinern).', 'err');
    await save<User>('users', { ...u, settings: { ...u.settings, signatureHtml: html } }, { perm: 'edit', note: 'E-Mail-Signatur' });
    setDirty(false);
    toast('Signatur gespeichert');
  };

  return (
    <section className="card card-pad stack">
      <h2>E-Mail-Signatur</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Wird beim Verfassen von E-Mails und Leserbriefen automatisch angefügt (abschaltbar je Entwurf). Bilder und Logos werden beim Versand eingebettet. Die Signatur zählt nicht zum Zeichenlimit.
      </p>
      <div className="row" role="toolbar" aria-label="Signatur formatieren">
        <button type="button" className="btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('bold')} aria-label="Fett">
          <LuBold />
        </button>
        <button type="button" className="btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('italic')} aria-label="Kursiv">
          <LuItalic />
        </button>
        <button
          type="button"
          className="btn sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const url = prompt('Link-Adresse (https://… oder mailto:…)');
            if (url && /^(https?:|mailto:|tel:)/i.test(url)) cmd('createLink', url);
          }}
        >
          <LuLink /> Link
        </button>
        <button type="button" className="btn sm" onClick={() => file.current?.click()}>
          <LuImage /> Bild / Logo einfügen
        </button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          hidden
          aria-label="Bild für Signatur wählen"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) insertImage(f).catch(toastError);
          }}
        />
      </div>
      <div
        ref={ref}
        className="signature-editor"
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label="E-Mail-Signatur"
        suppressContentEditableWarning
        onInput={() => setDirty(true)}
        onDrop={(e) => {
          const f = e.dataTransfer.files?.[0];
          if (f) {
            e.preventDefault();
            insertImage(f).catch(toastError);
          }
        }}
        onPaste={(e) => {
          const f = [...e.clipboardData.files][0];
          if (f) {
            e.preventDefault();
            insertImage(f).catch(toastError);
          }
        }}
      />
      <div className="row end">
        <button
          className="btn"
          onClick={() => {
            if (ref.current) ref.current.innerHTML = '';
            setDirty(true);
          }}
        >
          <LuTrash2 /> Leeren
        </button>
        <button className="btn primary" disabled={!dirty} onClick={() => store().catch(toastError)}>
          <LuSave /> Signatur speichern
        </button>
      </div>
    </section>
  );
}
