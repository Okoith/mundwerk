import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, request } from './api.ts';

/**
 * Asks again and again, as long as something is still happening and someone is looking.
 * A lost connection does not take away what was there.
 */
export function usePolling<T>(path: string, every: number, isRunning: (data: T) => boolean) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [round, setRound] = useState(0);
  const running = useRef(isRunning);
  running.current = isRunning;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isAsking = false;
    let isOver = false;

    async function ask() {
      clearTimeout(timer);
      if (isAsking || isOver || document.hidden) return;
      isAsking = true;
      let goesOn = true;
      try {
        const result = await request<T>('GET', path);
        if (isOver) return;
        setData(result);
        setError(undefined);
        goesOn = running.current(result);
      } catch (reason) {
        if (isOver) return;
        setError(reason as Error);
        goesOn = !(reason instanceof ApiError);
      }
      isAsking = false;
      if (goesOn) timer = setTimeout(ask, every);
    }

    const onVisibility = () => void ask();
    document.addEventListener('visibilitychange', onVisibility);
    void ask();
    return () => {
      isOver = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [path, every, round]);

  /** Looks at once and starts over if it had stopped. */
  const refresh = useCallback(() => setRound((count) => count + 1), []);
  return { data, setData, error, refresh };
}
