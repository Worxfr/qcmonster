import { useCallback, useEffect, useRef, useState } from 'react';
import { errMessage, type DescribeOptions } from './errors';

export interface Loaded<T> { data: T | null; error: string | null; loading: boolean; reload: () => void }

/** Texte pour l'eleve (catalogue `errors.ts`): jamais le texte brut d'une exception. */
export const errMsg = (e: unknown, opts?: DescribeOptions) => errMessage(e, opts);

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fnRef.current().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (e) => live && setState({ data: null, error: errMsg(e), loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...state, reload };
}
