import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { LuCircleCheck, LuInfo, LuTriangleAlert, LuX } from 'react-icons/lu';

// ---------- Toasts ----------
interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'err' | 'info';
  action?: { label: string; run: () => void };
}
let toasts: Toast[] = [];
const toastSubs = new Set<() => void>();
let nextId = 1;
export function toast(text: string, kind: Toast['kind'] = 'ok', action?: Toast['action'], ms = 5000) {
  const t = { id: nextId++, text, kind, action };
  toasts = [...toasts, t].slice(-3); // höchstens drei Meldungen gleichzeitig
  toastSubs.forEach((f) => f());
  setTimeout(() => dismiss(t.id), kind === 'err' ? Math.max(ms, 9000) : ms);
}
export const toastError = (e: unknown) => toast(e instanceof Error ? e.message : String(e), 'err');
function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  toastSubs.forEach((f) => f());
}
export function Toasts() {
  const list = useSyncExternalStore(
    (cb) => {
      toastSubs.add(cb);
      return () => toastSubs.delete(cb);
    },
    () => toasts,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind === 'err' ? 'err' : ''}`}>
          {t.kind === 'err' ? <LuTriangleAlert aria-hidden /> : t.kind === 'info' ? <LuInfo aria-hidden /> : <LuCircleCheck aria-hidden />}
          <div style={{ flex: 1 }}>{t.text}</div>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button aria-label="Meldung schliessen" onClick={() => dismiss(t.id)}>
            <LuX />
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------- Dialog ----------
export function Modal({ title, onClose, children, footer, wide, labelledBy }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const idRef = useRef(labelledBy ?? `dlg-${Math.random().toString(36).slice(2, 8)}`);
  const id = idRef.current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onClose = () => closeRef.current();
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('[autofocus], input, textarea, select, button:not([data-close])');
    (first ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && el) {
        const f = [...el.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) {
          e.preventDefault();
          f[f.length - 1].focus();
        } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    el?.addEventListener('keydown', onKey);
    return () => {
      el?.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} tabIndex={-1}>
        <div className="dialog-head">
          <h3 id={id}>{title}</h3>
          <button className="btn ghost icon sm" data-close aria-label="Dialog schliessen" onClick={onClose}>
            <LuX />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- Bestätigung ----------
interface ConfirmReq {
  title: string;
  text: ReactNode;
  confirm: string;
  danger?: boolean;
  resolve: (v: boolean) => void;
}
let confirmReq: ConfirmReq | null = null;
const confirmSubs = new Set<() => void>();
export function confirmDialog(o: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    confirmReq = { ...o, resolve };
    confirmSubs.forEach((f) => f());
  });
}
export function ConfirmHost() {
  const req = useSyncExternalStore(
    (cb) => {
      confirmSubs.add(cb);
      return () => confirmSubs.delete(cb);
    },
    () => confirmReq,
  );
  if (!req) return null;
  const close = (v: boolean) => {
    confirmReq = null;
    confirmSubs.forEach((f) => f());
    req.resolve(v);
  };
  return (
    <Modal
      title={req.title}
      onClose={() => close(false)}
      footer={
        <>
          <button className="btn" onClick={() => close(false)}>
            Abbrechen
          </button>
          <button className={`btn ${req.danger ? 'danger solid' : 'primary'}`} autoFocus onClick={() => close(true)}>
            {req.confirm}
          </button>
        </>
      }
    >
      <div className="stack">{req.text}</div>
    </Modal>
  );
}

// ---------- Kontextmenü ----------
export interface MenuItem {
  label: string;
  icon?: ReactNode;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
  sep?: boolean;
}
let ctx: { x: number; y: number; items: MenuItem[] } | null = null;
const ctxSubs = new Set<() => void>();
export function openContextMenu(e: { clientX: number; clientY: number; preventDefault: () => void }, items: MenuItem[]) {
  e.preventDefault();
  ctx = { x: e.clientX, y: e.clientY, items: items.filter((i) => !i.disabled) };
  ctxSubs.forEach((f) => f());
}
export function ContextMenuHost() {
  const m = useSyncExternalStore(
    (cb) => {
      ctxSubs.add(cb);
      return () => ctxSubs.delete(cb);
    },
    () => ctx,
  );
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!m) return;
    const close = () => {
      ctx = null;
      ctxSubs.forEach((f) => f());
    };
    ref.current?.querySelector('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const bs = [...(ref.current?.querySelectorAll('button') ?? [])];
        const i = bs.indexOf(document.activeElement as HTMLButtonElement);
        bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]?.focus();
      }
    };
    setTimeout(() => window.addEventListener('mousedown', close, { once: true }));
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
      window.removeEventListener('mousedown', close);
    };
  }, [m]);
  if (!m) return null;
  const x = Math.min(m.x, window.innerWidth - 220);
  const y = Math.min(m.y, window.innerHeight - m.items.length * 36 - 20);
  return (
    <div className="ctx" role="menu" ref={ref} style={{ left: x, top: y }} onMouseDown={(e) => e.stopPropagation()}>
      {m.items.map((it, i) => (
        <div key={i}>
          {it.sep && <hr />}
          <button
            role="menuitem"
            className={it.danger ? 'danger' : ''}
            onClick={() => {
              ctx = null;
              ctxSubs.forEach((f) => f());
              it.run();
            }}
          >
            {it.icon}
            {it.label}
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------- Formularelemente ----------
export function Field({ label, error, help, children, className, htmlFor }: { label: string; error?: string; help?: ReactNode; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={`field ${className ?? ''}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? (
        <span className="error" role="alert">
          {error}
        </span>
      ) : help ? (
        <span className="help">{help}</span>
      ) : null}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      <div>{children}</div>
    </div>
  );
}

export function Avatar({ name, src, lg }: { name: string; src?: string | null; lg?: boolean }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return <span className={`avatar ${lg ? 'lg' : ''}`}>{src ? <img src={src} alt="" /> : initials || '?'}</span>;
}

export function Progress({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <i style={{ width: `${v}%` }} />
    </div>
  );
}

export function Dropzone({ accept, onFiles, children, multiple }: { accept: string; onFiles: (f: File[]) => void; children: ReactNode; multiple?: boolean }) {
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      className={`dropzone ${drag ? 'drag' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const fs = [...e.dataTransfer.files];
        if (fs.length) onFiles(multiple ? fs : fs.slice(0, 1));
      }}
    >
      {children}
      <div style={{ marginTop: 8 }}>
        <button type="button" className="btn sm" onClick={() => input.current?.click()}>
          Datei wählen
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(e) => {
          const fs = [...(e.target.files ?? [])];
          e.target.value = '';
          if (fs.length) onFiles(fs);
        }}
      />
    </div>
  );
}

/** Wählt eine Datei über den Dateidialog. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => res(i.files?.[0] ?? null);
    i.click();
  });
}
