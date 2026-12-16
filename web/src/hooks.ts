import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';

export interface Loaded<T> { data: T | null; error: string | null; loading: boolean; reload: () => void }

export const NETWORK_MSG = 'Pas de connexion pour le moment. Vérifie ton réseau (Wi-Fi ou données mobiles) puis réessaie.';

/** Messages bruts des navigateurs quand une requete n'atteint pas le serveur (reseau, DNS, TLS, coupure). */
const NETWORK_RAW = /^(failed to fetch|load failed|networkerror when attempting to fetch resource\.?|network request failed|the internet connection appears to be offline\.?)$/i;

export const errMsg = (e: unknown) => {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return NETWORK_RAW.test(e.message.trim()) ? NETWORK_MSG : e.message;
  return 'Une erreur est survenue';
};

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
