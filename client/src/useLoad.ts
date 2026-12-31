import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from './api.ts';

// Going back to a list must show it at once, otherwise there is nothing to scroll to.
const lists = new Map<string, unknown>();
const MAX_LISTS = 30;
const AGAIN = 4000;

/** Another person may see something else. */
export const forgetLists = () => lists.clear();

function rememberList(path: string, data: unknown): void {
  lists.delete(path);
  lists.set(path, data);
  if (lists.size > MAX_LISTS) lists.delete(lists.keys().next().value!);
}

/**
 * Loads something when the page opens or the path changes. A list appears at once if it
 * was there before, and is brought up to date meanwhile. While `isChanging` says so, it is
 * loaded again and again.
 */
export function useLoad<T>(path: string, { isList = false, isChanging }: { isList?: boolean; isChanging?: (data: T) => boolean } = {}) {
  const [data, setData] = useState(() => (isList ? (lists.get(path) as T | undefined) : undefined));
  const [error, setError] = useState('');
  // While typing, answers may arrive in the wrong order.
  const latest = useRef(0);

  const load = useCallback(async () => {
    latest.current += 1;
    const own = latest.current;
    setError('');
    if (isList && lists.has(path)) setData(lists.get(path) as T);
    try {
      const result = await request<T>('GET', path);
      if (own !== latest.current) return;
      if (isList) rememberList(path, result);
      setData(result);
    } catch (reason) {
      if (own === latest.current) setError((reason as Error).message);
    }
  }, [path, isList]);

  useEffect(() => {
    void load();
    return () => {
      latest.current += 1;
    };
  }, [load]);

  const goesOn = data !== undefined && isChanging?.(data) === true;
  useEffect(() => {
    if (!goesOn) return;
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, AGAIN);
    return () => clearInterval(timer);
  }, [goesOn, load]);

  return { data, setData, error, load };
}
