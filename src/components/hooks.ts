import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as db from '../lib/db';
import type { StoreName } from '../lib/db';
import { getSetting, setSetting } from '../lib/repo';

/** Lädt eine Tabelle und aktualisiert sie automatisch bei Änderungen (auch aus anderen Fenstern). */
export function useLive<T>(store: StoreName, filter?: (r: T) => boolean): { data: T[]; loading: boolean } {
  const [state, setState] = useState<{ data: T[]; loading: boolean }>({ data: [], loading: true });
  const fRef = useRef(filter);
  fRef.current = filter;
  useEffect(() => {
    let alive = true;
    const load = () =>
      db.all<T>(store).then((rows) => {
        if (alive) setState({ data: fRef.current ? rows.filter(fRef.current) : rows, loading: false });
      });
    load();
    const off = db.onChange((s) => s === store && load());
    return () => {
      alive = false;
      off();
    };
  }, [store]);
  return state;
}

export function useSetting<T>(key: string, fallback: T): [T, (v: T) => Promise<void>, boolean] {
  const [v, setV] = useState<T>(fallback);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      getSetting<T>(key, fallback).then((x) => {
        if (alive) {
          setV(x);
          setReady(true);
        }
      });
    load();
    const off = db.onChange((s) => s === 'settings' && load());
    return () => {
      alive = false;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = useCallback(
    async (nv: T) => {
      setV(nv);
      await setSetting(key, nv);
    },
    [key],
  );
  return [v, save, ready];
}

// ---------- einfacher Hash-Router ----------
function subscribeHash(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}
export function useRoute(): { path: string; params: URLSearchParams } {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash, () => '');
  const raw = hash.replace(/^#/, '') || '/dashboard';
  const [path, qs] = raw.split('?');
  return { path, params: new URLSearchParams(qs ?? '') };
}
export function navigate(to: string) {
  location.hash = to.startsWith('#') ? to : `#${to}`;
}

/** Tastenkürzel; ignoriert Eingabefelder, ausser `allowInInput`. */
export function useHotkey(combo: string, fn: (e: KeyboardEvent) => void, opts: { allowInInput?: boolean; enabled?: boolean } = {}) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (opts.enabled === false) return;
    const parts = combo.toLowerCase().split('+');
    const key = parts.pop()!;
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const inInput = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (inInput && !opts.allowInInput) return;
      const mod = parts.includes('mod');
      if (mod !== (e.ctrlKey || e.metaKey)) return;
      if (parts.includes('shift') !== e.shiftKey) return;
      if (parts.includes('alt') !== e.altKey) return;
      if (e.key.toLowerCase() !== key) return;
      e.preventDefault();
      ref.current(e);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [combo, opts.allowInInput, opts.enabled]);
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
